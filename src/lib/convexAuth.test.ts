import { describe, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";

const captured = vi.hoisted(() => ({ config: null as Record<string, unknown> | null }));

vi.mock("@convex-dev/auth/ssr/nextjs", () => ({
  setupConvexAuthNextjs: (config: Record<string, unknown>) => {
    captured.config = config;
    return {
      convexAuthNextjsProxy: "proxy",
      nextjsProxyRedirect: "redirect",
      convexAuthNextjsAccessToken: "accessToken",
      isAuthenticatedNextjs: "isAuthenticated",
      ConvexAuthNextjsServerProvider: "provider",
    };
  },
}));

vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", "https://example.convex.cloud");

const mod = await import("./convexAuth");

describe("convexAuth config", () => {
  it("re-exports all five setup helpers", () => {
    expect(mod.convexAuthNextjsProxy).toBe("proxy");
    expect(mod.nextjsProxyRedirect).toBe("redirect");
    expect(mod.convexAuthNextjsAccessToken).toBe("accessToken");
    expect(mod.isAuthenticatedNextjs).toBe("isAuthenticated");
    expect(mod.ConvexAuthNextjsServerProvider).toBe("provider");
  });

  it("passes convex url from env", () => {
    expect(captured.config?.convexUrl).toBe("https://example.convex.cloud");
  });

  it("wires refreshSession and isAuthenticated refs", () => {
    expect(getFunctionName(captured.config?.refreshSession as never)).toBe("auth:refreshSession");
    expect(getFunctionName(captured.config?.isAuthenticated as never)).toBe("auth:isAuthenticated");
  });
});
