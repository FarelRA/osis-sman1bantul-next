import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import schema from "../schema";
import {
  claimCookieValue,
  getRegistrationByCode,
  hashToken,
  newRawToken,
  newRegistrationCode,
  requireClaim,
  verifyClaimCookie,
} from "./claims";
import type { Ctx } from "./authz";

const modules = import.meta.glob("../**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  const hash = await hashToken("good-token");
  const registrationId = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { role: "site_admin", preferredLocale: "id" });
    const formId = await ctx.db.insert("forms", {
      slug: "uji",
      title: { id: "Uji" },
      status: "active",
      quota: 0,
      steps: [],
      settings: {
        uniqueFieldKeys: [],
        identityFieldKeys: { name: "full_name" },
        stepTimeoutSec: 900,
      },
      createdBy: userId,
      createdAt: 0,
      updatedAt: 0,
    });
    return await ctx.db.insert("registrations", {
      formId,
      code: "REG-AAAAAAAAAA",
      claimTokenHash: hash,
      status: "in_progress",
      currentStepIndex: 0,
      data: {},
      identity: { name: "" },
      aiAttempts: { document: 0, payment: 0 },
      createdAt: 0,
      updatedAt: 0,
    });
  });
  return { t, registrationId };
}

describe("token generation", () => {
  it("newRawToken is 32 lowercase hex chars and unique", () => {
    const a = newRawToken();
    const b = newRawToken();
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(b).toMatch(/^[0-9a-f]{32}$/);
    expect(a).not.toBe(b);
  });

  it("newRegistrationCode is REG- plus 10 uppercase hex chars", () => {
    expect(newRegistrationCode()).toMatch(/^REG-[0-9A-F]{10}$/);
  });
});

describe("hashToken", () => {
  it("matches the known SHA-256 of the empty string", async () => {
    expect(await hashToken("")).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
  });

  it("is deterministic and token-sensitive", async () => {
    expect(await hashToken("abc")).toBe(await hashToken("abc"));
    expect(await hashToken("abc")).not.toBe(await hashToken("abd"));
    expect(await hashToken("abc")).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("requireClaim via convex-test", () => {
  it("returns the registration for the correct token", async () => {
    const { t, registrationId } = await setup();
    const reg = await t.run(async (ctx) =>
      requireClaim(ctx as unknown as Ctx, "REG-AAAAAAAAAA", "good-token"),
    );
    expect(reg._id).toBe(registrationId);
  });

  it("rejects wrong token, wrong code, and empty token with the generic error", async () => {
    const { t } = await setup();
    for (const [code, token] of [
      ["REG-AAAAAAAAAA", "bad-token"],
      ["REG-BBBBBBBBBB", "good-token"],
      ["REG-AAAAAAAAAA", ""],
    ] as const) {
      await expect(
        t.run(async (ctx) => requireClaim(ctx as unknown as Ctx, code, token)),
      ).rejects.toThrowError(/Invalid registration link or code/);
    }
  });

  it("getRegistrationByCode returns null for an unknown code", async () => {
    const { t } = await setup();
    const found = await t.run(async (ctx) =>
      getRegistrationByCode(ctx as unknown as Ctx, "REG-ZZZZZZZZZZ"),
    );
    expect(found).toBeNull();
  });
});

describe("claim cookie", () => {
  it("round-trips and rejects tampered values", async () => {
    const { t, registrationId } = await setup();
    const reg = await t.run(async (ctx) => ctx.db.get("registrations", registrationId));
    if (!reg) throw new Error("seed missing");
    const cookie = await claimCookieValue(reg.code, "good-token", reg.claimTokenHash);
    const verified = await t.run(async (ctx) => verifyClaimCookie(ctx, cookie));
    expect(verified).toEqual({ code: reg.code, claimToken: "good-token" });
    const tampered = cookie.replace("good-token", "token-999");
    expect(
      await t.run(async (ctx) => verifyClaimCookie(ctx, tampered)),
    ).toBeNull();
    expect(await t.run(async (ctx) => verifyClaimCookie(ctx, undefined))).toBeNull();
    expect(await t.run(async (ctx) => verifyClaimCookie(ctx, "junk"))).toBeNull();
  });
});
