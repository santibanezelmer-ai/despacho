import { describe, it, expect, beforeEach } from 'vitest';
import { Preferences } from '@capacitor/preferences';
import {
  SAVED_LOGIN_KEY, LOGIN_FAILED_MESSAGE, LOGIN_NETWORK_MESSAGE, LOGIN_RATE_MESSAGE, LOGIN_SERVER_MESSAGE,
  loadSavedEmail, loginErrorMessage, normalizeEmail, purgeSavedPassword, saveRememberedEmail,
} from '@/lib/loginCredentials';

const stored = async () => (await Preferences.get({ key: SAVED_LOGIN_KEY })).value;

describe('correo de acceso', () => {
  it('quita espacios y mayúsculas del correo', () => {
    expect(normalizeEmail('  EmilioBecerraC@Gmail.com ')).toBe('emiliobecerrac@gmail.com');
  });
});

describe('datos de acceso recordados', () => {
  beforeEach(async () => { await Preferences.clear(); });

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
