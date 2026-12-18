import { Preferences } from '@capacitor/preferences';

/**
 * Remembered login data. Only the e-mail is ever stored: the password is never
 * written to device or browser storage, and passwords saved by older versions
 * are purged on sight. Session persistence is a separate concern handled by
 * the auth client and src/services/nativeAuthStorage.ts.
 */
export const SAVED_LOGIN_KEY = 'operix.saved.credentials';

/** E-mail only. Never apply this (or any transformation) to a password. */
export function normalizeEmail(raw: string): string {
  return (raw ?? '').trim().toLowerCase();
}

function parseSaved(value: string | null): { email: string | null; hadSecret: boolean } {
  if (!value) return { email: null, hadSecret: false };
  try {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object') return { email: null, hadSecret: true };
    const email = typeof parsed.email === 'string' ? normalizeEmail(parsed.email) : '';
    const hadSecret = Object.keys(parsed).some((k) => k !== 'email');
    return { email: email || null, hadSecret };
  } catch {
    return { email: null, hadSecret: true }; // unreadable payload: drop it
  }
}

/**
 * Removes any password left by older versions, keeping the remembered e-mail.
 * Touches only the remembered-login entry, never the session.
 */
export async function purgeSavedPassword(): Promise<string | null> {
  try {
    const { value } = await Preferences.get({ key: SAVED_LOGIN_KEY });
    const { email, hadSecret } = parseSaved(value);
    if (hadSecret) {
      if (email) await Preferences.set({ key: SAVED_LOGIN_KEY, value: JSON.stringify({ email }) });
      else await Preferences.remove({ key: SAVED_LOGIN_KEY });
    }
    return email;
  } catch (err) {
    console.warn('[Login] could not clean remembered login data');
    return null;
  }
}

/** Remembered e-mail for the login form (legacy passwords are purged first). */
export const loadSavedEmail = purgeSavedPassword;

export async function saveRememberedEmail(email: string): Promise<void> {
  const normalized = normalizeEmail(email);
  try {
    if (!normalized) await Preferences.remove({ key: SAVED_LOGIN_KEY });
    else await Preferences.set({ key: SAVED_LOGIN_KEY, value: JSON.stringify({ email: normalized }) });
  } catch {
    console.warn('[Login] could not save remembered e-mail');
  }
}

export async function clearRememberedLogin(): Promise<void> {
  try {
    await Preferences.remove({ key: SAVED_LOGIN_KEY });
  } catch {
    console.warn('[Login] could not clear remembered login data');
  }
}

type AuthErrorLike = { message?: string; status?: number; code?: string } | null | undefined;

export const LOGIN_FAILED_MESSAGE =
  'No pudimos iniciar sesión con esos datos. Revisa el correo y la contraseña; si tu cuenta es nueva, confirma antes tu correo. Si no recuerdas la clave, usa «¿Olvidaste tu contraseña?»';
export const LOGIN_NETWORK_MESSAGE = 'No hay conexión con el servidor. Revisa tu internet e intenta de nuevo.';
export const LOGIN_RATE_MESSAGE = 'Demasiados intentos seguidos. Espera unos minutos antes de volver a intentar.';
export const LOGIN_SERVER_MESSAGE = 'El servicio no está disponible en este momento. Intenta de nuevo en unos minutos.';

/**
 * Sign-in failure text. Every credential-related rejection (wrong password,
 * unknown account, unconfirmed e-mail, blocked account) yields the SAME
 * message, so the form never reveals whether an account exists. Only causes
 * unrelated to the account (network, rate limit, server) are told apart.
 */
export function loginErrorMessage(error: AuthErrorLike): string {
  const msg = (error?.message ?? '').toLowerCase();
  const status = error?.status;
  if (status === 429 || /rate limit|too many/.test(msg)) return LOGIN_RATE_MESSAGE;
  if (typeof status === 'number' && status >= 500) return LOGIN_SERVER_MESSAGE;
  if (status === 0 || /failed to fetch|fetch failed|network|load failed|timeout|offline/.test(msg)) return LOGIN_NETWORK_MESSAGE;
  return LOGIN_FAILED_MESSAGE;
}
