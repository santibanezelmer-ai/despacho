/**
 * PREPARED, NOT WIRED. Nothing imports this module yet.
 *
 * One-way move of the native session backup from Capacitor Preferences
 * (UserDefaults / SharedPreferences, unencrypted) to a hardware-backed store
 * (iOS Keychain / Android Keystore). It is storage-agnostic on purpose: the
 * secure store is injected, so no native plugin is required to test the rules.
 * See docs/native-secure-storage-migration.md before activating it.
 *
 * Guarantees:
 *  - The legacy copy is deleted only after the secure copy was written AND
 *    read back identical. Any failure leaves the legacy copy untouched, so an
 *    existing session is never lost by the migration.
 *  - It never talks to the auth server and never rotates a refresh token.
 *  - Idempotent: safe to run on every app start.
 */
export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export type SecureMigrationResult =
  | 'migrated'        // moved now, legacy copy removed
  | 'already-secure'  // secure copy present; stale legacy copy (if any) removed
  | 'nothing-to-move' // no session stored anywhere
  | 'kept-legacy';    // secure store unavailable or unverified: legacy kept as is

function looksLikeSession(raw: string | null): boolean {
  if (!raw) return false;
  try {
    const s = JSON.parse(raw);
    return !!s && typeof s.access_token === 'string' && typeof s.refresh_token === 'string';
  } catch {
    return false;
  }
}

function expiresAt(raw: string): number {
  try {
    const v = JSON.parse(raw)?.expires_at;
    return typeof v === 'number' ? v : 0;
  } catch {
    return 0;
  }
}

export async function migrateSessionToSecureStore(
  legacy: KeyValueStore,
  secure: KeyValueStore,
  key: string,
): Promise<SecureMigrationResult> {
  let legacyValue: string | null = null;
  try {
    legacyValue = await legacy.get(key);
  } catch {
    return 'kept-legacy';
  }

  let secureValue: string | null = null;
  try {
    secureValue = await secure.get(key);
  } catch {
    return 'kept-legacy'; // secure store unavailable on this device
  }

  const legacyOk = looksLikeSession(legacyValue);
  const secureOk = looksLikeSession(secureValue);

  if (secureOk) {
    // A legacy copy newer than the secure one (app downgraded and upgraded
    // again) must win; otherwise the legacy copy is just a stale duplicate.
    if (!legacyOk || expiresAt(legacyValue!) <= expiresAt(secureValue!)) {
      if (legacyValue !== null) {
        try { await legacy.remove(key); } catch { /* retried on next start */ }
      }
      return 'already-secure';
    }
  }

  if (!legacyOk) return 'nothing-to-move';

  try {
    await secure.set(key, legacyValue!);
    const readBack = await secure.get(key);
    if (readBack !== legacyValue) return 'kept-legacy';
  } catch {
    return 'kept-legacy';
  }

  try {
    await legacy.remove(key);
  } catch {
    // Secure copy is verified; the duplicate is removed on a later start.
  }
  return 'migrated';
}
