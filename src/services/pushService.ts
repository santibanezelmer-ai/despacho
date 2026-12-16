import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { NavigateFunction } from 'react-router-dom';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';

export interface PushPayload {
  title?: string;
  body?: string;
  emergencyId?: string;
  emergency_id?: string;
  type?: string;
  assignment_id?: string;
  path?: string;
  android_channel_id?: string;
}

// Guardias por Compañía: own channel, never the emergency dispatch tone.
const GUARD_CHANNEL_ID = 'guard_requests';
const isGuardPayload = (p?: PushPayload | null) => p?.type === 'guard_assignment' && !!p.assignment_id;
const guardPath = (p: PushPayload) => `/voluntario/guardias?asignacion=${encodeURIComponent(p.assignment_id!)}`;

const DEFAULT_CHANNEL_ID = 'emergency_alerts_v2';
const LEGACY_CHANNEL_IDS = ['emergency_alerts'];

const CHANNEL_SOUNDS: Record<string, string> = {
  'emergency_alerts_v2': 'dispatch_tone',
  'alerts_fire': 'tone_fire',
  'alerts_rescue': 'tone_rescue',
  'alerts_notes': 'tone_notes'
};

const getLocalSoundFile = (channelId: string) => {
  if (channelId === GUARD_CHANNEL_ID) return Capacitor.getPlatform() === 'ios' ? 'default' : 'default';
  const soundName = CHANNEL_SOUNDS[channelId] || 'dispatch_tone';
  return Capacitor.getPlatform() === 'ios' ? `${soundName}.caf` : `${soundName}.mp3`;
};

let channelCreated = false;
let listenersSetup = false;
let registrationListenersSetup = false;
let pushListenersSetupPromise: Promise<void> | null = null;
let registrationListenersSetupPromise: Promise<void> | null = null;
let activeNavigate: NavigateFunction | null = null;
let registrationInFlight: Promise<string | null> | null = null;
let registrationTimeout: ReturnType<typeof setTimeout> | null = null;
let pendingRegistrationResolve: ((value: string | null) => void) | null = null;
let pendingRegistrationSilent = false;
let lastRegisteredToken: string | null = null;
let pendingTokenToSave: string | null = null;


function finishRegistration(value: string | null) {
  if (registrationTimeout) {
    clearTimeout(registrationTimeout);
    registrationTimeout = null;
  }

  const resolve = pendingRegistrationResolve;
  pendingRegistrationResolve = null;
  pendingRegistrationSilent = false;
  registrationInFlight = null;
  resolve?.(value);
}

/* ── Android notification channel ── */

async function ensureNotificationChannel(): Promise<void> {
  if (channelCreated || Capacitor.getPlatform() !== 'android') return;
  try {
    // Remove legacy channels so the old "default" sound stops being used
    for (const legacy of LEGACY_CHANNEL_IDS) {
      try {
        await LocalNotifications.deleteChannel({ id: legacy });
      } catch {
        /* el canal puede no existir */
      }
    }

    // Los canales de emergencias ahora se crean nativamente en MainApplication.java
    // para poder inyectar USAGE_ALARM (alarmas del sistema).
    // Aquí solo creamos el canal de "Guardias" que es un aviso estándar.

    await LocalNotifications.createChannel({
      id: GUARD_CHANNEL_ID,
      name: 'Solicitudes de guardia',
      description: 'Asignaciones de guardia por compañía que requieren respuesta',
      importance: 4,
      visibility: 1,
      vibration: true,
    });

    channelCreated = true;
  } catch (err: any) {
    console.error('[Push] Channel creation error:', err);
  }
}

/* ── Save FCM token ── */

async function saveTokenToSupabase(token: string, platform: string): Promise<boolean> {
  console.log('[Push] Saving token…');
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      console.warn('[Push] No user session; token not saved');
      return false;
    }

    const { data: membership } = await (supabase as any)
      .from('organization_members')
      .select('organization_id')
      .eq('user_id', user.id)
      .eq('status', 'active')
      .limit(1)
      .maybeSingle();

    if (!membership?.organization_id) {
      console.warn('[Push] No org membership; token not saved');
      toast.error('Token no guardado: No tienes una organización activa', { id: 'push-org' });
      return false;
    }

    // Limpia tokens viejos del mismo usuario+plataforma para evitar zombies
    const { error: delError } = await (supabase as any)
      .from('device_tokens')
      .delete()
      .eq('user_id', user.id)
      .eq('platform', platform)
      .neq('token', token);
    if (delError) console.warn('[Push] Could not clean stale tokens:', delError.message);

    // RPC: reasigna el token si el teléfono quedó registrado con otra cuenta
    const { error } = await (supabase as any).rpc('register_device_token', {
      _token: token,
      _platform: platform,
      _organization_id: membership.organization_id,
    });

    if (error) {
      console.error('[Push] DB error saving token:', error.message);
      toast.error('Error guardando token en DB: ' + error.message, { id: 'push-db' });
      return false;
    }

    console.log(`[Push] Token saved OK for user=${user.id} org=${membership.organization_id}`);
    return true;
  } catch (err: any) {
    console.error('[Push] saveToken exception:', err?.message || err);
    return false;
  }
}

/**
 * Attaches the registration/registrationError listeners. Started eagerly at
 * module load (see bottom of file) so the native `registration` event can never
 * fire before a JS listener exists — that race is what loses the FCM token in
 * the Google Play build, where the app boots much faster than in dev.
 */
export async function ensureRegistrationListeners(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  if (registrationListenersSetup) return;
  if (registrationListenersSetupPromise) {
    await registrationListenersSetupPromise;
    return;
  }

  registrationListenersSetupPromise = (async () => {
    await PushNotifications.addListener('registration', async (tokenData) => {
      lastRegisteredToken = tokenData.value;
      console.log(`[Push] FCM token received: ${tokenData.value.slice(0, 20)}…`);

      const saved = await saveTokenToSupabase(tokenData.value, Capacitor.getPlatform());
      if (saved) {
        pendingTokenToSave = null;
        // Solo mostramos el toast de éxito si el usuario explícitamente tocó un botón
        // (no en los registros automáticos de fondo durante el inicio de la app)
        if (!pendingRegistrationSilent) {
          toast.success('Notificaciones activadas');
        }
      } else {
        // No session/org yet (cold start). Keep it and retry on the next sync.
        pendingTokenToSave = tokenData.value;
        console.warn('[Push] Token not saved yet; will retry when session is ready');
      }

      finishRegistration(tokenData.value);
    });

    await PushNotifications.addListener('registrationError', (err) => {
      console.error('[Push] Registration error:', JSON.stringify(err));
      if (!pendingRegistrationSilent) {
        toast.error('Error al registrar notificaciones');
      }
      finishRegistration(null);
    });

    registrationListenersSetup = true;
    console.log('[Push] Registration listener READY');
  })();

  try {
    await registrationListenersSetupPromise;
  } catch (error) {
    registrationListenersSetupPromise = null;
    throw error;
  }
}

/**
 * Removes the current device's token from device_tokens (called on sign-out,
 * before the session is destroyed so RLS can still match auth.uid()).
 */
export async function unregisterDeviceToken(): Promise<void> {
  const token = lastRegisteredToken ?? pendingTokenToSave;
  if (!token) {
    console.log('[Push] No active token in memory to unregister.');
    return;
  }

  console.log(`[Push] Unregistering token from Supabase: ${token.slice(0, 20)}...`);
  try {
    const { error } = await (supabase as any)
      .from('device_tokens')
      .delete()
      .eq('token', token);

    if (error) {
      console.warn('[Push] DB error removing token during logout:', error.message);
    } else {
      console.log('[Push] Token successfully removed from DB.');
    }
  } catch (err: any) {
    console.warn('[Push] Exception during token removal:', err?.message || err);
  } finally {
    // Garantizamos un registro limpio la próxima vez que alguien inicie sesión en este dispositivo
    lastRegisteredToken = null;
    pendingTokenToSave = null;
  }
}

/** Retries saving a token that arrived before the session was available. */
export async function flushPendingToken(): Promise<void> {
  const token = pendingTokenToSave ?? lastRegisteredToken;
  if (!token) return;
  const saved = await saveTokenToSupabase(token, Capacitor.getPlatform());
  if (saved) pendingTokenToSave = null;
}

/* ── Registration ── */

export async function registerForPushNotifications(options: { force?: boolean; silent?: boolean } = {}): Promise<string | null> {
  const { force = false, silent = false } = options;
  console.log(`[Push] Init start force=${force} silent=${silent}`);
  const isNative = Capacitor.isNativePlatform();
  const platform = Capacitor.getPlatform();
  console.log(`[Push] platform=${platform} native=${isNative}`);
  if (!isNative) return null;

  // FIRST: listeners, always, before any other await and before register().
  await ensureRegistrationListeners();

  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user) {
    console.warn('[Push] Skipping registration: no authenticated session yet');
    return null;
  }

  // A token may have arrived before the session existed — persist it now.
  await flushPendingToken();

  await ensureNotificationChannel();

  // Request local notification permissions (needed for foreground)
  try {
    const localPerm = await LocalNotifications.requestPermissions();
    console.log(`[Push] Local notification permission: ${localPerm.display}`);
  } catch (e) {
    console.warn('[Push] Local notification permission request failed:', e);
  }


  try {
    let permStatus = await PushNotifications.checkPermissions();
    if (permStatus.receive === 'prompt') {
      permStatus = await PushNotifications.requestPermissions();
    }
    if (permStatus.receive !== 'granted') {
      console.warn(`[Push] Permission denied: ${permStatus.receive}`);
      if (!silent) {
        toast.error('Permisos de notificación denegados');
      }
      return null;
    }
    console.log('[Push] Permissions granted');

    if (!force && lastRegisteredToken) {
      console.log('[Push] Reusing token already obtained in this session');
      await saveTokenToSupabase(lastRegisteredToken, platform);
      console.log('[Push] Registration completed (cached token)');
      return lastRegisteredToken;
    }

    if (registrationInFlight) {
      console.log('[Push] Registration already in flight, awaiting result');
      return registrationInFlight;
    }

    pendingRegistrationSilent = silent;
    registrationInFlight = new Promise<string | null>((resolve) => {
      pendingRegistrationResolve = resolve;
      registrationTimeout = setTimeout(() => {
        console.warn('[Push] Token timeout 15s');
        finishRegistration(lastRegisteredToken);
      }, 15000);
    });

    console.log('[Push] Calling PushNotifications.register()');
    await PushNotifications.register();
    const token = await registrationInFlight;
    console.log(`[Push] Registration completed token=${token ? 'ok' : 'null'}`);
    return token;
  } catch (err: any) {
    console.error('[Push] Exception:', err?.message || err);
    finishRegistration(null);
    return null;
  }
}

/* ── Notification opened tracking ── */

async function markNotificationOpened(emergencyId: string): Promise<void> {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user || !emergencyId) return;

    const { error } = await (supabase as any)
      .from('notification_log')
      .update({ status: 'opened', opened_at: new Date().toISOString() })
      .eq('user_id', user.id)
      .eq('emergency_id', emergencyId)
      .eq('status', 'sent');

    if (error) console.error('[Push] Failed to mark opened:', error.message);
    else console.log(`[Push] Marked opened: ${emergencyId}`);
  } catch (err: any) {
    console.error('[Push] markOpened exception:', err?.message || err);
  }
}

/* ── Local notification for foreground ── */

async function showLocalNotification(title: string, body: string, data: Record<string, string>, overrideChannelId?: string): Promise<void> {
  try {
    const channelIdToUse = overrideChannelId || DEFAULT_CHANNEL_ID;
    console.log(`[Push] Firing local notification channel=${channelIdToUse}`);
    await LocalNotifications.schedule({
      notifications: [{
        title,
        body,
        id: Math.floor(Math.random() * 2147483647), // Random int32 to avoid collisions
        channelId: channelIdToUse,
        extra: data,
        smallIcon: 'ic_notification', // White silhouette for status bar
        largeIcon: 'ic_launcher',
        sound: getLocalSoundFile(channelIdToUse),
      }],
    });
    console.log('[Push] Local notification scheduled OK');
  } catch (err: any) {
    console.error('[Push] Local notification error:', err);
  }
}

/* ── Push listeners ── */

export async function setupPushListeners(navigate: NavigateFunction): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  activeNavigate = navigate;
  if (listenersSetup) return;
  if (pushListenersSetupPromise) {
    await pushListenersSetupPromise;
    return;
  }

  pushListenersSetupPromise = (async () => {
    console.log('[Push] Setting up listeners');

    // Foreground: FCM delivers data but no banner → show local notification
    await PushNotifications.addListener('pushNotificationReceived', async (notification) => {
      console.log('[Push] pushNotificationReceived received:', JSON.stringify(notification));
      const payload = (notification.data ?? {}) as PushPayload;
      // iOS: APNs already presents the alert + bundled tone via presentationOptions;
      // a local notification here would duplicate it.
      if (Capacitor.getPlatform() === 'ios') return;
      if (isGuardPayload(payload)) {
        try {
          await LocalNotifications.schedule({ notifications: [{
            title: notification.title || payload.title || 'Solicitud de guardia',
            body: notification.body || payload.body || '',
            id: Math.floor(Math.random() * 2147483647),
            channelId: GUARD_CHANNEL_ID,
            extra: { type: 'guard_assignment', assignment_id: payload.assignment_id },
            smallIcon: 'ic_notification',
          }] });
        } catch (err) { console.error('[Push] Guard local notification error:', err); }
        return;
      }
      const title = notification.title || payload.title || 'Nueva emergencia';
      const body = notification.body || payload.body || '';
      const emergencyId = payload.emergencyId || payload.emergency_id || '';
      const channelId = payload.android_channel_id || notification.notification?.android?.channelId || DEFAULT_CHANNEL_ID;

      await showLocalNotification(title, body, {
        type: payload.type || 'new_emergency',
        emergencyId,
      }, channelId);
    });

    // Background/closed: user tapped the system notification
    await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
      console.log('[Push] Push tap:', JSON.stringify(action));
      const payload = action.notification.data as PushPayload;
      if (isGuardPayload(payload)) { activeNavigate?.(guardPath(payload)); return; }
      const emergencyId = payload?.emergencyId || payload?.emergency_id || '';
      if (emergencyId) {
        markNotificationOpened(emergencyId);
        activeNavigate?.(`/mobile/emergency/${emergencyId}`);
      }
    });

    // Foreground local notification tap
    await LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
      console.log('[Push] Local tap:', JSON.stringify(action));
      const extra = action.notification.extra as PushPayload | undefined;
      if (isGuardPayload(extra)) { activeNavigate?.(guardPath(extra!)); return; }
      const emergencyId = extra?.emergencyId || extra?.emergency_id || '';
      if (emergencyId) {
        markNotificationOpened(emergencyId);
        activeNavigate?.(`/mobile/emergency/${emergencyId}`);
      }
    });

    listenersSetup = true;
    console.log('[Push] Push listeners READY');
  })();

  try {
    await pushListenersSetupPromise;
  } catch (error) {
    pushListenersSetupPromise = null;
    throw error;
  }
}

/* ── Eager bootstrap ──
   Attach the registration listeners as soon as this module is imported, before
   any React effect runs, so `registration` can never fire without a listener. */
if (Capacitor.isNativePlatform()) {
  void ensureRegistrationListeners().catch((err) =>
    console.error('[Push] Eager registration listener setup failed:', err),
  );
}

/* ── Helpers ── */


export function simulatePushNotification(navigate: NavigateFunction, emergencyId: string): void {
  toast.info('Simulación: Nueva emergencia', {
    description: `Emergencia ${emergencyId.slice(0, 8)}... recibida`,
    action: { label: 'Ver detalle', onClick: () => navigate(`/mobile/emergency/${emergencyId}`) },
    duration: 6000,
  });
}

export async function sendPushToOrganization(
  organizationId: string, emergencyId: string, _title?: string, _body?: string
): Promise<void> {
  // The alert text is built on the server from the stored emergency.
  const payload = { organization_id: organizationId, emergency_id: emergencyId };
  console.log('[Push] Invoking edge function:', JSON.stringify(payload));
  try {
    const { data, error } = await supabase.functions.invoke('send-push-notification', { body: payload });
    if (error) console.error('[Push] Edge fn error:', error);
    else console.log('[Push] Edge fn response:', JSON.stringify(data));
  } catch (err: any) {
    console.error('[Push] Exception:', err?.message || err);
  }
}
