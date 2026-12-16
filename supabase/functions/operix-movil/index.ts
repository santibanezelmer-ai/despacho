// Operix Móvil — API de dispositivos instalados en móviles de emergencia.
// Esta función NO es la aplicación móvil: es la infraestructura que la futura
// aplicación "Operix Móvil" consumirá. Los dispositivos NO usan cuenta de
// usuario: se activan con un código temporal de un solo uso y luego se
// autentican con un token propio (header `x-device-token`).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';

const headers = { ...corsHeaders, 'Content-Type': 'application/json' };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers });

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

const VEHICLE_STATUSES = ['disponible', 'en_servicio', 'mantencion', 'fuera_servicio'] as const;

async function sha256(value: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function newDeviceToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(36));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

/** Resuelve el dispositivo a partir del header `x-device-token`. */
async function authDevice(req: Request) {
  const token = req.headers.get('x-device-token') ?? '';
  if (token.length < 20) return null;
  const { data } = await supabase
    .from('vehicle_devices')
    .select('id, organization_id, vehicle_id, name, status, last_seen_at')
    .eq('token_hash', await sha256(token))
    .maybeSingle();
  if (!data || data.status !== 'active') return null;
  // Un dispositivo solo opera mientras su organización esté activa,
  // igual que el resto de la aplicación.
  if (!(await orgIsActive(data.organization_id))) return null;
  return data;
}

async function orgIsActive(orgId: string): Promise<boolean> {
  const { data } = await supabase
    .from('organizations')
    .select('status')
    .eq('id', orgId)
    .maybeSingle();
  return data?.status === 'active';
}

/**
 * Marca actividad del dispositivo como máximo una vez por minuto.
 * Sin esta limitación, cada envío GPS generaba un UPDATE (decenas de miles
 * por día) y contribuía a saturar la base de datos.
 */
const TOUCH_INTERVAL_MS = 60_000;
async function touchDevice(device: { id: string; last_seen_at?: string | null }) {
  const last = device.last_seen_at ? new Date(device.last_seen_at).getTime() : 0;
  if (Date.now() - last < TOUCH_INTERVAL_MS) return;
  await supabase
    .from('vehicle_devices')
    .update({ last_seen_at: new Date().toISOString() })
    .eq('id', device.id);
}

/** Emergencia activa a la que está asignado el móvil (lógica existente). */
async function activeEmergencyForVehicle(orgId: string, vehicleId: string) {
  const { data: links } = await supabase
    .from('emergency_vehicles')
    .select('emergency_id, assigned_at, released_at')
    .eq('organization_id', orgId)
    .eq('vehicle_id', vehicleId)
    .is('released_at', null)
    .order('assigned_at', { ascending: false })
    .limit(5);

  for (const link of links ?? []) {
    const { data: emg } = await supabase
      .from('emergencies')
      .select('id, folio, status, address, reference, observations, latitude, longitude, created_at, emergency_keys(code, name, color)')
      .eq('id', link.emergency_id)
      .neq('status', 'finalizada')
      .maybeSingle();
    if (emg) return emg;
  }
  return null;
}

async function vehiclesOfOrg(orgId: string) {
  const { data } = await supabase
    .from('vehicles')
    .select('id, code, type, status, companies(name)')
    .eq('organization_id', orgId)
    .order('code');
  return data ?? [];
}

/**
 * Política de frecuencia GPS adaptativa (reglas determinísticas, sin IA).
 * La decisión final la aplica LocationService en Android; aquí se publica la
 * regla vigente para que el cliente no necesite lógica de negocio duplicada.
 */
function gpsPolicy(status: string | null | undefined, hasEmergency: boolean) {
  if (hasEmergency) {
    return {
      reason: 'emergencia_activa',
      tracking: true,
      interval_seconds: 5,
      idle_interval_seconds: 5, // la emergencia ignora la detección de detención
      idle_after_seconds: null as number | null,
      idle_distance_meters: 25,
    };
  }
  const base = {
    reason: status ?? 'desconocido',
    tracking: true,
    interval_seconds: 30,
    idle_interval_seconds: 60,
    idle_after_seconds: 120 as number | null,
    idle_distance_meters: 25,
  };
  switch (status) {
    case 'en_servicio':
      return { ...base, interval_seconds: 15 };
    case 'disponible':
      return { ...base, interval_seconds: 30 };
    case 'mantencion':
    case 'fuera_servicio':
      return {
        reason: status,
        tracking: false,
        interval_seconds: null,
        idle_interval_seconds: null,
        idle_after_seconds: null as number | null,
        idle_distance_meters: 25,
      };
    default:
      return base;
  }
}


Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const action = new URL(req.url).pathname.split('/').filter(Boolean).pop() ?? '';
    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};

    // ---------- 1. Activación del dispositivo (atómica) ----------
    if (action === 'activate') {
      const code = String(body?.code ?? '').trim().toUpperCase();
      if (code.length < 6) return json({ error: 'Código no válido' }, 400);

      const { data: codeRow } = await supabase
        .from('vehicle_device_codes')
        .select('id, organization_id, label, expires_at, used_at, used_by_device_id, is_permanent, vehicle_id, revoked_at')
        .eq('code', code)
        .maybeSingle();

      if (!codeRow || codeRow.revoked_at) return json({ error: 'Código no válido' }, 410);
      if (!codeRow.is_permanent && new Date(codeRow.expires_at).getTime() < Date.now()) {
        return json({ error: 'El código ha expirado' }, 410);
      }
      if (!(await orgIsActive(codeRow.organization_id))) {
        return json({ error: 'La organización no está activa' }, 403);
      }

      const deviceName = String(body?.device_name ?? codeRow.label ?? 'Dispositivo móvil').slice(0, 80);
      const platform = String(body?.platform ?? 'unknown').slice(0, 40);
      const token = newDeviceToken();
      const tokenHash = await sha256(token);

      // ---- Código permanente de móvil: reutilizable, asocia el móvil ----
      if (codeRow.is_permanent && codeRow.vehicle_id) {
        const now = new Date().toISOString();
        // Revoca dispositivos anteriores de ese móvil (una sola tablet activa por móvil).
        await supabase
          .from('vehicle_devices')
          .update({ status: 'revoked', revoked_at: now, vehicle_id: null })
          .eq('organization_id', codeRow.organization_id)
          .eq('vehicle_id', codeRow.vehicle_id)
          .eq('status', 'active');

        const { data: device, error } = await supabase
          .from('vehicle_devices')
          .insert({
            organization_id: codeRow.organization_id,
            vehicle_id: codeRow.vehicle_id,
            vehicle_changed_at: now,
            name: deviceName,
            platform,
            token_hash: tokenHash,
          })
          .select('id')
          .single();
        if (error || !device) return json({ error: error?.message ?? 'No se pudo crear el dispositivo' }, 400);

        await supabase
          .from('vehicle_device_codes')
          .update({ last_used_at: now, used_by_device_id: device.id })
          .eq('id', codeRow.id);

        const [{ data: org }, { data: vehicle }] = await Promise.all([
          supabase.from('organizations').select('id, name, time_format').eq('id', codeRow.organization_id).maybeSingle(),
          supabase.from('vehicles').select('id, code, type, status').eq('id', codeRow.vehicle_id).maybeSingle(),
        ]);

        return json({
          device_id: device.id,
          device_token: token,
          device_name: deviceName,
          organization: org,
          vehicle,
          vehicles: await vehiclesOfOrg(codeRow.organization_id),
        });
      }


      // Reserva atómica del código: solo un intento puede pasar de aquí.
      const { data: claimed } = await supabase
        .from('vehicle_device_codes')
        .update({ used_at: new Date().toISOString() })
        .eq('id', codeRow.id)
        .is('used_at', null)
        .select('id')
        .maybeSingle();

      let deviceId: string | null = null;

      if (claimed) {
        const { data: device, error } = await supabase
          .from('vehicle_devices')
          .insert({
            organization_id: codeRow.organization_id,
            name: deviceName,
            platform,
            token_hash: tokenHash,
          })
          .select('id')
          .single();

        if (error || !device) {
          // Falla al crear: se libera el código para que pueda reintentarse.
          await supabase
            .from('vehicle_device_codes')
            .update({ used_at: null, used_by_device_id: null })
            .eq('id', codeRow.id);
          return json({ error: error?.message ?? 'No se pudo crear el dispositivo' }, 400);
        }

        deviceId = device.id;
        await supabase
          .from('vehicle_device_codes')
          .update({ used_by_device_id: device.id })
          .eq('id', codeRow.id);
      } else {
        // El código ya fue consumido: solo se permite reintento idempotente
        // (misma solicitud repetida) sobre el dispositivo recién creado que
        // aún no ha tenido actividad. Evita duplicados y falsos 410.
        const usedAt = codeRow.used_at ? new Date(codeRow.used_at).getTime() : 0;
        const fresh = Date.now() - usedAt < 15 * 60 * 1000;
        if (!codeRow.used_by_device_id || !fresh) {
          return json({ error: 'El código ya fue utilizado' }, 410);
        }

        const { data: existing } = await supabase
          .from('vehicle_devices')
          .select('id, status, last_seen_at, vehicle_id')
          .eq('id', codeRow.used_by_device_id)
          .eq('organization_id', codeRow.organization_id)
          .maybeSingle();

        if (!existing || existing.status !== 'active' || existing.last_seen_at || existing.vehicle_id) {
          return json({ error: 'El código ya fue utilizado' }, 410);
        }

        // Se rota el token del mismo dispositivo (no se crea otro).
        const { error: rotErr } = await supabase
          .from('vehicle_devices')
          .update({ token_hash: tokenHash, name: deviceName, platform })
          .eq('id', existing.id);
        if (rotErr) return json({ error: 'El código ya fue utilizado' }, 410);
        deviceId = existing.id;
      }

      const { data: org } = await supabase
        .from('organizations')
        .select('id, name, time_format')
        .eq('id', codeRow.organization_id)
        .maybeSingle();

      return json({
        device_id: deviceId,
        device_token: token,
        device_name: deviceName,
        organization: org,
        vehicles: await vehiclesOfOrg(codeRow.organization_id),
      });
    }


    // ---------- Rutas autenticadas por dispositivo ----------
    const device = await authDevice(req);
    if (!device) return json({ error: 'Dispositivo no autorizado' }, 401);

    if (action === 'vehicles') {
      return json({ vehicles: await vehiclesOfOrg(device.organization_id) });
    }

    // ---------- 2. Asociación dispositivo → móvil ----------
    if (action === 'select-vehicle') {
      const vehicleId = String(body?.vehicle_id ?? '');
      const { data: vehicle } = await supabase
        .from('vehicles')
        .select('id, code, status')
        .eq('id', vehicleId)
        .eq('organization_id', device.organization_id)
        .maybeSingle();
      if (!vehicle) return json({ error: 'Móvil no encontrado en esta organización' }, 404);

      // La asociación es única: un dispositivo ya asociado no puede pasarse a
      // otro móvil por su cuenta. El cambio se hace desde la consola, activando
      // de nuevo con el código del móvil correspondiente.
      if (device.vehicle_id && device.vehicle_id !== vehicle.id) {
        return json({ error: 'Este dispositivo ya está asociado a otro móvil. Solicite a Central un nuevo código de activación para cambiarlo.' }, 403);
      }
      if (device.vehicle_id === vehicle.id) return json({ ok: true, vehicle });

      // Un móvil admite una sola tablet activa: no se puede tomar uno ya ocupado.
      const { data: taken } = await supabase
        .from('vehicle_devices')
        .select('id')
        .eq('organization_id', device.organization_id)
        .eq('vehicle_id', vehicle.id)
        .eq('status', 'active')
        .neq('id', device.id)
        .limit(1);
      if (taken && taken.length > 0) {
        return json({ error: 'Ese móvil ya tiene un dispositivo activo. Solicite a Central un código de activación del móvil.' }, 409);
      }

      await supabase
        .from('vehicle_devices')
        .update({
          vehicle_id: vehicle.id,
          vehicle_changed_at: new Date().toISOString(),
          last_seen_at: new Date().toISOString(),
        })
        .eq('id', device.id)
        .is('vehicle_id', null);

      return json({ ok: true, vehicle });
    }

    if (action === 'session') {
      const vehicle = device.vehicle_id
        ? (await supabase
            .from('vehicles')
            .select('id, code, type, status, companies(name)')
            .eq('id', device.vehicle_id)
            .maybeSingle()).data
        : null;
      const last = device.vehicle_id
        ? (await supabase
            .from('vehicle_last_positions')
            .select('latitude, longitude, accuracy, speed, heading, captured_at, updated_at')
            .eq('vehicle_id', device.vehicle_id)
            .maybeSingle()).data
        : null;

      await touchDevice(device);

      const emergency = vehicle
        ? await activeEmergencyForVehicle(device.organization_id, vehicle.id)
        : null;

      return json({
        device: { id: device.id, name: device.name, organization_id: device.organization_id },
        vehicle,
        last_position: last,
        emergency,
        gps_policy: gpsPolicy(vehicle?.status, !!emergency),
      });

    }

    // ---------- 3. Ubicación GPS (individual o por lotes) ----------
    if (action === 'position') {
      if (!device.vehicle_id) return json({ error: 'El dispositivo no tiene un móvil asociado' }, 409);

      const incoming = Array.isArray(body?.positions) ? body.positions : [body];
      const emergency = await activeEmergencyForVehicle(device.organization_id, device.vehicle_id);

      const rows = incoming
        .map((p: any) => {
          const lat = num(p?.latitude);
          const lng = num(p?.longitude);
          if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
          const ts = p?.timestamp ?? p?.captured_at;
          const captured = ts ? new Date(ts) : new Date();
          return {
            organization_id: device.organization_id,
            device_id: device.id,
            vehicle_id: device.vehicle_id,
            emergency_id: emergency?.id ?? null,
            latitude: lat,
            longitude: lng,
            accuracy: num(p?.accuracy),
            speed: num(p?.speed),
            heading: num(p?.heading),
            captured_at: Number.isNaN(captured.getTime())
              ? new Date().toISOString()
              : captured.toISOString(),
          };
        })
        .filter(Boolean);

      if (!rows.length) return json({ error: 'Coordenadas no válidas' }, 400);

      const { error } = await supabase.from('vehicle_positions').insert(rows as any[]);
      if (error) return json({ error: error.message }, 400);

      await touchDevice(device);

      const { data: statusRow } = await supabase
        .from('vehicles')
        .select('status')
        .eq('id', device.vehicle_id)
        .maybeSingle();

      return json({
        ok: true,
        accepted: rows.length,
        emergency_id: emergency?.id ?? null,
        gps_policy: gpsPolicy(statusRow?.status, !!emergency),
      });

    }

    // ---------- 4. Estado operacional (estados existentes) ----------
    if (action === 'vehicle-status') {
      if (!device.vehicle_id) return json({ error: 'El dispositivo no tiene un móvil asociado' }, 409);
      const status = String(body?.status ?? '');
      if (!VEHICLE_STATUSES.includes(status as any)) {
        return json({ error: 'Estado no válido', allowed: VEHICLE_STATUSES }, 400);
      }
      const { error } = await supabase
        .from('vehicles')
        .update({ status })
        .eq('id', device.vehicle_id)
        .eq('organization_id', device.organization_id);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true, status });
    }

    // ---------- 5. Claves operativas (solicitud; la consola confirma) ----------
    if (action === 'operational-key') {
      if (!device.vehicle_id) return json({ error: 'El dispositivo no tiene un móvil asociado' }, 409);
      const rawKey = body?.key ?? body?.status;
      const rawMsg = typeof body?.message === 'string' ? body.message.trim().slice(0, 4000)
        : typeof body?.pre_report === 'string' ? body.pre_report.trim().slice(0, 4000) : '';
      const message = rawMsg.length > 0 ? rawMsg : null;
      let key = rawKey == null ? '' : String(rawKey).trim().toUpperCase();
      if (key === 'PREINFORME' || (!key && message)) key = 'PRE-INFORME';
      const ALLOWED = ['6-3', '6-7', '6-8', '6-9', '6-10', 'PRE-INFORME'];
      if (!ALLOWED.includes(key)) return json({ error: 'Clave no válida', allowed: ALLOWED }, 400);
      if (key === 'PRE-INFORME' && !message) return json({ error: 'El pre-informe requiere un mensaje' }, 400);

      const { data: link } = await supabase
        .from('emergency_vehicles')
        .select('id, emergency_id')
        .eq('organization_id', device.organization_id)
        .eq('vehicle_id', device.vehicle_id)
        .is('released_at', null)
        .order('assigned_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!link) return json({ error: 'El móvil no está asignado a una emergencia activa' }, 409);

      const ts = body?.timestamp ?? body?.reported_at;
      const d = ts ? new Date(ts) : new Date();
      const reportedAt = Number.isNaN(d.getTime()) || d.getTime() > Date.now() + 120_000
        ? new Date().toISOString()
        : d.toISOString();
      const lat = num(body?.latitude);
      const lng = num(body?.longitude);
      const odo = num(body?.odometer_end ?? body?.odometer);

      const base = {
        organization_id: device.organization_id,
        emergency_id: link.emergency_id,
        emergency_vehicle_id: link.id,
        vehicle_id: device.vehicle_id,
        device_id: device.id,
        reported_at: reportedAt,
        latitude: lat !== null && Math.abs(lat) <= 90 ? lat : null,
        longitude: lng !== null && Math.abs(lng) <= 180 ? lng : null,
      };
      const created: unknown[] = [];

      // Clave operativa: una sola pendiente por móvil (la anterior queda reemplazada).
      if (key !== 'PRE-INFORME') {
        await supabase
          .from('vehicle_operational_requests')
          .update({ status: 'reemplazada', resolved_at: new Date().toISOString() })
          .eq('emergency_vehicle_id', link.id)
          .eq('status', 'pendiente')
          .neq('requested_status', 'PRE-INFORME');
        const { data, error } = await supabase
          .from('vehicle_operational_requests')
          .insert({ ...base, requested_status: key, odometer_end: odo !== null && odo >= 0 ? Math.round(odo) : null })
          .select('id, requested_status, reported_at, status')
          .single();
        if (error) return json({ error: error.message }, 400);
        created.push(data);
      }

      // Pre-informe (solo o adjunto a una clave): ticket independiente, se acumulan.
      if (message) {
        const { data, error } = await supabase
          .from('vehicle_operational_requests')
          .insert({ ...base, requested_status: 'PRE-INFORME', message })
          .select('id, requested_status, reported_at, status')
          .single();
        if (error) return json({ error: error.message }, 400);
        created.push(data);
      }

      await touchDevice(device);
      const label = key === 'PRE-INFORME' ? 'Pre-informe' : message ? `${key} + pre-informe` : key;
      return json({ ok: true, request: created[0], requests: created, message: `${label} enviado a Central · Pendiente de confirmación` });
    }

    if (action === 'operational-key-status') {
      if (!device.vehicle_id) return json({ requests: [] });
      const { data } = await supabase
        .from('vehicle_operational_requests')
        .select('id, requested_status, reported_at, status, resolved_at')
        .eq('vehicle_id', device.vehicle_id)
        .order('created_at', { ascending: false })
        .limit(5);
      return json({ requests: data ?? [] });
    }

    return json({ error: 'Acción no soportada' }, 404);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
