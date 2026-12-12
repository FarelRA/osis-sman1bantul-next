import { describe, expect, it } from "vitest";
import { findUnusedStorageIds, getStorageMetadata, UNUSED_STORAGE_GRACE_MS } from "./storage";
import type { Id } from "../_generated/dataModel";

type FakeCtx = Parameters<typeof getStorageMetadata>[0];

function ctxWith(getMetadata: () => Promise<unknown>): FakeCtx {
  return { storage: { getMetadata } } as unknown as FakeCtx;
}

const id = "storage-id" as Id<"_storage">;

describe("getStorageMetadata", () => {
  it("returns contentType and size from storage metadata", async () => {
    const ctx = ctxWith(async () => ({ contentType: "image/webp", size: 1234, _id: id }));
    await expect(getStorageMetadata(ctx, id)).resolves.toEqual({
      contentType: "image/webp",
      size: 1234,
    });
  });

  it("returns null when metadata is null (missing file)", async () => {
    const ctx = ctxWith(async () => null);
    await expect(getStorageMetadata(ctx, id)).resolves.toBeNull();
  });

  it("falls back to jpeg/0 when convex-test lacks the storageGetMetadata syscall", async () => {
    const ctx = ctxWith(async () => {
      throw new Error("storageGetMetadata is not implemented in convex-test");
    });
    await expect(getStorageMetadata(ctx, id)).resolves.toEqual({
      contentType: "image/jpeg",
      size: 0,
      isFallback: true,
    });
  });

  it("rethrows unrelated errors", async () => {
    const ctx = ctxWith(async () => {
      throw new Error("boom");
    });
    await expect(getStorageMetadata(ctx, id)).rejects.toThrow("boom");
  });

  it("rethrows non-Error throwables", async () => {
    const ctx = ctxWith(async () => {
      throw "plain string failure";
    });
    await expect(getStorageMetadata(ctx, id)).rejects.toBe("plain string failure");
  });
});

describe("findUnusedStorageIds", () => {
  const now = 1_800_000_000_000;
  const file = (name: string, ageMs: number) =>
    ({ _id: name as Id<"_storage">, _creationTime: now - ageMs });

  it("returns unreferenced files older than the grace period only", () => {
    const files = [
      file("old-unused", UNUSED_STORAGE_GRACE_MS + 1),
      file("fresh-unused", UNUSED_STORAGE_GRACE_MS - 1),
      file("old-used", UNUSED_STORAGE_GRACE_MS + 1000),
      file("edge-unused", UNUSED_STORAGE_GRACE_MS),
    ];
    expect(findUnusedStorageIds(files, new Set(["old-used"]), now)).toEqual([
      "old-unused",
      "edge-unused",
    ]);
  });

  it("returns empty when everything is referenced or fresh", () => {
    const files = [file("a", UNUSED_STORAGE_GRACE_MS + 1), file("b", 0)];
    expect(findUnusedStorageIds(files, new Set(["a", "b"]), now)).toEqual([]);
    expect(findUnusedStorageIds([], new Set(), now)).toEqual([]);
  });
});
