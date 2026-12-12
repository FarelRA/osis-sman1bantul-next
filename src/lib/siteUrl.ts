import { headers } from "next/headers";

/**
 * Dual-host deployments (docs/DECISIONS.md Q1): derive the public origin
 * from the request (school proxy may forward its own Host), so
 * canonical/OG URLs are self-referencing per host.
 *
 * Forwarded headers are honored only for the first comma-separated
 * value (multi-proxy chains append) and only when the host matches the
 * production allowlist (or localhost for development). Anything else
 * (spoofed, malformed, comma-joined) falls back to the canonical host,
 * so canonicals can never be poisoned by request headers.
 */
const ALLOWED_HOSTS = new Set([
  "osis.farel.is-a.dev",
  "osis.sman1bantul.sch.id",
]);

function firstValue(raw: string | null): string | null {
  if (!raw) return null;
  const first = raw.split(",")[0]?.trim().toLowerCase();
  return first ? first : null;
}

function isAllowedHost(host: string): boolean {
  if (ALLOWED_HOSTS.has(host)) return true;
  return host === "localhost" || host.startsWith("localhost:");
}

export async function getRequestOrigin(): Promise<URL> {
  const h = await headers();
  const forwardedHost = firstValue(h.get("x-forwarded-host"));
  const host = forwardedHost ?? firstValue(h.get("host"));
  const forwardedProto = firstValue(h.get("x-forwarded-proto"));
  if (host && isAllowedHost(host)) {
    const proto =
      forwardedProto === "http" || forwardedProto === "https"
        ? forwardedProto
        : host.startsWith("localhost")
          ? "http"
          : "https";
    try {
      return new URL(`${proto}://${host}`);
    } catch {
      // Fall through to the canonical origin.
    }
  }
  return new URL("https://osis.farel.is-a.dev");
}
