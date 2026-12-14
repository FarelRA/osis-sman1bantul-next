import { afterEach, describe, expect, it, vi } from "vitest";
import { setupAuthTest, signInAsRole } from "@/test/convexAuthHarness";
import { api, internal } from "./_generated/api";
import { referencedStorageIds, storageReferenceCount } from "./lib/storage";

afterEach(() => {
  vi.useRealTimers();
});

async function blobUrl(t: ReturnType<typeof setupAuthTest>, storageId: string) {
  return await t.run(async (ctx) => ctx.storage.getUrl(storageId as never));
}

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

  it("deleteAsset refuses while content still references the file", async () => {
    const t = setupAuthTest();
    const admin = await signInAsRole(t, "sa@example.com", "site_admin");
    const storageId = await t.run(async (ctx) =>
      ctx.storage.store(new Blob(["img"], { type: "image/png" })),
    );
    const assetId = await admin.mutation(api.media.registerAsset, {
      storageId,
      name: "cover-dipakai.png",
    });
    const postId = await t.run(async (ctx) =>
      ctx.db.insert("posts", {
        category: "berita",
        authorName: "Redaksi",
        coverStorageId: storageId,
        tags: [],
      }),
    );
    await expect(admin.mutation(api.media.deleteAsset, { id: assetId })).rejects.toThrow(
      /still used in 1 place/,
    );
    expect(await admin.query(api.media.listAssets, {})).toHaveLength(1);
    expect(await blobUrl(t, storageId)).not.toBeNull();

    await t.run(async (ctx) => {
      await ctx.db.patch(postId, { coverStorageId: undefined });
    });
    await admin.mutation(api.media.deleteAsset, { id: assetId });
    expect(await admin.query(api.media.listAssets, {})).toEqual([]);
    expect(await blobUrl(t, storageId)).toBeNull();
  });

  it("sweep keeps a form event PDF blob referenced only from form settings", async () => {
    const t = setupAuthTest();
    const admin = await signInAsRole(t, "sa@example.com", "site_admin");
    const now = Date.now();
    vi.useFakeTimers();
    try {
      vi.setSystemTime(now);
      const pdfId = await t.run(async (ctx) =>
        ctx.storage.store(new Blob(["pdf"], { type: "application/pdf" })),
      );
      const me = await admin.query(api.users.getMe, {});
      await t.run(async (ctx) => {
        await ctx.db.insert("forms", {
          slug: "pdf-form",
          title: { id: "PDF Form" },
          status: "active",
          quota: 0,
          steps: [],
          settings: {
            uniqueFieldKeys: [],
            identityFieldKeys: { name: "full_name" },
            stepTimeoutSec: 900,
            payment: {
              feeIDR: 1000,
              onlineEnabled: true,
              offlineEnabled: false,
              accounts: [],
              timeoutSec: 7200,
              aiVerify: false,
              maxAttempts: 2,
            },
            eventPdfStorageId: pdfId,
          } as never,
          createdBy: me!._id as never,
          createdAt: now,
          updatedAt: now,
        });
      });
      vi.setSystemTime(now + 2 * 60 * 60 * 1000);
      expect(await admin.query(api.media.listUnusedStorage, {})).toEqual({ count: 0, totalBytes: 0 });
      expect(await blobUrl(t, pdfId)).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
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

  it("unused storage sweep requires site_admin for preview and delete", async () => {
    const t = setupAuthTest();
    await expect(t.query(api.media.listUnusedStorage, {})).rejects.toThrow(/Sign in required/);
    await expect(t.mutation(api.media.deleteUnusedStorage, {})).rejects.toThrow(/Sign in required/);
    const formAdmin = await signInAsRole(t, "fa@example.com", "form_admin");
    await expect(formAdmin.query(api.media.listUnusedStorage, {})).rejects.toThrow(/Requires role/);
    await expect(formAdmin.mutation(api.media.deleteUnusedStorage, {})).rejects.toThrow(/Requires role/);
    const admin = await signInAsRole(t, "sa@example.com", "site_admin");
    expect(await admin.query(api.media.listUnusedStorage, {})).toEqual({ count: 0, totalBytes: 0 });
    expect(await admin.mutation(api.media.deleteUnusedStorage, {})).toEqual({ deleted: 0 });
  });

  it("sweep deletes only old unreferenced blobs and keeps referenced and fresh ones", async () => {
    const t = setupAuthTest();
    const admin = await signInAsRole(t, "sa@example.com", "site_admin");
    // Anchor at real now: convex-test clamps _creationTime monotonically,
    // so backdating storage rows is not possible, only ageing forward.
    const t0 = Date.now();
    vi.useFakeTimers();
    try {
      vi.setSystemTime(t0);
      const store = async () =>
        await t.run(async (ctx) => ctx.storage.store(new Blob(["img"], { type: "image/png" })));
      const oldUnused = await store();
      const oldRegistered = await store();
      await admin.mutation(api.media.registerAsset, { storageId: oldRegistered, name: "kept.png" });
      const oldCover = await store();
      const oldRegFile = await store();
      await t.run(async (ctx) => {
        await ctx.db.insert("posts", {
          category: "berita",
          authorName: "Redaksi",
          coverStorageId: oldCover,
          tags: [],
        });
        const formId = await ctx.db.insert("forms", {
          slug: "sweep-uji",
          title: { id: "Form Uji" },
          status: "active",
          quota: 0,
          steps: [],
          settings: {
            uniqueFieldKeys: [],
            identityFieldKeys: { name: "full_name" },
            stepTimeoutSec: 900,
          } as never,
          createdBy: (await ctx.db.query("users").first())!._id,
          createdAt: t0,
          updatedAt: t0,
        });
        await ctx.db.insert("registrations", {
          formId,
          code: "REG-SWEEP00001",
          claimTokenHash: "x",
          status: "in_progress",
          currentStepIndex: 0,
          data: { berkas: oldRegFile },
          identity: { name: "Budi" },
          aiAttempts: { document: 0, payment: 0 },
          createdAt: t0,
          updatedAt: t0,
        });
      });
      vi.setSystemTime(t0 + 2 * 60 * 60 * 1000);
      const freshUnused = await store();

      const preview = await admin.query(api.media.listUnusedStorage, {});
      expect(preview.count).toBe(1);
      expect(preview.totalBytes).toBeGreaterThan(0);

      expect(await admin.mutation(api.media.deleteUnusedStorage, {})).toEqual({ deleted: 1 });
      expect(await blobUrl(t, oldUnused)).toBeNull();
      expect(await blobUrl(t, oldRegistered)).not.toBeNull();
      expect(await blobUrl(t, oldCover)).not.toBeNull();
      expect(await blobUrl(t, oldRegFile)).not.toBeNull();
      expect(await blobUrl(t, freshUnused)).not.toBeNull();
      expect(await admin.query(api.media.listUnusedStorage, {})).toEqual({ count: 0, totalBytes: 0 });
    } finally {
      vi.useRealTimers();
    }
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

describe("storage reference scanning", () => {
  it("referencedStorageIds and storageReferenceCount cover every referencing table", async () => {
    const t = setupAuthTest();
    const admin = await signInAsRole(t, "sa@example.com", "site_admin");
    const me = await admin.query(api.users.getMe, {});
    if (!me) throw new Error("no admin");
    const result = await t.run(async (ctx) => {
      const sid = await ctx.storage.store(new Blob(["x"], { type: "image/png" }));
      const other = await ctx.storage.store(new Blob(["y"], { type: "image/png" }));
      await ctx.db.insert("mediaAssets", {
        storageId: sid, name: "a.png", mimeType: "image/png", size: 1, uploadedBy: me._id, createdAt: 1,
      });
      const divId = await ctx.db.insert("divisions", {
        kind: "division", imageStorageId: sid, teamPhotoStorageId: sid, sortOrder: 1,
      });
      await ctx.db.insert("members", {
        divisionId: divId, name: "M", roleKey: "member", photoStorageId: sid, sortOrder: 1,
      });
      await ctx.db.insert("organizations", {
        kind: "club", imageStorageId: sid, logoStorageId: sid, socials: [], published: true, sortOrder: 1,
      });
      await ctx.db.insert("events", {
        date: 1, imageStorageId: sid, status: "upcoming", published: true,
        rsvpEnabled: false,
      });
      await ctx.db.insert("posts", {
        category: "c", authorName: "a", coverStorageId: sid, tags: [],
      });
      await ctx.db.insert("twibbons", { frameStorageId: sid, published: true, sortOrder: 1 });
      const formId = await ctx.db.insert("forms", {
        slug: "ref-form",
        title: { id: "Ref" },
        status: "active",
        quota: 0,
        steps: [],
        settings: {
          uniqueFieldKeys: [],
          identityFieldKeys: { name: "full_name" },
          stepTimeoutSec: 900,
          eventPdfStorageId: sid,
          payment: {
            feeIDR: 1, onlineEnabled: true, offlineEnabled: false, accounts: [],
            timeoutSec: 1, aiVerify: false, maxAttempts: 1,
          },
        } as never,
        createdBy: me._id,
        createdAt: 1,
        updatedAt: 1,
      });
      await ctx.db.insert("registrations", {
        formId,
        code: "REG-REF0000001",
        claimTokenHash: "x",
        status: "in_progress",
        currentStepIndex: 0,
        data: { berkas: sid },
        identity: { name: "T" },
        documentStorageId: sid,
        paymentProofStorageId: sid,
        aiAttempts: { document: 0, payment: 0 },
        createdAt: 1,
        updatedAt: 1,
      });
      const referenced = await referencedStorageIds(ctx);
      const count = await storageReferenceCount(ctx, sid);
      const missingRefs = await storageReferenceCount(ctx, other);
      return { referencedHas: referenced.has(sid), otherInRefs: referenced.has(other), count, missingRefs };
    });
    expect(result.referencedHas).toBe(true);
    expect(result.otherInRefs).toBe(false);
    expect(result.missingRefs).toBe(0);
    // media(1) + division image/team(2) + member(1) + org image/logo(2)
    // + event(1) + post(1) + twibbon(1) + registration doc/proof/data(3)
    // + form eventPdf(1) = 13
    expect(result.count).toBe(13);
  });
});

describe("media reaudit hardening", () => {
  it("registerAsset rejects a storage id already in the library", async () => {
    const t = setupAuthTest();
    const admin = await signInAsRole(t, "sa@example.com", "site_admin");
    const storageId = await t.run(async (ctx) =>
      ctx.storage.store(new Blob(["img"], { type: "image/webp" })),
    );
    await admin.mutation(api.media.registerAsset, { storageId, name: "one.webp" });
    await expect(
      admin.mutation(api.media.registerAsset, { storageId, name: "two.webp" }),
    ).rejects.toThrow(/already in the media library/);
  });

  it("deleteAsset removes duplicate library rows when nothing else references the blob", async () => {
    const t = setupAuthTest();
    const admin = await signInAsRole(t, "sa@example.com", "site_admin");
    const me = await admin.query(api.users.getMe, {});
    const storageId = await t.run(async (ctx) =>
      ctx.storage.store(new Blob(["img"], { type: "image/webp" })),
    );
    const first = await admin.mutation(api.media.registerAsset, { storageId, name: "one.webp" });
    await t.run(async (ctx) => {
      await ctx.db.insert("mediaAssets", {
        storageId,
        name: "dupe.webp",
        mimeType: "image/webp",
        size: 3,
        uploadedBy: me!._id,
        createdAt: Date.now(),
      });
    });
    await admin.mutation(api.media.deleteAsset, { id: first });
    expect(await blobUrl(t, storageId)).toBeNull();
    expect(await admin.query(api.media.listAssets, {})).toHaveLength(0);
  });

  it("form admins can upload and attach the guide PDF for a form", async () => {
    const t = setupAuthTest();
    const admin = await signInAsRole(t, "sa@example.com", "site_admin");
    const me = await admin.query(api.users.getMe, {});
    const formId = await t.run(async (ctx) =>
      ctx.db.insert("forms", {
        slug: "pdf-form",
        title: { id: "PDF" },
        status: "active",
        quota: 0,
        steps: [],
        settings: {
          uniqueFieldKeys: [],
          identityFieldKeys: { name: "full_name" },
          stepTimeoutSec: 900,
          payment: {
            feeIDR: 1000,
            onlineEnabled: true,
            offlineEnabled: false,
            accounts: [],
            timeoutSec: 7200,
            aiVerify: false,
            maxAttempts: 2,
          },
        },
        createdBy: me!._id,
        createdAt: 1,
        updatedAt: 1,
      }),
    );
    const formAdmin = await signInAsRole(t, "fa2@example.com", "form_admin");
    const faMe = await formAdmin.query(api.users.getMe, {});
    await t.run(async (ctx) => {
      await ctx.db.insert("formAdmins", {
        formId,
        userId: faMe!._id,
        createdBy: me!._id,
        createdAt: Date.now(),
      });
    });
    const url = await formAdmin.mutation(api.media.generateFormPdfUploadUrl, { formId });
    expect(typeof url).toBe("string");
    const storageId = await t.run(async (ctx) =>
      ctx.storage.store(new Blob(["%PDF-fake"], { type: "application/pdf" })),
    );
    await formAdmin.mutation(api.media.setEventPdf, { formId, storageId });
    const pdfUrl = await formAdmin.query(api.media.formPdfUrl, { formId });
    expect(typeof pdfUrl).toBe("string");
    expect(pdfUrl!.length).toBeGreaterThan(10);
    const form = await t.run(async (ctx) => ctx.db.get("forms", formId));
    expect(form?.settings.eventPdfStorageId).toBe(storageId);
  });
});

describe("media PDF guards", () => {
  it("setEventPdf attaches without payment settings; formPdfUrl is null when unset", async () => {
    const t = setupAuthTest();
    const admin = await signInAsRole(t, "sa@example.com", "site_admin");
    const me = await admin.query(api.users.getMe, {});
    const formId = await t.run(async (ctx) =>
      ctx.db.insert("forms", {
        slug: "nopay-form",
        title: { id: "NoPay" },
        status: "active",
        quota: 0,
        steps: [],
        settings: {
          uniqueFieldKeys: [],
          identityFieldKeys: { name: "full_name" },
          stepTimeoutSec: 900,
        },
        createdBy: me!._id,
        createdAt: 1,
        updatedAt: 1,
      }),
    );
    expect(await admin.query(api.media.formPdfUrl, { formId })).toBeNull();
    const storageId = await t.run(async (ctx) =>
      ctx.storage.store(new Blob(["%PDF"], { type: "application/pdf" })),
    );
    await admin.mutation(api.media.setEventPdf, { formId, storageId });
    const after = await t.run(async (ctx) => ctx.db.get("forms", formId));
    expect(after?.settings.eventPdfStorageId).toBe(storageId);
  });
});

describe("media delete guard", () => {
  it("refuses to delete a blob still referenced by live content", async () => {
    const t = setupAuthTest();
    const admin = await signInAsRole(t, "sa@example.com", "site_admin");
    const storageId = await t.run(async (ctx) =>
      ctx.storage.store(new Blob(["img"], { type: "image/webp" })),
    );
    const assetId = await admin.mutation(api.media.registerAsset, { storageId, name: "used.webp" });
    await t.run(async (ctx) => {
      await ctx.db.insert("twibbons", {
        frameStorageId: storageId,
        sortOrder: 1,
        published: true,
      });
    });
    await expect(
      admin.mutation(api.media.deleteAsset, { id: assetId }),
    ).rejects.toThrow(/still used/);
    expect(await blobUrl(t, storageId)).not.toBeNull();
  });
});

describe("upload intent pruning", () => {
  it("prunes only expired intent rows", async () => {
    const t = setupAuthTest();
    const admin = await signInAsRole(t, "sa@example.com", "site_admin");
    const me = await admin.query(api.users.getMe, {});
    const blobId = await t.run(async (ctx) =>
      ctx.storage.store(new Blob(["x"], { type: "image/jpeg" })),
    );
    const formId = await t.run(async (ctx) =>
      ctx.db.insert("forms", {
        slug: "prune-form",
        title: { id: "P" },
        status: "active",
        quota: 0,
        steps: [],
        settings: { uniqueFieldKeys: [], identityFieldKeys: { name: "full_name" }, stepTimeoutSec: 900 },
        createdBy: me!._id,
        createdAt: 1,
        updatedAt: 1,
      }),
    );
    await t.run(async (ctx) => {
      await ctx.db.insert("uploadIntents", {
        storageId: blobId, scopeKey: "reg:old", formId, purpose: "registration",
        createdAt: 1, expiresAt: 2,
      });
      await ctx.db.insert("uploadIntents", {
        storageId: blobId, scopeKey: "reg:new", formId, purpose: "registration",
        createdAt: 1, expiresAt: Date.now() + 100000,
      });
    });
    const deleted = await t.mutation(internal.media.pruneExpiredUploadIntents, {});
    expect(deleted).toBe(1);
    const remaining = await t.run(async (ctx) => ctx.db.query("uploadIntents").collect());
    expect(remaining).toHaveLength(1);
  });
});
