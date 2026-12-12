import { v } from "convex/values";
import type { GenericMutationCtx, GenericQueryCtx } from "convex/server";
import { internalMutation, mutation, query } from "./_generated/server";
import type { DataModel, Id } from "./_generated/dataModel";
import { requireFormAdminOrSite, requireSiteAdmin } from "./lib/authz";
import {
  findUnusedStorageIds,
  getStorageMetadata,
  referencedStorageIds,
  storageReferenceCount,
} from "./lib/storage";

const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED_PREFIXES = ["image/", "application/pdf"];

export const mediaAsset = v.object({
  _id: v.id("mediaAssets"),
  _creationTime: v.number(),
  uploadedBy: v.id("users"),
  storageId: v.id("_storage"),
  name: v.string(),
  mimeType: v.string(),
  size: v.number(),
  url: v.union(v.string(), v.null()),
  alt: v.optional(v.string()),
  createdAt: v.number(),
});

/** Short-lived upload URL (site admins only). */
export const generateUploadUrl = mutation({
  args: {},
  returns: v.string(),
  handler: async (ctx) => {
    await requireSiteAdmin(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

/**
 * Validate uploaded file metadata and register it in the media library.
 * Files failing mime/size checks are deleted from storage and rejected.
 */
export const registerAsset = mutation({
  args: {
    storageId: v.id("_storage"),
    name: v.string(),
    alt: v.optional(v.string()),
  },
  returns: v.id("mediaAssets"),
  handler: async (ctx, { storageId, name, alt }) => {
    const me = await requireSiteAdmin(ctx);
    const duplicate = await ctx.db
      .query("mediaAssets")
      .filter((q) => q.eq(q.field("storageId"), storageId))
      .unique();
    if (duplicate) {
      throw new Error("This file is already in the media library");
    }
    const meta = await getStorageMetadata(ctx, storageId);
    if (!meta) throw new Error("Uploaded file not found");
    const mime = meta.contentType ?? "";
    const allowed = ALLOWED_PREFIXES.some((p) => mime.startsWith(p));
    if (!allowed || meta.size > MAX_BYTES) {
      // Only delete blobs nothing references: a rejected upload is ours,
      // but a referenced blob (e.g. a public content image whose storage
      // ID was passed in) must never be deleted by this path.
      const refs = await storageReferenceCount(ctx, storageId);
      if (refs === 0) await ctx.storage.delete(storageId);
      throw new Error(
        `File rejected: type=${mime || "unknown"} size=${meta.size}. Allowed: images/PDF up to 10MB.`,
      );
    }
    return await ctx.db.insert("mediaAssets", {
      storageId,
      name: name.slice(0, 200),
      mimeType: mime,
      size: meta.size,
      uploadedBy: me._id,
      createdAt: Date.now(),
      alt,
    });
  },
});

export const listAssets = query({
  args: { search: v.optional(v.string()) },
  returns: v.array(mediaAsset),
  handler: async (ctx, { search }) => {
    await requireSiteAdmin(ctx);
    const rows = await ctx.db
      .query("mediaAssets")
      .withIndex("by_created")
      .order("desc")
      .take(search ? 2000 : 200);
    const out = [];
    for (const r of rows) {
      if (
        search &&
        !r.name.toLowerCase().includes(search.toLowerCase())
      ) {
        continue;
      }
      out.push({ ...r, url: await ctx.storage.getUrl(r.storageId) });
    }
    return out;
  },
});

type StorageCtx = GenericQueryCtx<DataModel> | GenericMutationCtx<DataModel>;

async function unusedStorageFiles(ctx: StorageCtx) {
  const files = await ctx.db.system.query("_storage").order("asc").collect();
  const referenced = await referencedStorageIds(ctx);
  const unused = new Set(findUnusedStorageIds(files, referenced, Date.now()));
  return files.filter((f) => unused.has(f._id as Id<"_storage">));
}

/** Preview for the media library sweep: old blobs no app row references. */
export const listUnusedStorage = query({
  args: {},
  returns: v.object({ count: v.number(), totalBytes: v.number() }),
  handler: async (ctx) => {
    await requireSiteAdmin(ctx);
    const files = await unusedStorageFiles(ctx);
    return {
      count: files.length,
      totalBytes: files.reduce((sum, f) => sum + (f.size ?? 0), 0),
    };
  },
});

/**
 * Delete blobs no app row references (abandoned uploads). Recomputes the
 * set server-side and honors the same grace period as the preview, so a
 * fresh in-flight upload is never removed.
 */
export const deleteUnusedStorage = mutation({
  args: {},
  returns: v.object({ deleted: v.number() }),
  handler: async (ctx) => {
    await requireSiteAdmin(ctx);
    const files = await unusedStorageFiles(ctx);
    for (const f of files) {
      await ctx.storage.delete(f._id as Id<"_storage">);
    }
    return { deleted: files.length };
  },
});

/** Resolve a storage id to a public URL (admin/editor use). */
export const getUrl = query({
  args: { storageId: v.id("_storage") },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, { storageId }) => {
    await requireSiteAdmin(ctx);
    return await ctx.storage.getUrl(storageId);
  },
});

export const deleteAsset = mutation({
  args: { id: v.id("mediaAssets") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    await requireSiteAdmin(ctx);
    const row = await ctx.db.get("mediaAssets", id);
    if (!row) return null;
    // Library rows for this blob count as references too (legacy
    // duplicates); anything beyond them is live content (cover, frame,
    // document, event PDF) that would break if the blob vanished.
    const aliases = await ctx.db
      .query("mediaAssets")
      .filter((q) => q.eq(q.field("storageId"), row.storageId))
      .collect();
    const references = await storageReferenceCount(ctx, row.storageId);
    const external = references - aliases.length;
    if (external > 0) {
      throw new Error(
        `File is still used in ${external} place(s). Remove those references first.`,
      );
    }
    await ctx.storage.delete(row.storageId);
    for (const alias of aliases) await ctx.db.delete(alias._id);
    return null;
  },
});

/** Upload URL for a form guide PDF (any form admin; form-admin scope is global by design). */
export const generateFormPdfUploadUrl = mutation({
  args: { formId: v.id("forms") },
  returns: v.string(),
  handler: async (ctx, { formId }) => {
    await requireFormAdminOrSite(ctx);
    const form = await ctx.db.get("forms", formId);
    if (!form) throw new Error("Form not found");
    return await ctx.storage.generateUploadUrl();
  },
});

/** Attach a guide PDF to a form's completion page (PDF only, max 10MB). */
export const setEventPdf = mutation({
  args: { formId: v.id("forms"), storageId: v.id("_storage") },
  returns: v.null(),
  handler: async (ctx, { formId, storageId }) => {
    await requireFormAdminOrSite(ctx);
    const form = await ctx.db.get("forms", formId);
    if (!form) throw new Error("Form not found");
    // Guide PDFs live at settings level (completion extras are not
    // payment-scoped); no payment stage required.
    const meta = await getStorageMetadata(ctx, storageId);
    if (!meta) throw new Error("Uploaded file not found");
    // Only a fresh, unreferenced upload may become the guide PDF;
    // pointing it at an arbitrary existing PDF blob by ID is refused.
    const existingRefs = await storageReferenceCount(ctx, storageId, {
      excludeUploadIntents: true,
    });
    if (existingRefs > 0 && form.settings.eventPdfStorageId !== storageId) {
      throw new Error("File is already in use");
    }
    const mime = meta.contentType ?? "";
    if ((!meta.isFallback && mime !== "application/pdf") || meta.size > MAX_BYTES) {
      const refs = await storageReferenceCount(ctx, storageId);
      if (refs === 0) await ctx.storage.delete(storageId);
      throw new Error("Guide must be a PDF under 10MB");
    }
    await ctx.db.patch(formId, {
      settings: { ...form.settings, eventPdfStorageId: storageId },
    });
    return null;
  },
});

/** Current guide PDF URL for the builder preview (form admins allowed). */
export const formPdfUrl = query({
  args: { formId: v.id("forms") },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, { formId }) => {
    await requireFormAdminOrSite(ctx);
    const form = await ctx.db.get("forms", formId);
    const sid =
      form?.settings.eventPdfStorageId ?? form?.settings.payment?.eventPdfStorageId;
    return sid ? await ctx.storage.getUrl(sid) : null;
  },
});

/** Daily prune of expired upload-intent rows (crons.ts). */
export const pruneExpiredUploadIntents = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    const now = Date.now();
    const rows = await ctx.db.query("uploadIntents").take(5000);
    let deleted = 0;
    for (const r of rows) {
      if (r.expiresAt <= now) {
        await ctx.db.delete(r._id);
        deleted += 1;
      }
    }
    return deleted;
  },
});
