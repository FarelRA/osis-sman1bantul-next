import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireSiteAdmin } from "./lib/authz";
import { getStorageMetadata } from "./lib/storage";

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
    const meta = await getStorageMetadata(ctx, storageId);
    if (!meta) throw new Error("Uploaded file not found");
    const mime = meta.contentType ?? "";
    const allowed = ALLOWED_PREFIXES.some((p) => mime.startsWith(p));
    if (!allowed || meta.size > MAX_BYTES) {
      await ctx.storage.delete(storageId);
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
      .take(200);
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
    await ctx.storage.delete(row.storageId);
    await ctx.db.delete(id);
    return null;
  },
});
