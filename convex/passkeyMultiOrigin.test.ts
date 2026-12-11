import { describe, expect, it, test } from "vitest";
import { rpIdForOrigin, toBase64URL } from "./passkeyMultiOrigin";

describe("rpIdForOrigin", () => {
  it("maps every hosted origin to its registrable RP ID", () => {
    expect(rpIdForOrigin("https://osis.farel.is-a.dev")).toBe("farel.is-a.dev");
    expect(rpIdForOrigin("https://osis.sman1bantul.sch.id")).toBe(
      "sman1bantul.sch.id",
    );
    expect(rpIdForOrigin("http://localhost:3000")).toBe("localhost");
  });

  it("rejects origins outside the allowlist", () => {
    expect(() => rpIdForOrigin("https://evil.example.com")).toThrow();
    expect(() => rpIdForOrigin("https://osis.farel.is-a.dev.evil.com")).toThrow();
    expect(() => rpIdForOrigin("http://osis.farel.is-a.dev")).toThrow();
    expect(() => rpIdForOrigin("https://farel.is-a.dev")).toThrow();
  });
});

describe("toBase64URL", () => {
  it("encodes unpadded base64url", () => {
    expect(toBase64URL(new Uint8Array([251, 255, 190]))).toBe("-_--");
    expect(toBase64URL(new Uint8Array([1]))).toBe("AQ");
    expect(toBase64URL(new Uint8Array([]))).toBe("");
  });

  it("handles ArrayBuffer input", () => {
    expect(toBase64URL(new Uint8Array([104, 105]).buffer)).toBe("aGk");
  });
});

import { setupAuthTest, signInAs, type AuthTest } from "@/test/convexAuthHarness";
import { api } from "./_generated/api";

function setupConvexTest() {
  return setupAuthTest();
}

function metaClient(t: AuthTest) {
  // lookupEmail rate-limiting reads the client IP: start challenges must
  // come from a client request, so tests pass request metadata like the
  // browser websocket does.
  return t.withRequestMetadata({ ip: "127.0.0.1", userAgent: "convex-test" });
}

describe("multi-origin passkey sign-in (convex-test)", () => {
  test("unknown email is rejected without a registration ceremony", async () => {
    const t = setupConvexTest();
    const result = await metaClient(t).mutation(api.passkeyMultiOrigin.startPasskeySignIn, {
      email: "ghost@example.com",
      origin: "https://osis.sman1bantul.sch.id",
    });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.userError.error).toBe("EMAIL_NOT_FOUND");
  });

  test("origin outside the allowlist is rejected", async () => {
    const t = setupConvexTest();
    await expect(
      metaClient(t).mutation(api.passkeyMultiOrigin.startPasskeySignIn, {
        email: "a@example.com",
        origin: "https://evil.example.com",
      }),
    ).rejects.toThrow();
  });

  test("verified account starts an authenticate ceremony with the per-origin RP ID", async () => {
    const t = setupConvexTest();
    await signInAs(t, "member@example.com");

    const school = await metaClient(t).mutation(api.passkeyMultiOrigin.startPasskeySignIn, {
      email: "member@example.com",
      origin: "https://osis.sman1bantul.sch.id",
    });
    expect(school.success).toBe(true);
    if (school.success) {
      expect(school.step).toBe("authenticate");
      expect(school.options.rpId).toBe("sman1bantul.sch.id");
      // No passkey enrolled yet: discoverable ceremony, empty allow list.
      expect(school.options.allowCredentials).toEqual([]);
    }

    const canonical = await metaClient(t).mutation(
      api.passkeyMultiOrigin.startPasskeySignIn,
      { email: "member@example.com", origin: "https://osis.farel.is-a.dev" },
    );
    expect(canonical.success).toBe(true);
    if (canonical.success) {
      expect(canonical.options.rpId).toBe("farel.is-a.dev");
    }
  });

  const bogusResponse = {
    id: "bogus-credential",
    rawId: "bogus-credential",
    response: {
      clientDataJSON: "e30",
      authenticatorData: "e30",
      signature: "e30",
    },
    clientExtensionResults: {},
    type: "public-key" as const,
  };

  test("finish with a bogus authenticator response returns an error result, not a session", async () => {
    const t = setupConvexTest();
    await signInAs(t, "finisher@example.com");
    const result = await metaClient(t).mutation(api.auth.finishPasskeySignIn, {
      origin: "https://osis.farel.is-a.dev",
      response: bogusResponse,
    });
    expect(result.status).toBe("error");
    if (result.status === "error") {
      expect(typeof result.userError.error).toBe("string");
      expect(result.userError.error.length).toBeGreaterThan(0);
    }
  });

  test("finish rejects origins outside the allowlist before any ceremony", async () => {
    const t = setupConvexTest();
    await expect(
      metaClient(t).mutation(api.auth.finishPasskeySignIn, {
        origin: "https://evil.example.com",
        response: bogusResponse,
      }),
    ).rejects.toThrow();
  });
});
