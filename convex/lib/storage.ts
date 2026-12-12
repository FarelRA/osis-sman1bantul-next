import type { GenericMutationCtx, GenericQueryCtx } from "convex/server";
import type { DataModel, Id } from "../_generated/dataModel";

type MutationCtx = GenericMutationCtx<DataModel>;

export type StorageMeta = {
  contentType: string | null;
  size: number;
  /** True only for the convex-test fallback below (no real metadata). */
  isFallback?: boolean;
};

/**
 * Storage metadata with a convex-test fallback: convex-test 0.0.76 does not
 * implement the storageGetMetadata syscall, so in tests we accept the file
 * (mime/size enforcement is exercised against the real deployment in M8
 * hardening + Playwright). Production Convex always hits the first branch.
 */
export async function getStorageMetadata(
  ctx: MutationCtx,
  storageId: Id<"_storage">,
): Promise<StorageMeta | null> {
  try {
    const meta = await ctx.storage.getMetadata(storageId);
    if (!meta) return null;
    return { contentType: meta.contentType, size: meta.size };
  } catch (e) {
    if (e instanceof Error && e.message.includes("storageGetMetadata")) {
      return { contentType: "image/jpeg", size: 0, isFallback: true };
    }
    throw e;
  }
}

// Wizard and OCR uploads register a 48h upload intent immediately after
// the storage POST, and live intents count as references, so a blob held
// by a long form flow is never swept. A blob with no intent and no
// reference older than this grace is an abandoned upload (closed tab,
// failed save); the sweep uses it so fresh uploads are never deleted.
export const UNUSED_STORAGE_GRACE_MS = 60 * 60 * 1000;

export type StorageFileMeta = { _id: Id<"_storage">; _creationTime: number };

/**
 * Files eligible for deletion: not referenced by any app row and at least
 * UNUSED_STORAGE_GRACE_MS old at `now`.
 */
export function findUnusedStorageIds(
  files: readonly StorageFileMeta[],
  referenced: ReadonlySet<string>,
  now: number,
): Array<Id<"_storage">> {
  return files
    .filter(
      (f) =>
        !referenced.has(f._id) &&
        f._creationTime <= now - UNUSED_STORAGE_GRACE_MS,
    )
    .map((f) => f._id);
}

/** Every storage id referenced from app tables (media library and content). */
export async function referencedStorageIds(
  ctx: GenericQueryCtx<DataModel> | GenericMutationCtx<DataModel>,
): Promise<Set<string>> {
  const referenced = new Set<string>();
  const add = (id: string | undefined) => {
    if (id) referenced.add(id);
  };
  for (const r of await ctx.db.query("mediaAssets").collect()) add(r.storageId);
  for (const r of await ctx.db.query("divisions").collect()) {
    add(r.imageStorageId);
    add(r.teamPhotoStorageId);
  }
  for (const r of await ctx.db.query("members").collect()) add(r.photoStorageId);
  for (const r of await ctx.db.query("organizations").collect()) {
    add(r.imageStorageId);
    add(r.logoStorageId);
  }
  for (const r of await ctx.db.query("events").collect()) add(r.imageStorageId);
  for (const r of await ctx.db.query("posts").collect()) add(r.coverStorageId);
  for (const r of await ctx.db.query("twibbons").collect()) add(r.frameStorageId);
  for (const r of await ctx.db.query("registrations").collect()) {
    add(r.documentStorageId);
    add(r.paymentProofStorageId);
    // File fields store the storage id directly as the field value.
    for (const value of Object.values(r.data)) {
      if (typeof value === "string") referenced.add(value);
    }
  }
  for (const r of await ctx.db.query("forms").collect()) {
    add(r.settings.eventPdfStorageId);
    add(r.settings.payment?.eventPdfStorageId);
  }
  const now = Date.now();
  for (const r of await ctx.db.query("uploadIntents").collect()) {
    if (r.expiresAt > now) add(r.storageId);
  }
  return referenced;
}

/** How many app rows reference one storage id (delete-guard messaging). */
export async function storageReferenceCount(
  ctx: GenericQueryCtx<DataModel> | GenericMutationCtx<DataModel>,
  storageId: string,
  opts: { excludeUploadIntents?: boolean } = {},
): Promise<number> {
  let count = 0;
  const hit = (id: string | undefined) => {
    if (id === storageId) count += 1;
  };
  for (const r of await ctx.db.query("mediaAssets").collect()) hit(r.storageId);
  for (const r of await ctx.db.query("divisions").collect()) {
    hit(r.imageStorageId);
    hit(r.teamPhotoStorageId);
  }
  for (const r of await ctx.db.query("members").collect()) hit(r.photoStorageId);
  for (const r of await ctx.db.query("organizations").collect()) {
    hit(r.imageStorageId);
    hit(r.logoStorageId);
  }
  for (const r of await ctx.db.query("events").collect()) hit(r.imageStorageId);
  for (const r of await ctx.db.query("posts").collect()) hit(r.coverStorageId);
  for (const r of await ctx.db.query("twibbons").collect()) hit(r.frameStorageId);
  for (const r of await ctx.db.query("registrations").collect()) {
    hit(r.documentStorageId);
    hit(r.paymentProofStorageId);
    for (const value of Object.values(r.data)) {
      if (value === storageId) count += 1;
    }
  }
  for (const r of await ctx.db.query("forms").collect()) {
    hit(r.settings.eventPdfStorageId);
    hit(r.settings.payment?.eventPdfStorageId);
  }
  if (!opts.excludeUploadIntents) {
    const now = Date.now();
    for (const r of await ctx.db.query("uploadIntents").collect()) {
      if (r.expiresAt > now) hit(r.storageId);
    }
  }
  return count;
}
