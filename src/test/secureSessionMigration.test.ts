import { describe, it, expect } from 'vitest';
import { migrateSessionToSecureStore, sessionExpiry, type KeyValueStore } from '@/services/secureSessionMigration';

const KEY = 'operix.native.auth.session';
const session = (exp: number) => JSON.stringify({ access_token: 'a', refresh_token: 'r' + exp, expires_at: exp });

function memory(initial?: string, opts: { failSet?: boolean; corruptOnSet?: boolean; failGet?: boolean } = {}) {
  let value: string | null = initial ?? null;
  const store: KeyValueStore & { peek: () => string | null } = {
    get: async () => { if (opts.failGet) throw new Error('unavailable'); return value; },
    set: async (_k, v) => { if (opts.failSet) throw new Error('denied'); value = opts.corruptOnSet ? v + 'x' : v; },
    remove: async () => { value = null; },
    peek: () => value,
  };
  return store;
}

describe('migración de sesión a almacenamiento seguro (preparada, sin activar)', () => {
  it('mueve la sesión y borra la copia antigua solo tras verificar la nueva', async () => {
    const legacy = memory(session(100)); const secure = memory();
    expect(await migrateSessionToSecureStore(legacy, secure, KEY)).toBe('migrated');
    expect(secure.peek()).toBe(session(100));
    expect(legacy.peek()).toBeNull();
  });

  it('conserva la sesión antigua si el almacén seguro falla o no devuelve lo escrito', async () => {
    for (const secure of [memory(undefined, { failSet: true }), memory(undefined, { corruptOnSet: true }), memory(undefined, { failGet: true })]) {
      const legacy = memory(session(100));
      expect(await migrateSessionToSecureStore(legacy, secure, KEY)).toBe('kept-legacy');
      expect(legacy.peek()).toBe(session(100));
    }
  });

  it('no reemplaza una sesión segura más reciente por una copia antigua', async () => {
    const legacy = memory(session(100)); const secure = memory(session(200));
    expect(await migrateSessionToSecureStore(legacy, secure, KEY)).toBe('already-secure');
    expect(secure.peek()).toBe(session(200));
    expect(legacy.peek()).toBeNull();
  });

  it('no hace nada cuando no hay sesión guardada', async () => {
    expect(await migrateSessionToSecureStore(memory(), memory(), KEY)).toBe('nothing-to-move');
  });

  // ---- casos límite ----
  const undated = (id: string) => JSON.stringify({ access_token: 'opaque-' + id, refresh_token: 'r-' + id });
  const jwt = (exp: number) => `h.${btoa(JSON.stringify({ exp })).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')}.s`;
  const jwtOnly = (exp: number) => JSON.stringify({ access_token: jwt(exp), refresh_token: 'r' + exp });

  it('con dos sesiones distintas y sin fecha en ninguna no borra ni sobrescribe nada', async () => {
    const legacy = memory(undated('L')); const secure = memory(undated('S'));
    expect(await migrateSessionToSecureStore(legacy, secure, KEY)).toBe('undetermined');
    expect(legacy.peek()).toBe(undated('L'));
    expect(secure.peek()).toBe(undated('S'));
    // repetible: sigue igual en el siguiente arranque
    expect(await migrateSessionToSecureStore(legacy, secure, KEY)).toBe('undetermined');
    expect(legacy.peek()).toBe(undated('L'));
  });

  it('con dos copias idénticas sin fecha elimina solo el duplicado antiguo', async () => {
    const legacy = memory(undated('X')); const secure = memory(undated('X'));
    expect(await migrateSessionToSecureStore(legacy, secure, KEY)).toBe('already-secure');
    expect(secure.peek()).toBe(undated('X'));
    expect(legacy.peek()).toBeNull();
  });

  it('sin expires_at usa el vencimiento del propio token para decidir cuál es más reciente', async () => {
    expect(sessionExpiry(jwtOnly(500))).toBe(500);
    const legacy = memory(jwtOnly(500)); const secure = memory(jwtOnly(300));
    expect(await migrateSessionToSecureStore(legacy, secure, KEY)).toBe('migrated');
    expect(secure.peek()).toBe(jwtOnly(500));
    expect(legacy.peek()).toBeNull();

    const legacy2 = memory(jwtOnly(300)); const secure2 = memory(jwtOnly(500));
    expect(await migrateSessionToSecureStore(legacy2, secure2, KEY)).toBe('already-secure');
    expect(secure2.peek()).toBe(jwtOnly(500));
  });

  it('una copia con fecha prevalece sobre una sin fecha, en cualquier sentido', async () => {
    const legacy = memory(session(100)); const secure = memory(undated('S'));
    expect(await migrateSessionToSecureStore(legacy, secure, KEY)).toBe('migrated');
    expect(secure.peek()).toBe(session(100));

    const legacy2 = memory(undated('L')); const secure2 = memory(session(100));
    expect(await migrateSessionToSecureStore(legacy2, secure2, KEY)).toBe('already-secure');
    expect(secure2.peek()).toBe(session(100));
    expect(legacy2.peek()).toBeNull();
  });

  it('con la misma fecha conserva la copia segura', async () => {
    const other = JSON.stringify({ access_token: 'b', refresh_token: 'otro', expires_at: 100 });
    const legacy = memory(other); const secure = memory(session(100));
    expect(await migrateSessionToSecureStore(legacy, secure, KEY)).toBe('already-secure');
    expect(secure.peek()).toBe(session(100));
  });

  it('trata como sin fecha los valores inválidos (0, negativos, texto, NaN)', () => {
    for (const bad of [0, -5, 'abc', null, NaN]) {
      expect(sessionExpiry(JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_at: bad }))).toBeNull();
    }
    expect(sessionExpiry(JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_at: '250' }))).toBe(250);
    expect(sessionExpiry('{"access_token":"","refresh_token":"r","expires_at":9}')).toBeNull();
  });

  it('si la copia segura no se puede verificar la retira y conserva la antigua', async () => {
    const legacy = memory(session(100)); const secure = memory(undefined, { corruptOnSet: true });
    expect(await migrateSessionToSecureStore(legacy, secure, KEY)).toBe('kept-legacy');
    expect(legacy.peek()).toBe(session(100));
    expect(secure.peek()).toBeNull();
  });

  it('sigue sin estar conectada a la aplicación', async () => {
    const files = import.meta.glob('/src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    const importers = Object.entries(files)
      .filter(([path, code]) => !path.includes('/src/test/') && !path.endsWith('secureSessionMigration.ts') && code.includes('secureSessionMigration'))
      .map(([path]) => path);
    expect(importers).toEqual([]);
  });
});
