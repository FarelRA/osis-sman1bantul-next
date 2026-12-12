import { describe, expect, it } from "vitest";
import { setupAuthTest, signInAsRole } from "@/test/convexAuthHarness";
import { api } from "./_generated/api";

const PASSWORD = "correct horse battery staple";
const CANONICAL = "https://osis.farel.is-a.dev";
const SCHOOL = "https://osis.sman1bantul.sch.id";
const LOCAL = "http://localhost:3000";

function bogusResponse() {
  return {
    id: "bogus-credential",
    rawId: "bogus-credential",
    response: { clientDataJSON: "e30", attestationObject: "e30" },
    clientExtensionResults: {},
    type: "public-key" as const,
  };
}

describe("passkey enrolment", () => {
  it("startEnroll requires sign-in and rejects evil origins", async () => {
    const t = setupAuthTest();
    await expect(
      t.mutation(api.passkeyEnroll.startEnrollPasskey, { password: PASSWORD, origin: CANONICAL }),
    ).rejects.toThrow(/Sign in required/);
    const client = await signInAsRole(t, "user@example.com", "pending");
    await expect(
      client.mutation(api.passkeyEnroll.startEnrollPasskey, {
        password: PASSWORD,
        origin: "https://evil.example",
      }),
    ).rejects.toThrow(/not allowed|INVALID_ORIGIN|origin/i);
  });

  it("wrong password step-up is refused with WRONG_PASSWORD", async () => {
    const t = setupAuthTest();
    const client = await signInAsRole(t, "user@example.com", "pending");
    await expect(
      client.mutation(api.passkeyEnroll.startEnrollPasskey, { password: "salah", origin: CANONICAL }),
    ).rejects.toThrow(/Password verification failed/);
    await expect(
      client.mutation(api.passkeyEnroll.removeMyPasskey, { passkeyId: "x", password: "salah" }),
    ).rejects.toThrow(/Password verification failed/);
  });

  it("correct password starts ceremonies with per-origin RP ids", async () => {
    const t = setupAuthTest();
    const client = await signInAsRole(t, "user@example.com", "pending");
    for (const [origin, rpId] of [
      [CANONICAL, "farel.is-a.dev"],
      [SCHOOL, "sman1bantul.sch.id"],
      [LOCAL, "localhost"],
    ] as const) {
      const start = await client.mutation(api.passkeyEnroll.startEnrollPasskey, {
        password: PASSWORD,
        origin,
      });
      expect(start.rpId).toBe(rpId);
      expect(start.rpName).toBe("OSIS SMAN 1 Bantul");
      expect(start.userName).toBe("user@example.com");
      expect(start.challenge.byteLength).toBeGreaterThan(0);
      expect(start.userHandle.byteLength).toBeGreaterThan(0);
      expect(Array.isArray(start.excludeCredentials)).toBe(true);
    }
  });

  it("listMyPasskeys is empty before enrolment and requires sign-in", async () => {
    const t = setupAuthTest();
    await expect(t.query(api.passkeyEnroll.listMyPasskeys, {})).rejects.toThrow(/Sign in required/);
    const client = await signInAsRole(t, "user@example.com", "pending");
    expect(await client.query(api.passkeyEnroll.listMyPasskeys, {})).toEqual([]);
  });

  it("removeMyPasskey with correct password returns false for an unknown passkey", async () => {
    const t = setupAuthTest();
    const client = await signInAsRole(t, "user@example.com", "pending");
    expect(
      await client.mutation(api.passkeyEnroll.removeMyPasskey, {
        passkeyId: "tidak-ada",
        password: PASSWORD,
      }),
    ).toBe(false);
  });

  it("finishEnroll requires sign-in and reports failure for a bogus attestation", async () => {
    const t = setupAuthTest();
    await expect(
      t.mutation(api.passkeyEnroll.finishEnrollPasskey, { response: bogusResponse(), origin: CANONICAL }),
    ).rejects.toThrow(/Sign in required/);
    const client = await signInAsRole(t, "user@example.com", "pending");
    await client.mutation(api.passkeyEnroll.startEnrollPasskey, {
      password: PASSWORD,
      origin: CANONICAL,
    });
    // Bogus attestation challenge does not match the step-up row.
    await expect(
      client.mutation(api.passkeyEnroll.finishEnrollPasskey, {
        response: bogusResponse(),
        origin: CANONICAL,
      }),
    ).rejects.toThrow(/step-up expired/);
  });

  it("finishEnroll rejects evil origins for signed-in users", async () => {
    const t = setupAuthTest();
    const client = await signInAsRole(t, "user@example.com", "pending");
    await expect(
      client.mutation(api.passkeyEnroll.finishEnrollPasskey, {
        response: bogusResponse(),
        origin: "https://evil.example",
      }),
    ).rejects.toThrow(/not allowed|INVALID_ORIGIN|origin/i);
  });
});

describe("passkey step-up binding", () => {
  it("finishEnroll refuses an expired password step-up", async () => {
    const t = setupAuthTest();
    const client = await signInAsRole(t, "stepup@example.com", "pending");
    await client.mutation(api.passkeyEnroll.startEnrollPasskey, {
      password: PASSWORD,
      origin: CANONICAL,
    });
    await t.run(async (ctx) => {
      const rows = await ctx.db.query("passkeyStepUps").collect();
      for (const r of rows) await ctx.db.patch(r._id, { expiresAt: Date.now() - 1000 });
    });
    await expect(
      client.mutation(api.passkeyEnroll.finishEnrollPasskey, {
        response: bogusResponse(),
        origin: CANONICAL,
      }),
    ).rejects.toThrow(/step-up expired/);
  });
});
