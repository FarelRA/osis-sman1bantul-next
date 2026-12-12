import { RateLimiter, MINUTE, HOUR } from "@convex-dev/rate-limiter";
import { components } from "../_generated/api";
import type { Ctx } from "./authz";

export const rateLimiter = new RateLimiter(components.rateLimiter, {
  startRegistration: { kind: "token bucket", rate: 60, period: MINUTE, capacity: 20 },
  checkStatus: { kind: "token bucket", rate: 30, period: MINUTE, capacity: 10 },
  aiVerify: { kind: "token bucket", rate: 10, period: HOUR, capacity: 3 },
  operatorOcr: { kind: "token bucket", rate: 30, period: HOUR, capacity: 10 },
  pageView: { kind: "fixed window", rate: 600, period: MINUTE },
  emailPrefs: { kind: "fixed window", rate: 120, period: MINUTE },
  rsvpSubmit: { kind: "token bucket", rate: 10, period: MINUTE, capacity: 5 },
});

export async function clientKey(ctx: Ctx): Promise<string> {
  try {
    const meta = (
      ctx as unknown as {
        meta?: { getRequestMetadata: () => Promise<{ ip: string | null }> };
      }
    ).meta;
    const { ip } = await meta?.getRequestMetadata() ?? { ip: null };
    return ip ?? "unknown";
  } catch {
    return "unknown";
  }
}

/** Consume a token or throw the library's typed error (throws:true). Mutations/actions only. */
export async function consume(
  ctx: Ctx,
  name: "startRegistration" | "checkStatus" | "aiVerify" | "pageView" | "operatorOcr" | "emailPrefs" | "rsvpSubmit",
  key: string,
) {
  await rateLimiter.limit(ctx as never, name, { key, throws: true });
}

/** Read-only check for queries (queries cannot consume tokens). */
export async function checkLimit(
  ctx: Ctx,
  name: "startRegistration" | "checkStatus" | "aiVerify" | "pageView" | "operatorOcr",
  key: string,
) {
  const res = await rateLimiter.check(ctx as never, name, { key });
  if (!res.ok) {
    throw new Error(
      `Rate limited${res.retryAfter ? `, retry after ${Math.ceil(res.retryAfter / 1000)}s` : ""}`,
    );
  }
}
