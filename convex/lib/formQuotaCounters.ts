import type { GenericMutationCtx, GenericQueryCtx } from "convex/server";
import type { DataModel, Id } from "../_generated/dataModel";
import { countsTowardQuota } from "./registrationMachine";

type Ctx = GenericMutationCtx<DataModel> | GenericQueryCtx<DataModel>;
type MutationCtx = GenericMutationCtx<DataModel>;

/**
 * Denormalized per-form quota counters (owner decision 2026-12-15:
 * harden immediately). `counted` mirrors countsTowardQuota over the
 * form's registrations and is maintained on every transition that can
 * change it (start, first step submit, status changes, verify,
 * manual add, delete, expiry). The counter is a cache: quota checks
 * read it, and reconcileFormQuota rebuilds it from registrations when
 * drift is suspected (admin action).
 */
export async function getCountedQuota(
  ctx: Ctx,
  formId: Id<"forms">,
): Promise<number> {
  const row = await ctx.db
    .query("quotaCounters")
    .withIndex("by_form", (q) => q.eq("formId", formId))
    .unique();
  return row?.counted ?? 0;
}

export async function adjustCountedQuota(
  ctx: MutationCtx,
  formId: Id<"forms">,
  delta: number,
): Promise<void> {
  if (delta === 0) return;
  const row = await ctx.db
    .query("quotaCounters")
    .withIndex("by_form", (q) => q.eq("formId", formId))
    .unique();
  const next = Math.max(0, (row?.counted ?? 0) + delta);
  if (row) {
    await ctx.db.patch(row._id, { counted: next, updatedAt: Date.now() });
  } else {
    await ctx.db.insert("quotaCounters", {
      formId,
      counted: next,
      updatedAt: Date.now(),
    });
  }
}

/** Recompute the counter from registrations (bounded scan). Returns the true count. */
export async function reconcileFormQuota(
  ctx: MutationCtx,
  formId: Id<"forms">,
): Promise<number> {
  let total = 0;
  for (const status of [
    "in_progress",
    "awaiting_document",
    "awaiting_payment_online",
    "awaiting_payment_offline",
    "pending_review",
    "verified",
    "rejected",
    "expired",
    "failed",
  ] as const) {
    const rows = await ctx.db
      .query("registrations")
      .withIndex("by_form_status", (q) => q.eq("formId", formId).eq("status", status))
      .take(5000);
    total += rows.filter((r) => countsTowardQuota(r)).length;
  }
  const row = await ctx.db
    .query("quotaCounters")
    .withIndex("by_form", (q) => q.eq("formId", formId))
    .unique();
  if (row) {
    await ctx.db.patch(row._id, { counted: total, updatedAt: Date.now() });
  } else {
    await ctx.db.insert("quotaCounters", {
      formId,
      counted: total,
      updatedAt: Date.now(),
    });
  }
  return total;
}

/** Sync helper: call before/after a mutation that may flip counting. */
export function quotaDelta(
  before: Parameters<typeof countsTowardQuota>[0],
  after: Parameters<typeof countsTowardQuota>[0],
): number {
  return (countsTowardQuota(after) ? 1 : 0) - (countsTowardQuota(before) ? 1 : 0);
}
