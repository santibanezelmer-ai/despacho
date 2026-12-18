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
 *  - Two different sessions whose age cannot be compared are both kept
 *    ('undetermined'); nothing is deleted on a guess.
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
  | 'kept-legacy'     // secure store unavailable or unverified: legacy kept as is
  | 'undetermined';   // two different sessions and no way to tell the newer: both kept

function parseSession(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw);
    return s && typeof s === 'object' && typeof s.access_token === 'string' && s.access_token
      && typeof s.refresh_token === 'string' && s.refresh_token ? s : null;
  } catch {
    return null;
  }
}

function positive(v: unknown): number | null {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null;
}

/** `exp` claim of a JWT access token, read locally; no signature check, no network. */
function jwtExpiry(token: unknown): number | null {
  if (typeof token !== 'string') return null;
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    return positive(JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)))?.exp);
  } catch {
    return null;
  }
}

/**
 * When the session stops being valid (epoch seconds), or null when it cannot be
 * known. `expires_at` first; without it, the expiry inside the access token.
 */
export function sessionExpiry(raw: string | null): number | null {
  const s = parseSession(raw);
  if (!s) return null;
  return positive(s.expires_at) ?? jwtExpiry(s.access_token);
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

  const legacyOk = parseSession(legacyValue) !== null;
  const secureOk = parseSession(secureValue) !== null;

  const dropLegacy = async (): Promise<SecureMigrationResult> => {
    if (legacyValue !== null) {
      try { await legacy.remove(key); } catch { /* retried on next start */ }
    }
    return 'already-secure';
  };

  if (secureOk) {
    if (!legacyOk || legacyValue === secureValue) return dropLegacy();

    const legacyExp = sessionExpiry(legacyValue);
    const secureExp = sessionExpiry(secureValue);

    if (legacyExp === null && secureExp === null) {
      // Two different sessions and neither says when it expires. Refresh
      // tokens rotate, so guessing wrong would discard the only valid one:
      // delete nothing, overwrite nothing. The secure copy stays the one read
      // first and the legacy copy remains as the fallback.
      return 'undetermined';
    }
    // A copy whose expiry can be read beats one that has none (a real session
    // always carries it). With both readable, a strictly newer legacy copy
    // (app downgraded and upgraded again) wins; a tie keeps the secure copy.
    const legacyWins = legacyExp !== null && (secureExp === null || legacyExp > secureExp);
    if (!legacyWins) return dropLegacy();
  }

  if (!legacyOk) return 'nothing-to-move';

  try {
    await secure.set(key, legacyValue!);
    const readBack = await secure.get(key);
    if (readBack !== legacyValue) {
      // Never leave an unverified value where it would be read first.
      try { await secure.remove(key); } catch { /* legacy copy is still intact */ }
      return 'kept-legacy';
    }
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
