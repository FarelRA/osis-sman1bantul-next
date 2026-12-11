import { describe, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";

const captured = vi.hoisted(() => ({ config: null as Record<string, unknown> | null }));

vi.mock("@convex-dev/auth/ssr", () => ({
  setupConvexAuthServer: (config: Record<string, unknown>) => {
    captured.config = config;
    return { __sentinel: true };
  },
}));

vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", "https://example.convex.cloud");

const mod = await import("./serverAuth");

describe("serverAuth config", () => {
  it("exports the setup result", () => {
    expect(mod.auth).toEqual({ __sentinel: true });
  });

  it("wires convex url from env", () => {
    expect(captured.config?.convexUrl).toBe("https://example.convex.cloud");
  });

  it("marks cookies secure exactly in production", () => {
    expect(captured.config?.cookieOptions).toEqual({
      secure: process.env.NODE_ENV === "production",
    });
  });

  it("allows exactly the three dual-host origins", () => {
    expect(captured.config?.allowedOrigins).toEqual([
      "http://localhost:3000",
      "https://osis.farel.is-a.dev",
      "https://osis.sman1bantul.sch.id",
    ]);
  });

  it("exposes only the four happy-path sign-in functions through the proxy", () => {
    const signIn = captured.config?.signIn as unknown[];
    expect(signIn.map((ref) => getFunctionName(ref as never))).toEqual([
      "auth:signInWithEmailPassword",
      "auth:completeSignUpWithEmailPassword",
      "auth:completePasswordRecovery",
      "auth:finishPasskeySignIn",
    ]);
  });

  it("wires refreshSession and signOut to the auth functions", () => {
    expect(getFunctionName(captured.config?.refreshSession as never)).toBe("auth:refreshSession");
    expect(getFunctionName(captured.config?.signOut as never)).toBe("auth:signOut");
  });
});
