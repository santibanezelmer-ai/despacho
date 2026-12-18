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

/*
 * Every read or write of the remembered-login entry runs through this single
 * queue. A purge is "read, then write back", so without the queue a purge that
 * had already read the old entry could overwrite a newer "remember / do not
 * remember" decision. Queued, each operation sees the result of the previous
 * one and the user's latest decision is always the last word.
 */
let queue: Promise<unknown> = Promise.resolve();
function serialized<T>(op: () => Promise<T>): Promise<T> {
  const run = queue.then(op, op);
  queue = run.catch(() => undefined);
  return run;
}

/** Decision the store refused to take: undefined = none, null = forget, string = remember. */
let pendingDecision: string | null | undefined;
let cleanupPending = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryAttempt = 0;
const RETRY_DELAYS_MS = [1000, 5000, 30000];

function cleanupDone() {
  cleanupPending = false;
  retryAttempt = 0;
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
}

/** Storage failed: try again shortly, and again on every later login-data call. */
function cleanupFailed() {
  cleanupPending = true;
  if (retryTimer || retryAttempt >= RETRY_DELAYS_MS.length) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void purgeSavedPassword();
  }, RETRY_DELAYS_MS[retryAttempt++]);
}

/** True while a legacy password may still be stored because the last cleanup failed. */
export function isLoginCleanupPending(): boolean {
  return cleanupPending;
}

async function writeEmailOnly(email: string | null): Promise<void> {
  if (email) await Preferences.set({ key: SAVED_LOGIN_KEY, value: JSON.stringify({ email }) });
  else await Preferences.remove({ key: SAVED_LOGIN_KEY });
}

/**
 * Removes any password left by older versions, keeping the remembered e-mail.
 * Touches only the remembered-login entry, never the session. Never throws:
 * on a storage failure it returns null, logs without any stored value and
 * schedules another attempt.
 */
export function purgeSavedPassword(): Promise<string | null> {
  return serialized(async () => {
    try {
      if (pendingDecision !== undefined) {
        // A decision the store refused earlier wins over whatever is stored.
        await writeEmailOnly(pendingDecision);
        const decided = pendingDecision;
        pendingDecision = undefined;
        cleanupDone();
        return decided;
      }
      const { value } = await Preferences.get({ key: SAVED_LOGIN_KEY });
      const { email, hadSecret } = parseSaved(value);
      if (hadSecret) await writeEmailOnly(email);
      cleanupDone();
      return email;
    } catch {
      console.warn('[Login] could not clean remembered login data; will retry');
      cleanupFailed();
      return null;
    }
  });
}

/** Remembered e-mail for the login form (legacy passwords are purged first). */
export const loadSavedEmail = purgeSavedPassword;

function decide(email: string | null, label: string): Promise<void> {
  return serialized(async () => {
    try {
      await writeEmailOnly(email);
      pendingDecision = undefined;
      cleanupDone();
    } catch {
      console.warn(`[Login] could not ${label}; will retry`);
      pendingDecision = email; // re-applied by the next cleanup, never a password
      cleanupFailed();
    }
  });
}

export function saveRememberedEmail(email: string): Promise<void> {
  return decide(normalizeEmail(email) || null, 'save remembered e-mail');
}

export function clearRememberedLogin(): Promise<void> {
  return decide(null, 'clear remembered login data');
}

/** Test helper: forget in-memory retry state. */
export function __resetLoginCredentialsState(): void {
  pendingDecision = undefined;
  cleanupDone();
  queue = Promise.resolve();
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

export const SIGNUP_GENERIC_MESSAGE = 'No pudimos completar el registro. Revisa los datos e intenta de nuevo.';
export const SIGNUP_PASSWORD_MESSAGE = 'La contraseña no cumple los requisitos de seguridad. Usa una más larga y que no sea de uso común.';
export const SIGNUP_EMAIL_FORMAT_MESSAGE = 'Revisa el correo: el formato no es válido.';

/** The server said the address already has an account. Never shown to the user. */
export function isExistingAccountError(error: AuthErrorLike): boolean {
  const msg = (error?.message ?? '').toLowerCase();
  const code = (error?.code ?? '').toLowerCase();
  return code === 'user_already_exists' || code === 'email_exists' || /already (been )?registered|already exists/.test(msg);
}

/**
 * Sign-up failure text. Never echoes the server message and never says whether
 * the address is registered: callers treat isExistingAccountError() exactly
 * like a new registration. Only causes unrelated to the account are told apart.
 */
export function signUpErrorMessage(error: AuthErrorLike): string {
  const msg = (error?.message ?? '').toLowerCase();
  const code = (error?.code ?? '').toLowerCase();
  const status = error?.status;
  if (isExistingAccountError(error)) return SIGNUP_GENERIC_MESSAGE;
  if (status === 429 || /rate limit|too many/.test(msg)) return LOGIN_RATE_MESSAGE;
  if (typeof status === 'number' && status >= 500) return LOGIN_SERVER_MESSAGE;
  if (status === 0 || /failed to fetch|fetch failed|network|load failed|timeout|offline/.test(msg)) return LOGIN_NETWORK_MESSAGE;
  if (code === 'weak_password' || /password/.test(msg)) return SIGNUP_PASSWORD_MESSAGE;
  if (code === 'email_address_invalid' || /invalid.*(email|format)|email.*invalid/.test(msg)) return SIGNUP_EMAIL_FORMAT_MESSAGE;
  return SIGNUP_GENERIC_MESSAGE;
}
