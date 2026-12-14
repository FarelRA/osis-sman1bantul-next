// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

const jar = vi.hoisted(() => ({
  set: vi.fn(),
  delete: vi.fn(),
  store: new Map<string, string>(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    set: (name: string, value: string, options?: unknown) => {
      jar.set(name, value, options);
      jar.store.set(name, value);
    },
    delete: (name: string) => {
      jar.delete(name);
      jar.store.delete(name);
    },
    get: (name: string) => {
      const value = jar.store.get(name);
      return value ? { name, value } : undefined;
    },
  }),
}));

import { POST, DELETE } from "./route";

function postReq(body: unknown): never {
  return {
    json: async () => body,
  } as never;
}

describe("claim-cookie route", () => {
  it("sets the httpOnly cookie for valid values and rejects oversized ones", async () => {
    const ok = await POST(postReq({ value: "REG-ABC.token.mac" }));
    expect(ok.status).toBe(200);
    expect(jar.set).toHaveBeenCalled();
    const call = jar.set.mock.calls[0] as [string, string, Record<string, unknown>];
    expect(call[0]).toBe("osis-claim");
    expect(call[1]).toBe("REG-ABC.token.mac");
    expect(call[2]).toBeDefined();
    expect(String(call[2]?.httpOnly)).toBe("true");
    const bad = await POST(postReq({ value: "x".repeat(600) }));
    expect(bad.status).toBe(400);
    const empty = await POST(postReq({}));
    expect(empty.status).toBe(400);
  });

  it("DELETE clears the cookie", async () => {
    const res = await DELETE();
    expect(res.status).toBe(200);
    expect(jar.delete).toHaveBeenCalledWith("osis-claim");
  });
});
