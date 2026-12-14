import type { GenericMutationCtx, GenericQueryCtx } from "convex/server";
import type { DataModel, Doc, Id } from "../_generated/dataModel";
import { countsTowardQuota } from "./registrationMachine";

type MutationCtx = GenericMutationCtx<DataModel>;

/**
 * Capacity-aware class/gate assignment (plan §8.4), called inside the
 * transaction that verifies a registration. Counts only quota-counting
 * verified registrations. Random among non-full options; when every
 * option is full the assignment is left empty rather than overflowing a
 * stated maximum. Special-needs override wins. Returns the assignment
 * (also patched onto the doc).
 */
export async function applyAssignment(
  ctx: MutationCtx,
  registration: Doc<"registrations">,
  form: Doc<"forms">,
): Promise<{ assignedClass?: string; assignedGate?: string }> {
  const settings = form.settings.assignment;
  if (!settings || (settings.classes.length === 0 && settings.gates.length === 0)) {
    return {};
  }

  const special = settings.specialNeeds;
  if (special) {
    const value = registration.data[special.fieldKey];
    if (typeof value === "string" && value === special.value) {
      const patch = {
        assignedClass: special.className,
        assignedGate: special.gateName,
      };
      await ctx.db.patch(registration._id, patch);
      return patch;
    }
  }

  const verified = await ctx.db
    .query("registrations")
    .withIndex("by_form_status", (q) =>
      q.eq("formId", form._id).eq("status", "verified"),
    )
    .take(5000);
  const classCounts = new Map<string, number>();
  const gateCounts = new Map<string, number>();
  for (const r of verified) {
    if (r._id === registration._id) continue;
    if (r.assignedClass) classCounts.set(r.assignedClass, (classCounts.get(r.assignedClass) ?? 0) + 1);
    if (r.assignedGate) gateCounts.set(r.assignedGate, (gateCounts.get(r.assignedGate) ?? 0) + 1);
  }

  const pick = (options: Array<{ name: string; max: number }>, counts: Map<string, number>) => {
    if (options.length === 0) return undefined;
    const available = options.filter((o) => (counts.get(o.name) ?? 0) < o.max);
    if (available.length === 0) return undefined;
    return available[Math.floor(Math.random() * available.length)]?.name;
  };

  const assignedClass = pick(settings.classes, classCounts);
  const assignedGate = pick(settings.gates, gateCounts);
  const patch: { assignedClass?: string; assignedGate?: string } = {
    ...(assignedClass ? { assignedClass } : {}),
    ...(assignedGate ? { assignedGate } : {}),
  };
  if (assignedClass || assignedGate) {
    await ctx.db.patch(registration._id, patch);
  }
  return patch;
}

/**
 * Count quota-consuming registrations, capped at `limit` (callers only
 * compare against quota). Counting per status avoids the alphabetical
 * status-major truncation of a single 5000-row scan, which undercounted
 * verified-heavy forms past 5000 registrations.
 */
export async function countForQuota(
  ctx: MutationCtx | GenericQueryCtx<DataModel>,
  formId: Id<"forms">,
  limit = 5000,
): Promise<number> {
  // Fast path: denormalized counter when a row exists. Callers that
  // only compare against quota get the capped value either way.
  const counterRow = await ctx.db
    .query("quotaCounters")
    .withIndex("by_form", (q) => q.eq("formId", formId))
    .unique();
  if (counterRow) {
    return limit >= 5000
      ? counterRow.counted
      : Math.min(counterRow.counted, Math.max(1, limit));
  }
  const cap = Math.max(1, Math.min(limit, 5000));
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
      .take(cap);
    total += rows.filter((r) => countsTowardQuota(r)).length;
    if (total >= cap) return total;
  }
  return total;
}
