import { headers } from "next/headers";

/**
 * Dual-host deployments (DECISIONS.md Q1): derive the public origin from the
 * request (school proxy may forward its own Host), so canonical/OG URLs are
 * self-referencing per host. Falls back to the direct app domain.
 */
export async function getRequestOrigin(): Promise<URL> {
  const h = await headers();
  const forwardedHost = h.get("x-forwarded-host");
  const host = forwardedHost ?? h.get("host");
  const proto =
    h.get("x-forwarded-proto") ??
    (host?.startsWith("localhost") ? "http" : "https");
  if (host) return new URL(`${proto}://${host}`);
  return new URL("https://osis.farel.is-a.dev");
}

export const FALLBACK_ORIGIN = "https://osis.farel.is-a.dev";
