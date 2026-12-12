/**
 * Browser storage for the in-flight email-change challenge secret.
 * Kept in a leaf module (no navigation/router imports) so security
 * settings and the verification landing can share it without pulling
 * each other's component trees. The stored value is tagged JSON
 * ({secret, email, issued-at}) so a stale secret from an abandoned
 * flow can be told apart from a fresh one and never hijacks a later
 * sign-up verification in the same browser.
 */
export const CHANGE_EMAIL_SECRET_KEY = "osis:change-email-secret";

export type StoredChangeEmailSecret = {
  secret: string;
  email: string;
  ts: number;
};

const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function storeChangeEmailSecret(secret: string, email: string): void {
  try {
    const value: StoredChangeEmailSecret = {
      secret,
      email: email.trim().toLowerCase(),
      ts: Date.now(),
    };
    localStorage.setItem(CHANGE_EMAIL_SECRET_KEY, JSON.stringify(value));
  } catch {
    // Storage unavailable: completion will report the wrong browser.
  }
}

export function clearChangeEmailSecret(): void {
  try {
    localStorage.removeItem(CHANGE_EMAIL_SECRET_KEY);
  } catch {
    // Storage unavailable; the secret is single-use server-side anyway.
  }
}

export function readChangeEmailSecret(): StoredChangeEmailSecret | null {
  try {
    const raw = localStorage.getItem(CHANGE_EMAIL_SECRET_KEY);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as StoredChangeEmailSecret;
      if (parsed && typeof parsed.secret === "string" && parsed.secret) {
        if (Date.now() - (parsed.ts ?? 0) > MAX_AGE_MS) {
          clearChangeEmailSecret();
          return null;
        }
        return parsed;
      }
    } catch {
      // Legacy plain-string secret from before tagging: no timestamp,
      // so it cannot be trusted as fresh. Treat as absent.
    }
    clearChangeEmailSecret();
    return null;
  } catch {
    return null;
  }
}
