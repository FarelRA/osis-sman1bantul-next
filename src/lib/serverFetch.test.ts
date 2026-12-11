import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
const fetchQueryMock = vi.fn(async (query: unknown, args: unknown) => {
  calls.push("fetchQuery");
  return { query, args };
});
const connectionMock = vi.fn(async () => {
  calls.push("connection");
});

vi.mock("convex/nextjs", () => ({
  fetchQuery: (...a: unknown[]) => fetchQueryMock(...(a as [unknown, unknown])),
}));
vi.mock("next/server", () => ({ connection: () => connectionMock() }));

import { serverQuery } from "./serverFetch";

describe("serverQuery", () => {
  beforeEach(() => {
    calls.length = 0;
    fetchQueryMock.mockClear();
    connectionMock.mockClear();
  });

  it("awaits connection() before fetchQuery and passes args through", async () => {
    const fakeQuery = { kind: "query" } as never;
    const result = await serverQuery(fakeQuery, { locale: "en" } as never);
    expect(calls).toEqual(["connection", "fetchQuery"]);
    expect(fetchQueryMock).toHaveBeenCalledWith(fakeQuery, { locale: "en" });
    expect(result).toEqual({ query: fakeQuery, args: { locale: "en" } });
  });

  it("propagates fetchQuery rejections", async () => {
    fetchQueryMock.mockRejectedValueOnce(new Error("convex down"));
    await expect(serverQuery({} as never, {} as never)).rejects.toThrow("convex down");
  });

  it("does not call fetchQuery when connection() rejects", async () => {
    connectionMock.mockRejectedValueOnce(new Error("no connection"));
    await expect(serverQuery({} as never, {} as never)).rejects.toThrow("no connection");
    expect(fetchQueryMock).not.toHaveBeenCalled();
  });
});
