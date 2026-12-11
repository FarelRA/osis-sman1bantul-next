import { describe, expect, it } from "vitest";
import { setupAuthTest, signInAsRole } from "@/test/convexAuthHarness";
import { api } from "./_generated/api";

/**
 * Note on mime/size rejection: convex-test lacks the storageGetMetadata
 * syscall, so getStorageMetadata falls back to image/jpeg size 0 in tests
 * (see convex/lib/storage.ts). Mime/size enforcement therefore cannot be
 * triggered through stored blobs here; it is exercised against the real
 * deployment. These tests cover everything reachable in convex-test.
 */
describe("media library", () => {
  it("upload url, register, list, getUrl all require site_admin", async () => {
    const t = setupAuthTest();
    await expect(t.mutation(api.media.generateUploadUrl, {})).rejects.toThrow(/Sign in required/);
    await expect(t.query(api.media.listAssets, {})).rejects.toThrow(/Sign in required/);
    const formAdmin = await signInAsRole(t, "fa@example.com", "form_admin");
    await expect(formAdmin.mutation(api.media.generateUploadUrl, {})).rejects.toThrow(/Requires role/);
    const admin = await signInAsRole(t, "sa@example.com", "site_admin");
    const url = await admin.mutation(api.media.generateUploadUrl, {});
    expect(typeof url).toBe("string");
    expect(url.length).toBeGreaterThan(0);
  });

  it("registerAsset stores metadata with the caller as uploader and slices long names", async () => {
    const t = setupAuthTest();
    const admin = await signInAsRole(t, "sa@example.com", "site_admin");
    const me = await admin.query(api.users.getMe, {});
    const storageId = await t.run(async (ctx) =>
      ctx.storage.store(new Blob(["img"], { type: "image/webp" })),
    );
    const assetId = await admin.mutation(api.media.registerAsset, {
      storageId,
      name: "x".repeat(500) + ".webp",
      alt: "Logo",
    });
    const list = await admin.query(api.media.listAssets, {});
    expect(list).toHaveLength(1);
    expect(list[0]?._id).toBe(assetId);
    expect(list[0]?.name).toHaveLength(200);
    expect(list[0]?.uploadedBy).toBe(me?._id);
    expect(list[0]?.alt).toBe("Logo");
    expect(typeof list[0]?.url).toBe("string");

    const directUrl = await admin.query(api.media.getUrl, { storageId });
    expect(directUrl).toBe(list[0]?.url);
    await expect(t.query(api.media.getUrl, { storageId })).rejects.toThrow(/Sign in required/);
  });

  it("listAssets searches case-insensitively by name", async () => {
    const t = setupAuthTest();
    const admin = await signInAsRole(t, "sa@example.com", "site_admin");
    for (const name of ["Logo OSIS.png", "Foto Kegiatan.jpg", "dokumen spp.pdf"]) {
      const storageId = await t.run(async (ctx) =>
        ctx.storage.store(new Blob(["x"], { type: "image/png" })),
      );
      await admin.mutation(api.media.registerAsset, { storageId, name });
    }
    expect(await admin.query(api.media.listAssets, {})).toHaveLength(3);
    expect((await admin.query(api.media.listAssets, { search: "logo" })).map((a) => a.name)).toEqual([
      "Logo OSIS.png",
    ]);
    expect((await admin.query(api.media.listAssets, { search: "KEGIATAN" })).map((a) => a.name)).toEqual([
      "Foto Kegiatan.jpg",
    ]);
    expect(await admin.query(api.media.listAssets, { search: "tidakada" })).toEqual([]);
  });

  it("deleteAsset removes row and blob; second delete is a no-op null", async () => {
    const t = setupAuthTest();
    const admin = await signInAsRole(t, "sa@example.com", "site_admin");
    const storageId = await t.run(async (ctx) =>
      ctx.storage.store(new Blob(["img"], { type: "image/png" })),
    );
    const assetId = await admin.mutation(api.media.registerAsset, { storageId, name: "sementara.png" });
    await admin.mutation(api.media.deleteAsset, { id: assetId });
    expect(await admin.query(api.media.listAssets, {})).toEqual([]);
    const urlAfter = await admin.query(api.media.getUrl, { storageId });
    expect(urlAfter).toBeNull();
    await expect(admin.mutation(api.media.deleteAsset, { id: assetId })).resolves.toBeNull();
  });

  it("registerAsset rejects form_admin callers before touching storage", async () => {
    const t = setupAuthTest();
    const formAdmin = await signInAsRole(t, "fa@example.com", "form_admin");
    const storageId = await t.run(async (ctx) =>
      ctx.storage.store(new Blob(["img"], { type: "image/png" })),
    );
    await expect(
      formAdmin.mutation(api.media.registerAsset, { storageId, name: "x.png" }),
    ).rejects.toThrow(/Requires role/);
  });
});
