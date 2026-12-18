import { describe, it, expect } from 'vitest';
import { migrateSessionToSecureStore, type KeyValueStore } from '@/services/secureSessionMigration';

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
});
