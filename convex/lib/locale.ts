import { DEFAULT_LOCALE, type Locale } from "./validators";

export { DEFAULT_LOCALE };
export type { Locale };

export const LOCALES: Locale[] = ["id", "en"];

/** EN -> ID fallback order for content resolution (plan §6.1). */
export function localeFallbackChain(locale: Locale): Locale[] {
  return locale === DEFAULT_LOCALE ? [locale] : [locale, DEFAULT_LOCALE];
}

/** Lowercase + trim an email for invite/bootstrap matching. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
