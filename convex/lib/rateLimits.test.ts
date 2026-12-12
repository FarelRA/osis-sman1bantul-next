import { convexTest } from "convex-test";
import { register } from "@convex-dev/rate-limiter/test";
import { describe, expect, it } from "vitest";
import schema from "../schema";
import { checkLimit, clientKey, consume } from "./rateLimits";
import type { Ctx } from "./authz";

const modules = import.meta.glob("../**/*.ts");

function fakeCtx(meta: unknown): Ctx {
  return { meta } as unknown as Ctx;
}

describe("clientKey", () => {
  it("returns the request ip", async () => {
    const ctx = fakeCtx({ getRequestMetadata: async () => ({ ip: "203.0.113.7" }) });
    expect(await clientKey(ctx)).toBe("203.0.113.7");
  });

  it("falls back to unknown when ip is null", async () => {
    const ctx = fakeCtx({ getRequestMetadata: async () => ({ ip: null }) });
    expect(await clientKey(ctx)).toBe("unknown");
  });

  it("falls back to unknown when metadata is unavailable", async () => {
    expect(await clientKey(fakeCtx(undefined))).toBe("unknown");
    expect(await clientKey(fakeCtx({}))).toBe("unknown");
  });

  it("falls back to unknown when metadata lookup throws", async () => {
    const ctx = fakeCtx({
      getRequestMetadata: async () => {
        throw new Error("no metadata");
      },
    });
    expect(await clientKey(ctx)).toBe("unknown");
  });
});

describe("consume and checkLimit with the rate limiter component", () => {
  function setup() {
    const t = convexTest(schema, modules);
    register(t);
    return t;
  }

  it("checkLimit passes under the limit and consume throws past capacity", async () => {
    const t = setup();
    // startRegistration: token bucket, capacity 20 (classroom NAT headroom).
    await t.run(async (ctx) => {
      const c = ctx as unknown as Ctx;
      await checkLimit(c, "startRegistration", "key-a");
      for (let i = 0; i < 20; i++) await consume(c, "startRegistration", "key-a");
    });
    await expect(
      t.run(async (ctx) => {
        await consume(ctx as unknown as Ctx, "startRegistration", "key-a");
      }),
    ).rejects.toThrow();
    // A different key still has tokens.
    await t.run(async (ctx) => {
      await checkLimit(ctx as unknown as Ctx, "startRegistration", "key-b");
    });
  });

  it("checkLimit throws a plain retry-after error when exhausted", async () => {
    const t = setup();
    await t.run(async (ctx) => {
      const c = ctx as unknown as Ctx;
      for (let i = 0; i < 20; i++) await consume(c, "startRegistration", "key-x");
    });
    await expect(
      t.run(async (ctx) => {
        await checkLimit(ctx as unknown as Ctx, "startRegistration", "key-x");
      }),
    ).rejects.toThrow(/Rate limited/);
  });

  it("buckets are independent per name", async () => {
    const t = setup();
    await t.run(async (ctx) => {
      const c = ctx as unknown as Ctx;
      for (let i = 0; i < 5; i++) await consume(c, "startRegistration", "shared-key");
      await checkLimit(c, "checkStatus", "shared-key");
      await checkLimit(c, "aiVerify", "shared-key");
    });
  });
});
