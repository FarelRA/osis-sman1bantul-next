import { beforeEach, describe, expect, it, vi } from "vitest";

const headerMap = new Map<string, string | null>();

vi.mock("next/headers", () => ({
  headers: async () => ({
    get: (name: string) => headerMap.get(name) ?? null,
  }),
}));

import { getRequestOrigin } from "./siteUrl";

function setHeaders(values: Record<string, string>) {
  headerMap.clear();
  for (const [k, v] of Object.entries(values)) headerMap.set(k, v);
}

describe("getRequestOrigin", () => {
  beforeEach(() => headerMap.clear());

  it("uses host header with https by default", async () => {
    setHeaders({ host: "osis.farel.is-a.dev" });
    expect((await getRequestOrigin()).toString()).toBe("https://osis.farel.is-a.dev/");
  });

  it("forwarded host wins over host", async () => {
    setHeaders({ host: "internal:3000", "x-forwarded-host": "osis.sman1bantul.sch.id" });
    expect((await getRequestOrigin()).host).toBe("osis.sman1bantul.sch.id");
  });

  it("forwarded proto wins over the localhost heuristic", async () => {
    setHeaders({ host: "localhost:3000", "x-forwarded-proto": "https" });
    expect((await getRequestOrigin()).protocol).toBe("https:");
  });

  it("localhost host defaults to http", async () => {
    setHeaders({ host: "localhost:3000" });
    expect((await getRequestOrigin()).toString()).toBe("http://localhost:3000/");
  });

  it("falls back to the canonical origin when no host headers exist", async () => {
    setHeaders({});
    expect((await getRequestOrigin()).toString()).toBe("https://osis.farel.is-a.dev/");
  });

  it("ignores proto when no host exists and still uses the fallback", async () => {
    setHeaders({ "x-forwarded-proto": "http" });
    expect((await getRequestOrigin()).toString()).toBe("https://osis.farel.is-a.dev/");
  });

  it("treats an empty forwarded host as absent and uses the host header", async () => {
    setHeaders({ host: "osis.farel.is-a.dev", "x-forwarded-host": "" });
    expect((await getRequestOrigin()).host).toBe("osis.farel.is-a.dev");
  });

  it("treats an empty forwarded proto as absent", async () => {
    setHeaders({ host: "osis.sman1bantul.sch.id", "x-forwarded-proto": "" });
    expect((await getRequestOrigin()).protocol).toBe("https:");
  });
});
