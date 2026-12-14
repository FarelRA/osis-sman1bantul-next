import { v } from "convex/values";
import type { GenericMutationCtx } from "convex/server";
import type { DataModel } from "../_generated/dataModel";

type MutationCtx = GenericMutationCtx<DataModel>;
import { internalMutation, internalQuery } from "../_generated/server";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { appendRegistrationEvent } from "../lib/audit";
import { applyAssignment } from "../lib/assignment";
import { countsTowardQuota, expiresAtForStage, isTerminalStatus, stageAt, statusForStage, totalStages } from "../lib/registrationMachine";
import { adjustCountedQuota } from "../lib/formQuotaCounters";
import { registrationStatusValidator } from "../lib/validators";

/** Internal read used by AI actions (never client-callable). */
export const getForAi = internalQuery({
  args: { registrationId: v.id("registrations") },
  returns: v.union(
    v.object({
      status: registrationStatusValidator,
      data: v.record(
        v.string(),
        v.union(v.string(), v.number(), v.boolean(), v.array(v.string())),
      ),
      documentStorageId: v.union(v.id("_storage"), v.null()),
      paymentProofStorageId: v.union(v.id("_storage"), v.null()),
      identityName: v.string(),
      formSlug: v.string(),
      feeIDR: v.union(v.number(), v.null()),
      bankAccounts: v.array(
        v.object({
          bankName: v.string(),
          accountNumber: v.string(),
          accountHolder: v.string(),
        }),
      ),
    }),
    v.null(),
  ),
  handler: async (ctx, { registrationId }) => {
    const reg = await ctx.db.get("registrations", registrationId);
    if (!reg) return null;
    const form = await ctx.db.get("forms", reg.formId);
    if (!form) return null;
    return {
      status: reg.status,
      data: reg.data,
      documentStorageId: reg.documentStorageId ?? null,
      paymentProofStorageId: reg.paymentProofStorageId ?? null,
      identityName: reg.identity.name,
      formSlug: form.slug,
      feeIDR: form.settings.payment?.feeIDR ?? null,
      bankAccounts: form.settings.payment?.accounts ?? [],
    };
  },
});

const aiResultValidator = v.object({
  valid: v.boolean(),
  confidence: v.number(),
  checks: v.record(v.string(), v.boolean()),
  detected: v.record(v.string(), v.union(v.string(), v.null())),
  issues: v.array(v.string()),
  model: v.string(),
});

/**
 * Apply an AI verification verdict. Provider errors never fail the student:
 * they record status "error" and leave the registration for human review.
 */
export const applyAiResult = internalMutation({
  args: {
    registrationId: v.id("registrations"),
    kind: v.union(v.literal("student_id"), v.literal("payment")),
    expectedStorageId: v.optional(v.id("_storage")),
    outcome: v.union(
      v.object({ status: v.literal("scored"), result: aiResultValidator }),
      v.object({ status: v.literal("error"), message: v.string() }),
    ),
  },
  returns: v.null(),
  handler: async (ctx, { registrationId, kind, expectedStorageId, outcome }) => {
    const reg = await ctx.db.get("registrations", registrationId);
    if (!reg || isTerminalStatus(reg.status)) return null;
    const form = await ctx.db.get("forms", reg.formId);
    if (!form) return null;

    // Bind the verdict to the stage and exact blob it inspected: a
    // duplicate/replaced upload can produce a second verdict for the
    // old file, which must never advance a later stage (e.g. a repeated
    // student-ID pass must not skip payment).
    const stageNow = stageAt(form, reg.currentStepIndex);
    const kindMatchesStage =
      kind === "student_id"
        ? stageNow?.kind === "document"
        : stageNow?.kind === "payment";
    const currentBlob =
      kind === "student_id" ? reg.documentStorageId : reg.paymentProofStorageId;
    const storageMatches =
      expectedStorageId === undefined || expectedStorageId === currentBlob;
    // Error outcomes (gateway/config failures) are recorded for
    // observability, but a verdict for a replaced blob is stale for
    // every outcome kind; stage binding applies to scored verdicts.
    const blobStale =
      expectedStorageId !== undefined && !storageMatches;
    if (
      blobStale ||
      (outcome.status === "scored" && !kindMatchesStage)
    ) {
      await ctx.db.insert("aiVerifications", {
        registrationId: reg._id,
        kind,
        status: "error",
        confidence: outcome.status === "scored" ? outcome.result.confidence : 0,
        checks: outcome.status === "scored" ? outcome.result.checks : {},
        detected: outcome.status === "scored" ? outcome.result.detected : {},
        issues: ["stale verdict ignored"],
        model: outcome.status === "scored" ? outcome.result.model : "error",
        storageId: expectedStorageId ?? currentBlob,
        createdAt: Date.now(),
      });
      return null;
    }

    if (outcome.status === "error") {
      await ctx.db.insert("aiVerifications", {
        registrationId: reg._id,
        kind,
        status: "error",
        confidence: 0,
        checks: {},
        detected: {},
        issues: [outcome.message],
        model: "error",
        storageId: expectedStorageId ?? currentBlob,
        createdAt: Date.now(),
      });
      await appendRegistrationEvent(ctx, reg, {
        type: "note",
        actorKind: "ai",
        detail: `AI verification error (${kind}): ${outcome.message}`,
      });
      // Parked for human review: stop the stage timer so the
      // registration cannot expire while waiting for a human. Only
      // when this error still belongs to the current stage: a
      // superseded action's late error must not clear the new stage.
      const stageMatchesKind =
        (kind === "student_id" && stageNow?.kind === "document") ||
        (kind === "payment" && stageNow?.kind === "payment");
      if (stageMatchesKind && reg.expiryJobId) {
        await ctx.scheduler
          .cancel(reg.expiryJobId as unknown as Id<"_scheduled_functions">)
          .catch(() => undefined);
      }
      if (stageMatchesKind) {
        await ctx.db.patch(reg._id, {
          expiresAt: undefined,
          expiryJobId: undefined,
          updatedAt: Date.now(),
        });
      }
      return null;
    }

    const result = outcome.result;
    // A bare model "valid" is not enough: require minimum confidence and
    // the mandatory per-kind checks before advancing or verifying.
    const mandatoryOk =
      kind === "student_id"
        ? result.checks.name_match === true &&
          result.checks.is_physical_card === true
        : result.checks.amount_match === true &&
          result.checks.account_match === true &&
          result.checks.is_completed_transaction === true;
    const pass = result.valid && result.confidence >= 90 && mandatoryOk;
    const issues = pass
      ? result.issues
      : result.valid
        ? [...result.issues, "confidence or required checks below threshold"]
        : result.issues;
    await ctx.db.insert("aiVerifications", {
      registrationId: reg._id,
      kind,
      status: pass ? "passed" : "failed",
      confidence: result.confidence,
      checks: result.checks,
      detected: result.detected,
      issues,
      model: result.model,
      storageId: expectedStorageId ?? currentBlob,
      createdAt: Date.now(),
    });

    const stage = stageAt(form, reg.currentStepIndex);
    if (pass) {
      await appendRegistrationEvent(ctx, reg, {
        type: "ai_verified",
        actorKind: "ai",
        fromStatus: reg.status,
        detail: `${kind} passed (confidence ${result.confidence})`,
      });
      if (stage?.kind === "document") {
        await advanceAfterDocument(ctx, reg, form);
      } else if (stage?.kind === "payment") {
        if (form.settings.requireApproval) {
          await ctx.db.patch(reg._id, {
            status: "pending_review",
            completedAt: Date.now(),
            expiresAt: undefined,
            expiryJobId: undefined,
            updatedAt: Date.now(),
          });
        } else {
          await verifyRegistration(ctx, reg, form);
        }
      }
      return null;
    }

    // Failed verdict: consume one attempt.
    const attempts = {
      document: reg.aiAttempts.document + (kind === "student_id" ? 1 : 0),
      payment: reg.aiAttempts.payment + (kind === "payment" ? 1 : 0),
    };
    const maxAttempts =
      kind === "student_id"
        ? (form.settings.documentVerification?.maxAttempts ?? 3)
        : (form.settings.payment?.maxAttempts ?? 2);
    const used = kind === "student_id" ? attempts.document : attempts.payment;
    const exhausted = used >= maxAttempts;
    await ctx.db.patch(reg._id, {
      aiAttempts: attempts,
      status: exhausted ? "failed" : reg.status,
      ...(exhausted
        ? { completedAt: Date.now(), expiresAt: undefined, expiryJobId: undefined }
        : {}),
    });
    await appendRegistrationEvent(ctx, reg, {
      type: exhausted ? "status_changed" : "ai_rejected",
      actorKind: "ai",
      fromStatus: reg.status,
      toStatus: exhausted ? "failed" : reg.status,
      detail: `${kind} failed (attempt ${used}/${maxAttempts}): ${issues.join("; ")}`,
    });
    return null;
  },
});

/**
 * Mirror of the public scheduler: cancel any previous expiry job and arm a
 * fresh one for the new stage deadline, so an AI-passed document does not
 * leave the payment stage running on the (usually shorter) document timer.
 */
async function scheduleExpiry(
  ctx: MutationCtx,
  reg: import("../_generated/dataModel").Doc<"registrations">,
  expiresAt: number | null,
) {
  if (reg.expiryJobId) {
    try {
      await ctx.scheduler.cancel(
        reg.expiryJobId as unknown as Id<"_scheduled_functions">,
      );
    } catch {
      // Job may already have fired; arming a fresh one below is safe.
    }
  }
  if (expiresAt === null) {
    await ctx.db.patch(reg._id, { expiresAt: undefined, expiryJobId: undefined });
    return;
  }
  const delay = Math.max(0, expiresAt - Date.now());
  const jobId = await ctx.scheduler.runAfter(
    delay,
    internal.registrations.internal.expireRegistration,
    { registrationId: reg._id },
  );
  await ctx.db.patch(reg._id, { expiresAt, expiryJobId: String(jobId) });
}

async function advanceAfterDocument(
  ctx: MutationCtx,
  reg: import("../_generated/dataModel").Doc<"registrations">,
  form: import("../_generated/dataModel").Doc<"forms">,
) {
  const nextIndex = reg.currentStepIndex + 1;
  const nextStage = stageAt(form, nextIndex);
  if (!nextStage) return;
  if (nextStage.kind === "complete" && form.settings.requireApproval) {
    await ctx.db.patch(reg._id, {
      currentStepIndex: nextIndex,
      status: "pending_review",
      completedAt: Date.now(),
      expiresAt: undefined,
      expiryJobId: undefined,
      updatedAt: Date.now(),
    });
    return;
  }
  if (nextStage.kind === "complete") {
    await verifyRegistration(ctx, reg, form);
    return;
  }
  const enteredAt = Date.now();
  await ctx.db.patch(reg._id, {
    currentStepIndex: nextIndex,
    status: statusForStage(nextStage),
    stageEnteredAt: enteredAt,
    updatedAt: enteredAt,
  });
  await scheduleExpiry(ctx, reg, expiresAtForStage(form, nextIndex, enteredAt, enteredAt));
}

export async function verifyRegistration(
  ctx: MutationCtx,
  reg: import("../_generated/dataModel").Doc<"registrations">,
  form: import("../_generated/dataModel").Doc<"forms">,
) {
  const completeIndex = totalStages(form) - 1;
  await ctx.db.patch(reg._id, {
    status: "verified",
    currentStepIndex: completeIndex,
    completedAt: Date.now(),
    expiresAt: undefined,
    expiryJobId: undefined,
    updatedAt: Date.now(),
  });
  const fresh = await ctx.db.get("registrations", reg._id);
  if (fresh) {
    const assigned = await applyAssignment(ctx, fresh, form);
    if (assigned.assignedClass || assigned.assignedGate) {
      await appendRegistrationEvent(ctx, fresh, {
        type: "assigned",
        actorKind: "system",
        detail: [
          assigned.assignedClass ? `class=${assigned.assignedClass}` : null,
          assigned.assignedGate ? `gate=${assigned.assignedGate}` : null,
        ]
          .filter(Boolean)
          .join(" "),
      });
    }
  }
}

/** Scheduled expiry for one registration (per-registration timer). */
export const expireRegistration = internalMutation({
  args: { registrationId: v.id("registrations") },
  returns: v.null(),
  handler: async (ctx, { registrationId }) => {
    const reg = await ctx.db.get("registrations", registrationId);
    if (!reg || isTerminalStatus(reg.status)) return null;
    if (reg.expiresAt === undefined || reg.expiresAt > Date.now()) return null;
    if (countsTowardQuota(reg)) {
      await adjustCountedQuota(ctx, reg.formId, -1);
    }
    await ctx.db.patch(reg._id, {
      status: "expired",
      completedAt: Date.now(),
      expiresAt: undefined,
      expiryJobId: undefined,
      updatedAt: Date.now(),
    });
    await appendRegistrationEvent(ctx, reg, {
      type: "expired",
      actorKind: "system",
      fromStatus: reg.status,
      toStatus: "expired",
    });
    return null;
  },
});

/** Cron backstop: expire everything past its deadline (bounded batches). */
export const expireStaleSweep = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    let expired = 0;
    for (let batch = 0; batch < 5; batch++) {
      const rows = await ctx.db
        .query("registrations")
        .withIndex("by_expiry", (q) => q.lt("expiresAt", Date.now()))
        .take(200);
      const live = rows.filter(
        (r) => r.expiresAt !== undefined && !isTerminalStatus(r.status),
      );
      if (live.length === 0) break;
      for (const reg of live) {
        if (countsTowardQuota(reg)) {
          await adjustCountedQuota(ctx, reg.formId, -1);
        }
        await ctx.db.patch(reg._id, {
          status: "expired",
          completedAt: Date.now(),
          expiresAt: undefined,
          expiryJobId: undefined,
          updatedAt: Date.now(),
        });
        await appendRegistrationEvent(ctx, reg, {
          type: "expired",
          actorKind: "system",
          fromStatus: reg.status,
          toStatus: "expired",
          detail: "cron sweep",
        });
        expired += 1;
      }
      if (live.length < 200) break;
    }
    return expired;
  },
});

