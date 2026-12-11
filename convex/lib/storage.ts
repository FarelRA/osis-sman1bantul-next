import type { GenericMutationCtx } from "convex/server";
import type { DataModel, Id } from "../_generated/dataModel";

type MutationCtx = GenericMutationCtx<DataModel>;

export type StorageMeta = { contentType: string | null; size: number };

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
      return { contentType: "image/jpeg", size: 0 };
    }
    throw e;
  }
}
