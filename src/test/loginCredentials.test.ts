import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Preferences } from '@capacitor/preferences';
import {
  SAVED_LOGIN_KEY, LOGIN_FAILED_MESSAGE, LOGIN_NETWORK_MESSAGE, LOGIN_RATE_MESSAGE, LOGIN_SERVER_MESSAGE,
  loadSavedEmail, loginErrorMessage, normalizeEmail, purgeSavedPassword, saveRememberedEmail,
  clearRememberedLogin, isLoginCleanupPending, __resetLoginCredentialsState,
  isExistingAccountError, signUpErrorMessage, SIGNUP_GENERIC_MESSAGE, SIGNUP_PASSWORD_MESSAGE,
} from '@/lib/loginCredentials';

// The Capacitor plugin object is a proxy and cannot be spied on directly: wrap it
// with pass-through functions so single calls can be paused or made to fail.
vi.mock('@capacitor/preferences', async (importOriginal) => {
  const real = (await importOriginal<typeof import('@capacitor/preferences')>()).Preferences;
  return {
    Preferences: {
      get: vi.fn((o: { key: string }) => real.get(o)),
      set: vi.fn((o: { key: string; value: string }) => real.set(o)),
      remove: vi.fn((o: { key: string }) => real.remove(o)),
      clear: () => real.clear(),
    },
  };
});
const resetStore = () => { vi.mocked(Preferences.get).mockReset(); vi.mocked(Preferences.set).mockReset(); vi.mocked(Preferences.remove).mockReset(); };

const stored = async () => (await Preferences.get({ key: SAVED_LOGIN_KEY })).value;

describe('correo de acceso', () => {
  it('quita espacios y mayúsculas del correo', () => {
    expect(normalizeEmail('  EmilioBecerraC@Gmail.com ')).toBe('emiliobecerrac@gmail.com');
  });
});

describe('datos de acceso recordados', () => {
  beforeEach(async () => { vi.restoreAllMocks(); resetStore(); __resetLoginCredentialsState(); await Preferences.clear(); });

  it('purga la contraseña guardada por versiones anteriores y conserva solo el correo', async () => {
    await Preferences.set({ key: SAVED_LOGIN_KEY, value: JSON.stringify({ email: 'Vol@Bomberos.cl ', password: 'clave-antigua' }) });
    expect(await loadSavedEmail()).toBe('vol@bomberos.cl');
    const raw = await stored();
    expect(raw).not.toContain('clave-antigua');
    expect(JSON.parse(raw!)).toEqual({ email: 'vol@bomberos.cl' });
  });

  it('nunca escribe una contraseña al recordar', async () => {
    await saveRememberedEmail(' Vol@Bomberos.cl');
    expect(JSON.parse((await stored())!)).toEqual({ email: 'vol@bomberos.cl' });
  });

  it('elimina un registro ilegible en vez de conservarlo', async () => {
    await Preferences.set({ key: SAVED_LOGIN_KEY, value: 'no-json{password' });
    expect(await purgeSavedPassword()).toBeNull();
    expect(await stored()).toBeNull();
  });
});

describe('mensajes de error de acceso', () => {
  it('usa el mismo mensaje para clave errónea, cuenta inexistente, correo sin confirmar y cuenta bloqueada', () => {
    const cases = [
      { message: 'Invalid login credentials', status: 400, code: 'invalid_credentials' },
      { message: 'Email not confirmed', status: 400, code: 'email_not_confirmed' },
      { message: 'User not found', status: 400 },
      { message: 'User is banned', status: 400, code: 'user_banned' },
    ];
    for (const c of cases) expect(loginErrorMessage(c)).toBe(LOGIN_FAILED_MESSAGE);
  });

  it('distingue red, exceso de intentos y falla del servidor', () => {
    expect(loginErrorMessage({ message: 'Failed to fetch' })).toBe(LOGIN_NETWORK_MESSAGE);
    expect(loginErrorMessage({ message: 'Request rate limit reached', status: 429 })).toBe(LOGIN_RATE_MESSAGE);
    expect(loginErrorMessage({ message: 'Internal error', status: 503 })).toBe(LOGIN_SERVER_MESSAGE);
  });
});

const SESSION_KEY = 'operix.native.auth.session';
const LEGACY = JSON.stringify({ email: 'vol@bomberos.cl', password: 'clave-antigua' });

/** Makes the next Preferences.get resolve only when released, so a purge can be paused mid-way. */
function pauseNextRead() {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  // Reads the real value first (as an in-flight purge would), then waits.
  vi.mocked(Preferences.get).mockImplementationOnce(async (o) => {
    const raw = localStorage.getItem('CapacitorStorage.' + o.key);
    await gate;
    return { value: raw };
  });
  return { release };
}

describe('concurrencia entre la purga y la decisión de recordar', () => {
  beforeEach(async () => { vi.restoreAllMocks(); resetStore(); __resetLoginCredentialsState(); await Preferences.clear(); });

  it('una purga en curso no revive el correo si el usuario decide no recordarlo', async () => {
    await Preferences.set({ key: SAVED_LOGIN_KEY, value: LEGACY });
    const { release } = pauseNextRead();
    const purge = purgeSavedPassword();          // already read the legacy entry
    const decision = clearRememberedLogin();     // newer decision: do not remember
    release();
    await Promise.all([purge, decision]);
    expect(await stored()).toBeNull();
  });

  it('una purga en curso no reemplaza el correo nuevo por el antiguo', async () => {
    await Preferences.set({ key: SAVED_LOGIN_KEY, value: LEGACY });
    const { release } = pauseNextRead();
    const purge = purgeSavedPassword();
    const decision = saveRememberedEmail('Nuevo@Bomberos.cl');
    release();
    await Promise.all([purge, decision]);
    expect(JSON.parse((await stored())!)).toEqual({ email: 'nuevo@bomberos.cl' });
  });

  it('con muchas operaciones simultáneas gana la última decisión y nunca queda una contraseña', async () => {
    await Preferences.set({ key: SAVED_LOGIN_KEY, value: LEGACY });
    const ops: Promise<unknown>[] = [];
    for (let i = 0; i < 20; i++) {
      ops.push(purgeSavedPassword(), saveRememberedEmail(`u${i}@b.cl`), loadSavedEmail(), clearRememberedLogin());
    }
    ops.push(saveRememberedEmail('final@b.cl'), purgeSavedPassword());
    await Promise.all(ops);
    const raw = (await stored())!;
    expect(JSON.parse(raw)).toEqual({ email: 'final@b.cl' });
    expect(raw).not.toContain('clave-antigua');
  });
});

describe('fallas del almacenamiento local', () => {
  beforeEach(async () => { vi.restoreAllMocks(); resetStore(); __resetLoginCredentialsState(); await Preferences.clear(); });
  afterEach(() => { vi.useRealTimers(); });

  it('si la purga falla no lanza error, no registra credenciales y reintenta sola hasta eliminar la contraseña', async () => {
    await Preferences.set({ key: SAVED_LOGIN_KEY, value: LEGACY });
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fail = vi.mocked(Preferences.set).mockRejectedValue(new Error('disk full: {"password":"clave-antigua"}'));

    expect(await purgeSavedPassword()).toBeNull();
    expect(isLoginCleanupPending()).toBe(true);
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/clave-antigua|vol@bomberos/);

    fail.mockReset();                       // storage works again
    await vi.advanceTimersByTimeAsync(1100);  // automatic retry
    expect(isLoginCleanupPending()).toBe(false);
    expect(JSON.parse((await stored())!)).toEqual({ email: 'vol@bomberos.cl' });
  });

  it('si «no recordar» falla, el reintento aplica esa decisión en vez de conservar el correo', async () => {
    await Preferences.set({ key: SAVED_LOGIN_KEY, value: LEGACY });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fail = vi.mocked(Preferences.remove).mockRejectedValue(new Error('unavailable'));
    await clearRememberedLogin();
    expect(isLoginCleanupPending()).toBe(true);
    fail.mockReset();
    expect(await loadSavedEmail()).toBeNull(); // next login-screen load retries
    expect(await stored()).toBeNull();
    expect(isLoginCleanupPending()).toBe(false);
  });

  it('ninguna operación sobre los datos recordados toca la sesión guardada', async () => {
    const session = JSON.stringify({ access_token: 'jwt.a.b', refresh_token: 'refresh-1', expires_at: 1999999999 });
    await Preferences.set({ key: SESSION_KEY, value: session });
    await Preferences.set({ key: SAVED_LOGIN_KEY, value: LEGACY });
    vi.mocked(Preferences.set).mockClear(); vi.mocked(Preferences.remove).mockClear();

    await purgeSavedPassword();
    await saveRememberedEmail('a@b.cl');
    await clearRememberedLogin();
    localStorage.setItem('CapacitorStorage.' + SAVED_LOGIN_KEY, 'ilegible{');
    await loadSavedEmail();

    expect((await Preferences.get({ key: SESSION_KEY })).value).toBe(session);
    const writes = vi.mocked(Preferences.set).mock.calls.map(([o]) => o);
    const removals = vi.mocked(Preferences.remove).mock.calls.map(([o]) => o);
    expect(writes.length + removals.length).toBeGreaterThan(0);
    for (const o of [...writes, ...removals]) expect(o.key).toBe(SAVED_LOGIN_KEY);
    // every value ever written holds the e-mail and nothing else
    for (const o of writes) expect(Object.keys(JSON.parse(o.value))).toEqual(['email']);
  });
});

describe('mensajes de registro', () => {
  it('nunca revela que el correo ya tiene cuenta ni repite el texto del servidor', () => {
    const existing = [
      { message: 'User already registered', status: 422, code: 'user_already_exists' },
      { message: 'A user with this email address has already been registered', status: 422, code: 'email_exists' },
    ];
    for (const e of existing) {
      expect(isExistingAccountError(e)).toBe(true);
      expect(signUpErrorMessage(e)).toBe(SIGNUP_GENERIC_MESSAGE);
    }
    expect(signUpErrorMessage({ message: 'Database error saving new user', status: 400 })).toBe(SIGNUP_GENERIC_MESSAGE);
    expect(SIGNUP_GENERIC_MESSAGE).not.toMatch(/registrad|existe|cuenta/i);
  });

  it('distingue solo causas ajenas a la cuenta', () => {
    expect(signUpErrorMessage({ message: 'Password is known to be weak', status: 422, code: 'weak_password' })).toBe(SIGNUP_PASSWORD_MESSAGE);
    expect(signUpErrorMessage({ message: 'Failed to fetch' })).toBe(LOGIN_NETWORK_MESSAGE);
    expect(signUpErrorMessage({ message: 'email rate limit exceeded', status: 429 })).toBe(LOGIN_RATE_MESSAGE);
    expect(isExistingAccountError({ message: 'Password is known to be weak', code: 'weak_password' })).toBe(false);
  });
});
