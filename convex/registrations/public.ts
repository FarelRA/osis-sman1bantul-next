import { v, ConvexError } from "convex/values";
import type { GenericMutationCtx } from "convex/server";
import { mutation, query } from "../_generated/server";
import { internal } from "../_generated/api";
import type { DataModel, Doc, Id } from "../_generated/dataModel";
import { appendRegistrationEvent } from "../lib/audit";
import { countForQuota } from "../lib/assignment";
import { adjustCountedQuota, quotaDelta } from "../lib/formQuotaCounters";
import {
  claimCookieValue,
  getRegistrationByCode,
  hashToken,
  newRawToken,
  newRegistrationCode,
  requireClaim,
  verifyClaimCookie,
} from "../lib/claims";
import {
  fieldByKey,
  normalizeValueForIndex,
  validateStepValues,
} from "../lib/formValidation";
import {
  countsTowardQuota,
  expiresAtForStage,
  isTerminalStatus,
  stageAt,
  statusForStage,
  totalStages,
} from "../lib/registrationMachine";
import { clientKey, consume } from "../lib/rateLimits";
import { getStorageMetadata, storageReferenceCount } from "../lib/storage";
import {
  localizedStringValidator,
  registrationDataValueValidator,
  registrationStatusValidator,
} from "../lib/validators";
import { verifyRegistration } from "./internal";

type MutationCtx = GenericMutationCtx<DataModel>;

const MAX_FILE_BYTES = 5 * 1024 * 1024;

async function scheduleExpiry(
  ctx: MutationCtx,
  reg: Doc<"registrations">,
  expiresAt: number | null,
) {
  if (reg.expiryJobId) {
    try {
      await ctx.scheduler.cancel(
        reg.expiryJobId as unknown as Id<"_scheduled_functions">,
      );
    } catch {
      // job may already have fired; scheduling a fresh one below is safe
    }
  }
  if (expiresAt === null) {
    await ctx.db.patch(reg._id, { expiresAt: undefined, expiryJobId: undefined });
    return;
  }
  const delay = Math.max(0, expiresAt - Date.now());
  const jobId = await ctx.scheduler.runAfter(delay, internal.registrations.internal.expireRegistration, {
    registrationId: reg._id,
  });
  await ctx.db.patch(reg._id, { expiresAt, expiryJobId: String(jobId) });
}

/**
 * Paused/archived forms and closed registration windows reject new
 * submissions (final step saves and stage uploads). Autosave drafts
 * while paused are still tolerated by callers that check first.
 */
function assertFormAccepting(form: Doc<"forms">): void {
  const now = Date.now();
  if (
    form.status !== "active" ||
    (form.opensAt !== undefined && now < form.opensAt) ||
    (form.closesAt !== undefined && now > form.closesAt)
  ) {
    throw new ConvexError({ code: "FORM_CLOSED", message: "Form is not available" });
  }
}

/**
 * A blob may only be attached to (or deleted by) the registration whose
 * claim-scoped upload intent was recorded right after its POST. Storage
 * IDs of public content are visible in page URLs, so mere knowledge of
 * an ID must never authorize attaching or deleting someone else's blob.
 */
async function requireUploadIntent(
  ctx: MutationCtx,
  storageId: Id<"_storage">,
  registrationId: Id<"registrations">,
): Promise<void> {
  const now = Date.now();
  const rows = await ctx.db
    .query("uploadIntents")
    .withIndex("by_storage", (q) => q.eq("storageId", storageId))
    .collect();
  const intent = rows.find(
    (r) => r.scopeKey === `reg:${registrationId}` && r.expiresAt > now,
  );
  if (!intent) {
    throw new ConvexError({
      code: "VALIDATION",
      message: "Upload was not registered for this registration",
    });
  }
}

async function validateStoredFile(
  ctx: MutationCtx,
  storageId: Id<"_storage">,
  opts: { pdfAllowed: boolean; registrationId: Id<"registrations"> },
) {
  await requireUploadIntent(ctx, storageId, opts.registrationId);
  const meta = await getStorageMetadata(ctx, storageId);
  if (!meta) throw new Error("Uploaded file not found");
  const mime = meta.contentType ?? "";
  const kindOk =
    mime.startsWith("image/") || (opts.pdfAllowed && mime === "application/pdf");
  if (!kindOk || meta.size > MAX_FILE_BYTES) {
    const refs = await storageReferenceCount(ctx, storageId, {
      excludeUploadIntents: true,
    });
    if (refs === 0) await ctx.storage.delete(storageId);
    throw new ConvexError({
      code: "VALIDATION",
      message: `File rejected (type=${mime || "unknown"}, size=${meta.size}). Max 5MB images${opts.pdfAllowed ? "/PDF" : ""}.`,
    });
  }
  return meta;
}

export async function rewriteValues(
  ctx: MutationCtx,
  reg: Doc<"registrations">,
  form: Doc<"forms">,
  data: Record<string, unknown>,
) {
  const old = await ctx.db
    .query("registrationValues")
    .withIndex("by_registration", (q) => q.eq("registrationId", reg._id))
    .collect();
  for (const row of old) await ctx.db.delete(row._id);
  for (const field of form.steps.flatMap((s) => s.fields)) {
    const rawValue: unknown = data[field.key];
    if (rawValue === undefined) continue;
    const value = rawValue as import("../lib/validators").RegistrationDataValue;
    await ctx.db.insert("registrationValues", {
      registrationId: reg._id,
      formId: form._id,
      fieldKey: field.key,
      normalizedValue: normalizeValueForIndex(field, value),
      displayValue: Array.isArray(value) ? value.join(", ") : String(value),
    });
  }
}

async function checkUnique(
  ctx: MutationCtx,
  self: Doc<"registrations">,
  form: Doc<"forms">,
  normalized: Record<string, unknown>,
) {
  for (const key of form.settings.uniqueFieldKeys) {
    const value = normalized[key];
    if (value === undefined || value === "") continue;
    const field = fieldByKey(form.steps, key);
    if (!field) continue;
    const norm = normalizeValueForIndex(field, value as never);
    const rows = await ctx.db
      .query("registrationValues")
      .withIndex("by_form_field_value", (q) =>
        q.eq("formId", form._id).eq("fieldKey", key).eq("normalizedValue", norm),
      )
      .take(200);
    for (const row of rows) {
      if (row.registrationId === self._id) continue;
      const other = await ctx.db.get("registrations", row.registrationId);
      // Unsubmitted autosave drafts do not squat unique values.
      if (
        other &&
        other.status === "in_progress" &&
        other.currentStepIndex === 0 &&
        other.step0Submitted === false
      ) {
        continue;
      }
      if (
        other &&
        other.status !== "rejected" &&
        other.status !== "expired" &&
        other.status !== "failed"
      ) {
        throw new ConvexError({
          code: "VALIDATION",
          message: "duplicate",
          data: { fieldErrors: { [key]: "duplicate" } },
        });
      }
    }
  }
}

export function identityFrom(
  form: Doc<"forms">,
  data: Record<string, unknown>,
  previous: Doc<"registrations">["identity"],
) {
  const keys = form.settings.identityFieldKeys;
  const str = (key: string | undefined) => {
    if (!key) return undefined;
    const v = data[key];
    return typeof v === "string" && v.trim() ? v.trim() : undefined;
  };
  const fieldKeys = new Set(
    form.steps.flatMap((s) => s.fields.map((f) => f.key)),
  );
  // A configured identity key that is absent from the merged data was
  // explicitly cleared (or never set): keep it absent instead of
  // resurrecting the previous snapshot value.
  const pick = (
    key: string | undefined,
    previousValue: string | undefined,
  ): string | undefined => {
    const value = str(key);
    if (value !== undefined) return value;
    if (key && fieldKeys.has(key)) return undefined;
    return previousValue;
  };
  return {
    name: pick(keys.name, previous.name) ?? previous.name,
    phone: pick(keys.phone, previous.phone),
    studentNumber: pick(keys.studentNumber, previous.studentNumber),
  };
}

export const startRegistration = mutation({
  args: {
    formSlug: v.string(),
    attemptKey: v.optional(v.string()),
    claimToken: v.optional(v.string()),
  },
  returns: v.object({
    code: v.string(),
    claimToken: v.string(),
    slug: v.string(),
    claimCookie: v.string(),
  }),
  handler: async (ctx, { formSlug, attemptKey, claimToken: suppliedToken }) => {
    const form = await ctx.db
      .query("forms")
      .withIndex("by_slug", (q) => q.eq("slug", formSlug))
      .unique();
    if (!form || form.status !== "active") {
      throw new ConvexError({ code: "FORM_CLOSED", message: "Form is not available" });
    }
    // Idempotent retry: a lost response must not mint a second
    // registration for the same browser attempt. The client supplies
    // both the attempt key and its claim token; the hash must match.
    if (attemptKey && suppliedToken) {
      const existing = await ctx.db
        .query("registrations")
        .withIndex("by_form_attempt", (q) =>
          q.eq("formId", form._id).eq("attemptKey", attemptKey),
        )
        .unique();
      if (existing && !isTerminalStatus(existing.status)) {
        if ((await hashToken(suppliedToken)) !== existing.claimTokenHash) {
          throw new ConvexError({
            code: "VALIDATION",
            message: "Registration attempt mismatch",
          });
        }
        return {
          code: existing.code,
          claimToken: suppliedToken,
          slug: form.slug,
          claimCookie: await claimCookieValue(
            existing.code,
            suppliedToken,
            existing.claimTokenHash,
          ),
        };
      }
      // A terminal registration under this attempt (rejected/expired/
      // failed restart) falls through to a fresh registration; the old
      // row's attempt key is freed above so the new row can take it and
      // lost-response retries find the live registration.
      if (existing) {
        // Free the attempt key for the fresh row (inserted below with
        // the same key) so a lost-response retry finds the live row.
        await ctx.db.patch(existing._id, { attemptKey: undefined });
      }
    }
    await consume(ctx, "startRegistration", await clientKey(ctx));
    const now = Date.now();
    if (
      (form.opensAt !== undefined && now < form.opensAt) ||
      (form.closesAt !== undefined && now > form.closesAt)
    ) {
      throw new ConvexError({ code: "FORM_CLOSED", message: "Registration window is closed" });
    }
    if (form.quota > 0) {
      const count = await countForQuota(ctx, form._id, form.quota);
      if (count >= form.quota) {
        throw new ConvexError({ code: "FORM_CLOSED", message: "Quota full" });
      }
    }
    let code = newRegistrationCode();
    for (let i = 0; i < 5; i++) {
      const clash = await ctx.db
        .query("registrations")
        .withIndex("by_code", (q) => q.eq("code", code))
        .unique();
      if (!clash) break;
      code = newRegistrationCode();
      if (i === 4) throw new Error("Could not allocate registration code");
    }
    const claimToken = suppliedToken ?? newRawToken();
    const claimTokenHash = await hashToken(claimToken);
    const regId = await ctx.db.insert("registrations", {
      formId: form._id,
      code,
      claimTokenHash,
      step0Submitted: false,
      attemptKey,
      status: "in_progress",
      currentStepIndex: 0,
      data: {},
      identity: { name: "" },
      aiAttempts: { document: 0, payment: 0 },
      stageEnteredAt: now,
      createdAt: now,
      updatedAt: now,
    });
    const reg = await ctx.db.get("registrations", regId);
    if (reg) {
      await appendRegistrationEvent(ctx, reg, {
        type: "created",
        actorKind: "public",
        toStatus: "in_progress",
      });
      await scheduleExpiry(ctx, reg, expiresAtForStage(form, 0, now));
    }
    return {
      code,
      claimToken,
      slug: form.slug,
      claimCookie: await claimCookieValue(code, claimToken, claimTokenHash),
    };
  },
});

const saveResult = v.object({
  status: registrationStatusValidator,
  currentStepIndex: v.number(),
  expiresAt: v.union(v.number(), v.null()),
});

export const saveStep = mutation({
  args: {
    code: v.string(),
    claimToken: v.string(),
    stepIndex: v.number(),
    values: v.record(v.string(), registrationDataValueValidator),
    fileStorageIds: v.optional(v.record(v.string(), v.id("_storage"))),
    autosave: v.optional(v.boolean()),
  },
  returns: saveResult,
  handler: async (ctx, args) => {
    const reg = await requireClaim(ctx, args.code, args.claimToken);
    const form = await ctx.db.get("forms", reg.formId);
    if (!form) throw new Error("Form not found");
    if (reg.status === "verified" || reg.status === "rejected" || reg.status === "failed" || reg.status === "expired") {
      throw new ConvexError({ code: "VALIDATION", message: "Registration is closed" });
    }
    const stage = stageAt(form, reg.currentStepIndex);
    if (!stage || stage.kind !== "form" || stage.formStepIndex !== args.stepIndex) {
      throw new ConvexError({
        code: "VALIDATION",
        message: "stage_mismatch",
        data: { fieldErrors: { _stage: "stage_mismatch" } },
      });
    }
    const step = form.steps[stage.formStepIndex];
    if (!step) throw new Error("Step not found");

    const values: Record<string, unknown> = { ...args.values };
    // A file-field value supplied directly in `values` (instead of via
    // fileStorageIds) must pass the same ownership/mime/size validation;
    // otherwise any known storage ID could be pinned as evidence and
    // later deleted through replace/delete/purge paths. The value the
    // registration already holds was validated when it was saved.
    for (const field of step.fields) {
      if (field.type !== "file") continue;
      const raw = values[field.key];
      if (
        typeof raw === "string" &&
        raw !== "" &&
        raw !== reg.data[field.key]
      ) {
        await validateStoredFile(ctx, raw as Id<"_storage">, {
          pdfAllowed: true,
          registrationId: reg._id,
        });
      }
    }
    if (args.fileStorageIds) {
      for (const field of step.fields) {
        if (field.type !== "file") continue;
        const sid = args.fileStorageIds[field.key];
        if (sid) {
          await validateStoredFile(ctx, sid, { pdfAllowed: true, registrationId: reg._id });
          values[field.key] = sid;
        }
      }
    }

    const { errors, normalized } = validateStepValues(
      step.fields,
      values as Record<string, never>,
      { partial: Boolean(args.autosave) },
    );
    if (Object.keys(errors).length > 0) {
      throw new ConvexError({
        code: "VALIDATION",
        message: "validation failed",
        data: { fieldErrors: errors },
      });
    }
    if (!args.autosave) {
      await checkUnique(ctx, reg, form, normalized);
    }

    const merged: Record<string, unknown> = { ...reg.data, ...normalized };
    // An explicitly cleared field (empty string submitted for a known
    // key) deletes the saved value instead of silently keeping it.
    for (const key of Object.keys(args.values)) {
      const submitted = args.values[key];
      if (
        submitted === "" ||
        (Array.isArray(submitted) && submitted.length === 0)
      ) {
        delete merged[key];
      }
    }
    // Quota race guard: untouched step-0 rows do not count, so recheck at
    // the exact moment this registration starts counting (first saved
    // progress), inside this transaction.
    // Evaluate counting at the prospective step index: submitting an
    // all-optional step 0 advances the row into counting territory even
    // with empty data, and must hit the same recheck.
    const prospectiveIndex = args.autosave
      ? reg.currentStepIndex
      : reg.currentStepIndex + 1;
    if (
      form.quota > 0 &&
      !countsTowardQuota(reg) &&
      countsTowardQuota({
        ...reg,
        data: merged,
        currentStepIndex: prospectiveIndex,
        step0Submitted:
          reg.step0Submitted || (!args.autosave && args.stepIndex === 0),
      })
    ) {
      const count = await countForQuota(ctx, form._id, form.quota);
      if (count >= form.quota) {
        throw new ConvexError({ code: "FORM_CLOSED", message: "Quota full" });
      }
    }
    const identity = identityFrom(form, merged, reg.identity);
    const countedBefore = countsTowardQuota(reg);
    await ctx.db.patch(reg._id, {
      data: merged as never,
      identity,
      ...(args.stepIndex === 0 && !args.autosave
        ? { step0Submitted: true }
        : {}),
      updatedAt: Date.now(),
    });
    {
      const afterSubmit = { ...reg, data: merged, step0Submitted: reg.step0Submitted || (args.stepIndex === 0 && !args.autosave) };
      const delta = quotaDelta(reg, afterSubmit);
      if (delta !== 0) await adjustCountedQuota(ctx, reg.formId, delta);
      void countedBefore;
    }
    await rewriteValues(ctx, reg, form, merged);

    // A replaced or cleared file field leaves the previous blob behind
    // unless it is deleted with the save. Compare against the merged
    // record so partial autosaves that omit the field keep its file.
    for (const field of step.fields) {
      if (field.type !== "file") continue;
      const previous = reg.data[field.key];
      if (
        typeof previous === "string" &&
        previous !== "" &&
        merged[field.key] !== previous
      ) {
        // Defense in depth: only delete the previous blob when this
        // registration is its sole referencer, so a shared/public blob
        // can never be deleted through a replace.
        const refs = await storageReferenceCount(
          ctx,
          previous as Id<"_storage">,
          { excludeUploadIntents: true },
        );
        // merged already reflects the replacement, so its occurrences
        // are exactly the remaining references from this registration.
        const ownRefs =
          (reg.documentStorageId === previous ? 1 : 0) +
          (reg.paymentProofStorageId === previous ? 1 : 0) +
          Object.values(merged).filter((v) => v === previous).length;
        if (refs <= ownRefs) {
          await ctx.storage
            .delete(previous as Id<"_storage">)
            .catch((e) => console.error("Failed to delete replaced registration file", e));
        }
      }
    }

    const fresh = await ctx.db.get("registrations", reg._id);
    if (!fresh) throw new Error("Registration vanished");

    if (args.autosave) {
      await appendRegistrationEvent(ctx, fresh, {
        type: "step_saved",
        actorKind: "public",
        detail: `autosave step ${args.stepIndex}`,
      });
      // Autosave persists data only. The stage deadline is a hard cap
      // anchored at stage entry (owner decision 2026-12-15): autosave
      // never re-arms it.
      return {
        status: fresh.status,
        currentStepIndex: fresh.currentStepIndex,
        expiresAt: fresh.expiresAt ?? null,
      };
    }

    const nextIndex = reg.currentStepIndex + 1;
    const nextStage = stageAt(form, nextIndex);
    if (!nextStage) throw new Error("No next stage");

    if (!args.autosave) assertFormAccepting(form);

    if (nextStage.kind === "complete" && form.settings.requireApproval) {
      await ctx.db.patch(reg._id, {
        currentStepIndex: nextIndex,
        status: "pending_review",
        completedAt: Date.now(),
        expiresAt: undefined,
        expiryJobId: undefined,
        updatedAt: Date.now(),
        ...(args.stepIndex === 0 ? { step0Submitted: true } : {}),
      });
      const updated = await ctx.db.get("registrations", reg._id);
      if (updated) {
        await appendRegistrationEvent(ctx, updated, {
          type: "status_changed",
          actorKind: "public",
          fromStatus: reg.status,
          toStatus: "pending_review",
          detail: "submitted for manual approval",
        });
      }
      return { status: "pending_review" as const, currentStepIndex: nextIndex, expiresAt: null };
    }

    if (nextStage.kind === "complete") {
      await ctx.db.patch(reg._id, { currentStepIndex: nextIndex });
      const updated = await ctx.db.get("registrations", reg._id);
      if (updated) {
        await appendRegistrationEvent(ctx, updated, {
          type: "status_changed",
          actorKind: "public",
          fromStatus: reg.status,
          toStatus: "verified",
          detail: "simple form submitted",
        });
        await verifyRegistration(ctx, updated, form);
      }
      const done = await ctx.db.get("registrations", reg._id);
      if (!done) throw new Error("Registration disappeared during verification");
      return {
        status: done.status,
        currentStepIndex: nextIndex,
        expiresAt: null,
      };
    }

    const nextStatus = statusForStage(nextStage);
    const enteredAt = Date.now();
    await ctx.db.patch(reg._id, {
      currentStepIndex: nextIndex,
      status: nextStatus,
      stageEnteredAt: enteredAt,
      updatedAt: enteredAt,
    });
    await appendRegistrationEvent(ctx, fresh, {
      type: "status_changed",
      actorKind: "public",
      fromStatus: reg.status,
      toStatus: nextStatus,
      detail: `advanced to stage ${nextIndex}`,
    });
    const expiresAt = expiresAtForStage(form, nextIndex, enteredAt, enteredAt);
    await scheduleExpiry(ctx, fresh, expiresAt);
    return { status: nextStatus, currentStepIndex: nextIndex, expiresAt };
  },
});

/**
 * Step back to an earlier form step so a typo (e.g. wrong phone) can be
 * corrected in the same registration instead of requiring admin help.
 * Values already saved stay in reg.data and prefill the earlier step.
 */
export const goBack = mutation({
  args: { code: v.string(), claimToken: v.string(), stepIndex: v.number() },
  returns: saveResult,
  handler: async (ctx, args) => {
    const reg = await requireClaim(ctx, args.code, args.claimToken);
    const form = await ctx.db.get("forms", reg.formId);
    if (!form) throw new Error("Form not found");
    if (isTerminalStatus(reg.status) || reg.status === "pending_review") {
      throw new ConvexError({ code: "VALIDATION", message: "Registration is closed" });
    }
    const current = stageAt(form, reg.currentStepIndex);
    const currentFormStep =
      current?.kind === "form"
        ? current.formStepIndex
        : current
          ? totalStages(form)
          : -1;
    if (!current || currentFormStep <= args.stepIndex) {
      throw new ConvexError({
        code: "VALIDATION",
        message: "Cannot go back from here",
        data: { fieldErrors: { _stage: "stage_mismatch" } },
      });
    }
    let targetIndex: number | null = null;
    for (let i = 0; i < totalStages(form); i += 1) {
      const s = stageAt(form, i);
      if (s?.kind === "form" && s.formStepIndex === args.stepIndex) {
        targetIndex = i;
        break;
      }
    }
    if (targetIndex === null) {
      throw new ConvexError({ code: "VALIDATION", message: "Step not found" });
    }
    const enteredAt = Date.now();
    await ctx.db.patch(reg._id, {
      currentStepIndex: targetIndex,
      status: "in_progress",
      stageEnteredAt: enteredAt,
      updatedAt: enteredAt,
    });
    const fresh = await ctx.db.get("registrations", reg._id);
    if (fresh) {
      await appendRegistrationEvent(ctx, fresh, {
        type: "status_changed",
        actorKind: "public",
        fromStatus: reg.status,
        toStatus: "in_progress",
        detail: `went back to step ${args.stepIndex}`,
      });
    }
    const expiresAt = expiresAtForStage(form, targetIndex, enteredAt, enteredAt);
    if (fresh) await scheduleExpiry(ctx, fresh, expiresAt);
    return { status: "in_progress" as const, currentStepIndex: targetIndex, expiresAt };
  },
});

async function advanceFromDocument(ctx: MutationCtx, reg: Doc<"registrations">, form: Doc<"forms">) {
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
  const nextStatus = statusForStage(nextStage);
  const enteredAt = Date.now();
  await ctx.db.patch(reg._id, {
    currentStepIndex: nextIndex,
    status: nextStatus,
    stageEnteredAt: enteredAt,
    updatedAt: enteredAt,
  });
  const expiresAt = expiresAtForStage(form, nextIndex, enteredAt, enteredAt);
  await scheduleExpiry(ctx, reg, expiresAt);
}

export const attachDocument = mutation({
  args: {
    code: v.string(),
    claimToken: v.string(),
    storageId: v.id("_storage"),
  },
  returns: saveResult,
  handler: async (ctx, args) => {
    const reg = await requireClaim(ctx, args.code, args.claimToken);
    const form = await ctx.db.get("forms", reg.formId);
    if (!form) throw new Error("Form not found");
    if (isTerminalStatus(reg.status)) {
      throw new ConvexError({ code: "VALIDATION", message: "Registration is closed" });
    }
    assertFormAccepting(form);
    const stage = stageAt(form, reg.currentStepIndex);
    if (!stage || stage.kind !== "document") {
      throw new ConvexError({ code: "VALIDATION", message: "Not at document stage" });
    }
    await validateStoredFile(ctx, args.storageId, { pdfAllowed: true, registrationId: reg._id });
    await ctx.db.patch(reg._id, {
      documentStorageId: args.storageId,
      updatedAt: Date.now(),
    });
    if (reg.documentStorageId && reg.documentStorageId !== args.storageId) {
      const refs = await storageReferenceCount(ctx, reg.documentStorageId, {
        excludeUploadIntents: true,
      });
      // The document pointer was already repatched above, so remaining
      // references are the proof pointer and any file-field values.
      const ownRefs =
        (reg.paymentProofStorageId === reg.documentStorageId ? 1 : 0) +
        Object.values(reg.data).filter((v) => v === reg.documentStorageId).length;
      if (refs <= ownRefs) {
        await ctx.storage.delete(reg.documentStorageId).catch(() => undefined);
      }
    }
    const fresh = await ctx.db.get("registrations", reg._id);
    if (!fresh) throw new Error("Registration vanished");
    await appendRegistrationEvent(ctx, fresh, {
      type: "document_uploaded",
      actorKind: "public",
    });

    if (form.settings.documentVerification?.aiVerify) {
      await ctx.scheduler.runAfter(0, internal.ai.verify.runStudentIdVerification, {
        registrationId: reg._id,
      });
      return {
        status: fresh.status,
        currentStepIndex: fresh.currentStepIndex,
        expiresAt: fresh.expiresAt ?? null,
      };
    }
    await advanceFromDocument(ctx, fresh, form);
    const done = await ctx.db.get("registrations", reg._id);
    return {
      status: done?.status ?? fresh.status,
      currentStepIndex: done?.currentStepIndex ?? fresh.currentStepIndex,
      expiresAt: done?.expiresAt ?? null,
    };
  },
});

export const savePaymentMethod = mutation({
  args: {
    code: v.string(),
    claimToken: v.string(),
    method: v.union(v.literal("online"), v.literal("offline")),
  },
  returns: saveResult,
  handler: async (ctx, args) => {
    const reg = await requireClaim(ctx, args.code, args.claimToken);
    const form = await ctx.db.get("forms", reg.formId);
    if (!form?.settings.payment) throw new Error("Payment not enabled");
    if (isTerminalStatus(reg.status)) {
      throw new ConvexError({ code: "VALIDATION", message: "Registration is closed" });
    }
    assertFormAccepting(form);
    const stage = stageAt(form, reg.currentStepIndex);
    if (!stage || stage.kind !== "payment") {
      throw new ConvexError({ code: "VALIDATION", message: "Not at payment stage" });
    }
    const payment = form.settings.payment;
    const now = Date.now();
    if (args.method === "online" && !payment.onlineEnabled) {
      throw new Error("Online payment is not available");
    }
    if (args.method === "offline") {
      if (!payment.offlineEnabled || !payment.offline) throw new Error("Offline payment is not available");
      if (now > payment.offline.deadline) throw new Error("Offline payment deadline passed");
    }
    const status: import("../lib/validators").RegistrationStatus =
      args.method === "online"
        ? "awaiting_payment_online"
        : "awaiting_payment_offline";
    // Switching away from online discards the uploaded proof so a later
    // flip back cannot resurrect a stale proof/AI verdict for it.
    const clearProof =
      args.method === "offline" && Boolean(reg.paymentProofStorageId);
    await ctx.db.patch(reg._id, {
      paymentMethod: args.method,
      status,
      paymentProofStorageId: clearProof ? undefined : reg.paymentProofStorageId,
      updatedAt: now,
    });
    if (clearProof && reg.paymentProofStorageId) {
      const refs = await storageReferenceCount(ctx, reg.paymentProofStorageId, {
        excludeUploadIntents: true,
      });
      // Proof pointer already repatched; count only remaining refs.
      const ownRefs =
        (reg.documentStorageId === reg.paymentProofStorageId ? 1 : 0) +
        Object.values(reg.data).filter((v) => v === reg.paymentProofStorageId).length;
      if (refs <= ownRefs) {
        await ctx.storage.delete(reg.paymentProofStorageId).catch(() => undefined);
      }
    }
    const expiresAt =
      args.method === "offline"
        ? (payment.offline?.deadline ?? null)
        : expiresAtForStage(form, reg.currentStepIndex, now, reg.stageEnteredAt);
    await appendRegistrationEvent(ctx, reg, {
      type: "status_changed",
      actorKind: "public",
      fromStatus: reg.status,
      toStatus: status,
      detail: `payment method: ${args.method}`,
    });
    const fresh = await ctx.db.get("registrations", reg._id);
    if (fresh) await scheduleExpiry(ctx, fresh, expiresAt);
    return { status, currentStepIndex: reg.currentStepIndex, expiresAt };
  },
});

export const attachPaymentProof = mutation({
  args: {
    code: v.string(),
    claimToken: v.string(),
    storageId: v.id("_storage"),
  },
  returns: saveResult,
  handler: async (ctx, args) => {
    const reg = await requireClaim(ctx, args.code, args.claimToken);
    const form = await ctx.db.get("forms", reg.formId);
    if (!form?.settings.payment) throw new Error("Payment not enabled");
    if (isTerminalStatus(reg.status)) {
      throw new ConvexError({ code: "VALIDATION", message: "Registration is closed" });
    }
    assertFormAccepting(form);
    const stage = stageAt(form, reg.currentStepIndex);
    if (!stage || stage.kind !== "payment") {
      throw new ConvexError({ code: "VALIDATION", message: "Not at payment stage" });
    }
    if (reg.paymentMethod !== "online") {
      throw new ConvexError({
        code: "VALIDATION",
        message: "Choose online payment before uploading proof",
      });
    }
    await validateStoredFile(ctx, args.storageId, { pdfAllowed: true, registrationId: reg._id });
    await ctx.db.patch(reg._id, {
      paymentProofStorageId: args.storageId,
      updatedAt: Date.now(),
    });
    if (reg.paymentProofStorageId && reg.paymentProofStorageId !== args.storageId) {
      const refs = await storageReferenceCount(ctx, reg.paymentProofStorageId, {
        excludeUploadIntents: true,
      });
      const ownRefs =
        1 +
        (reg.documentStorageId === reg.paymentProofStorageId ? 1 : 0) +
        Object.values(reg.data).filter((v) => v === reg.paymentProofStorageId).length;
      if (refs <= ownRefs) {
        await ctx.storage.delete(reg.paymentProofStorageId).catch(() => undefined);
      }
    }
    await appendRegistrationEvent(ctx, reg, {
      type: "payment_uploaded",
      actorKind: "public",
    });
    if (form.settings.payment.aiVerify) {
      await ctx.scheduler.runAfter(0, internal.ai.verify.runPaymentVerification, {
        registrationId: reg._id,
      });
    } else {
      // No AI: the proof waits for human review, so the payment-stage
      // timer stops here instead of expiring the registration mid-review.
      const current = await ctx.db.get("registrations", reg._id);
      if (current?.expiryJobId) {
        await ctx.scheduler
          .cancel(current.expiryJobId as unknown as Id<"_scheduled_functions">)
          .catch(() => undefined);
      }
      await ctx.db.patch(reg._id, {
        expiresAt: undefined,
        expiryJobId: undefined,
        updatedAt: Date.now(),
      });
    }
    const fresh = await ctx.db.get("registrations", reg._id);
    return {
      status: fresh?.status ?? reg.status,
      currentStepIndex: reg.currentStepIndex,
      expiresAt: fresh?.expiresAt ?? null,
    };
  },
});

export const generateUploadUrl = mutation({
  args: { code: v.string(), claimToken: v.string() },
  returns: v.string(),
  handler: async (ctx, args) => {
    await requireClaim(ctx, args.code, args.claimToken);
    return await ctx.storage.generateUploadUrl();
  },
});

const UPLOAD_INTENT_FRESH_MS = 30 * 60 * 1000;
const UPLOAD_INTENT_TTL_MS = 48 * 60 * 60 * 1000;

/**
 * Bind a freshly POSTed blob to this registration. Must be called right
 * after the storage POST (freshness window), after which attach paths
 * accept the blob. Idempotent per storage+scope.
 */
export const registerUploadIntent = mutation({
  args: {
    code: v.string(),
    claimToken: v.string(),
    storageId: v.id("_storage"),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const reg = await requireClaim(ctx, args.code, args.claimToken);
    const meta = await ctx.db.system.get("_storage", args.storageId);
    if (!meta) throw new Error("Uploaded file not found");
    if (meta._creationTime < Date.now() - UPLOAD_INTENT_FRESH_MS) {
      throw new ConvexError({
        code: "VALIDATION",
        message: "Upload is too old to register; please upload again",
      });
    }
    const scopeKey = `reg:${reg._id}`;
    const existing = await ctx.db
      .query("uploadIntents")
      .withIndex("by_storage", (q) => q.eq("storageId", args.storageId))
      .collect();
    if (existing.some((r) => r.scopeKey === scopeKey)) return null;
    // Freshness alone does not prove ownership: a blob already
    // referenced anywhere (e.g. a just-published public image whose
    // storage ID is visible in page URLs) must never be intent-bound
    // for attachment/replacement deletion by someone else.
    const refs = await storageReferenceCount(ctx, args.storageId, {
      excludeUploadIntents: true,
    });
    if (refs > 0) {
      throw new ConvexError({
        code: "VALIDATION",
        message: "File is already in use",
      });
    }
    await ctx.db.insert("uploadIntents", {
      storageId: args.storageId,
      scopeKey,
      formId: reg.formId,
      purpose: "registration",
      createdAt: Date.now(),
      expiresAt: Date.now() + UPLOAD_INTENT_TTL_MS,
    });
    return null;
  },
});

const mineValidator = v.object({
  code: v.string(),
  slug: v.string(),
  status: registrationStatusValidator,
  currentStepIndex: v.number(),
  totalStages: v.number(),
  stage: v.object({
    kind: v.union(v.literal("form"), v.literal("document"), v.literal("payment"), v.literal("complete")),
    formStepIndex: v.union(v.number(), v.null()),
  }),
  data: v.record(v.string(), registrationDataValueValidator),
  identity: v.object({
    name: v.string(),
    phone: v.optional(v.string()),
    studentNumber: v.optional(v.string()),
  }),
  paymentMethod: v.union(v.literal("online"), v.literal("offline"), v.null()),
  hasDocument: v.boolean(),
  hasPaymentProof: v.boolean(),
  documentUrl: v.union(v.string(), v.null()),
  paymentProofUrl: v.union(v.string(), v.null()),
  fileUrls: v.record(v.string(), v.string()),
  assignedClass: v.union(v.string(), v.null()),
  assignedGate: v.union(v.string(), v.null()),
  reviewerNote: v.union(v.string(), v.null()),
  aiAttempts: v.object({ document: v.number(), payment: v.number() }),
  latestAi: v.object({
    document: v.union(
      v.object({
        status: v.union(v.literal("passed"), v.literal("failed"), v.literal("error")),
        confidence: v.number(),
        issues: v.array(v.string()),
        createdAt: v.number(),
      }),
      v.null(),
    ),
    payment: v.union(
      v.object({
        status: v.union(v.literal("passed"), v.literal("failed"), v.literal("error")),
        confidence: v.number(),
        issues: v.array(v.string()),
        createdAt: v.number(),
      }),
      v.null(),
    ),
  }),
  expiresAt: v.union(v.number(), v.null()),
  remainingSec: v.union(v.number(), v.null()),
  createdAt: v.number(),
  completedAt: v.union(v.number(), v.null()),
});

export const getMine = query({
  args: { code: v.string(), claimToken: v.string() },
  returns: v.union(mineValidator, v.null()),
  handler: async (ctx, args) => {
    let reg: Doc<"registrations">;
    try {
      reg = await requireClaim(ctx, args.code, args.claimToken);
    } catch {
      return null;
    }
    const form = await ctx.db.get("forms", reg.formId);
    if (!form) return null;
    const stage = stageAt(form, reg.currentStepIndex) ?? { kind: "complete" as const };
    const fileUrls: Record<string, string> = {};
    for (const field of form.steps.flatMap((s) => s.fields)) {
      if (field.type !== "file") continue;
      const value = reg.data[field.key];
      if (typeof value === "string") {
        const url = await ctx.storage.getUrl(value as Id<"_storage">);
        if (url) fileUrls[field.key] = url;
      }
    }
    const remainingSec =
      reg.expiresAt !== undefined
        ? Math.max(0, Math.floor((reg.expiresAt - Date.now()) / 1000))
        : null;
    const aiRows = await ctx.db
      .query("aiVerifications")
      .withIndex("by_registration", (q) => q.eq("registrationId", reg._id))
      .order("desc")
      .take(20);
    const latestOf = (kind: "student_id" | "payment") => {
      const currentBlob =
        kind === "student_id" ? reg.documentStorageId : reg.paymentProofStorageId;
      const row = aiRows.find(
        (r) =>
          r.kind === kind &&
          !(r.issues.length === 1 && r.issues[0] === "stale verdict ignored") &&
          // A verdict for a replaced file is not the current file's verdict.
          (r.storageId === undefined || r.storageId === currentBlob),
      );
      return row
        ? {
            status: row.status,
            confidence: row.confidence,
            issues: row.issues,
            createdAt: row.createdAt,
          }
        : null;
    };
    return {
      code: reg.code,
      slug: form.slug,
      status: reg.status,
      currentStepIndex: reg.currentStepIndex,
      totalStages: totalStages(form),
      stage: {
        kind: stage.kind,
        formStepIndex: stage.kind === "form" ? stage.formStepIndex : null,
      },
      data: reg.data,
      identity: reg.identity,
      paymentMethod: reg.paymentMethod ?? null,
      hasDocument: Boolean(reg.documentStorageId),
      hasPaymentProof: Boolean(reg.paymentProofStorageId),
      documentUrl: reg.documentStorageId
        ? await ctx.storage.getUrl(reg.documentStorageId)
        : null,
      paymentProofUrl: reg.paymentProofStorageId
        ? await ctx.storage.getUrl(reg.paymentProofStorageId)
        : null,
      fileUrls,
      assignedClass: reg.assignedClass ?? null,
      assignedGate: reg.assignedGate ?? null,
      reviewerNote: reg.reviewerNote ?? null,
      aiAttempts: reg.aiAttempts,
      latestAi: {
        document: latestOf("student_id"),
        payment: latestOf("payment"),
      },
      expiresAt: reg.expiresAt ?? null,
      remainingSec,
      createdAt: reg.createdAt,
      completedAt: reg.completedAt ?? null,
    };
  },
});

export const checkStatus = mutation({
  args: { code: v.string() },
  returns: v.union(
    v.object({
      status: registrationStatusValidator,
      formTitle: localizedStringValidator,
    }),
    v.null(),
  ),
  handler: async (ctx, { code }) => {
    await consume(ctx, "checkStatus", await clientKey(ctx));
    const reg = await ctx.db
      .query("registrations")
      .withIndex("by_code", (q) => q.eq("code", code.trim().toUpperCase()))
      .unique();
    if (!reg) return null;
    const form = await ctx.db.get("forms", reg.formId);
    if (!form) return null;
    return { status: reg.status, formTitle: form.title };
  },
});

/** Shared restore-token minting (public self-service + admin share links). */
export async function mintRestoreTokenRow(
  ctx: MutationCtx,
  registrationId: Id<"registrations">,
  opts: { bypassCap?: boolean } = {},
): Promise<{ token: string; expiresAt: number }> {
  const now = Date.now();
  const existing = await ctx.db
    .query("restoreTokens")
    .withIndex("by_registration", (q) => q.eq("registrationId", registrationId))
    .take(500);
  // Prune expired rows so the active count stays accurate no matter how
  // many historical tokens a registration has accumulated.
  for (const tok of existing) {
    if (tok.expiresAt <= now) await ctx.db.delete(tok._id);
  }
  const active = existing.filter(
    (tok) => tok.usedAt === undefined && tok.expiresAt > now,
  );
  if (!opts.bypassCap && active.length >= 5) {
    throw new ConvexError({
      code: "VALIDATION",
      message: "Too many restore links for this registration",
    });
  }
  const token = newRawToken();
  const expiresAt = now + 30 * 24 * 60 * 60 * 1000;
  await ctx.db.insert("restoreTokens", {
    tokenHash: await hashToken(token),
    registrationId,
    expiresAt,
  });
  return { token, expiresAt };
}

export const mintRestoreToken = mutation({
  args: { code: v.string(), claimToken: v.string() },
  returns: v.object({ token: v.string(), expiresAt: v.number() }),
  handler: async (ctx, args) => {
    const reg = await requireClaim(ctx, args.code, args.claimToken);
    return await mintRestoreTokenRow(ctx, reg._id);
  },
});

export const redeemRestoreToken = mutation({
  args: { token: v.string() },
  returns: v.object({
    code: v.string(),
    claimToken: v.string(),
    slug: v.string(),
    claimCookie: v.string(),
  }),
  handler: async (ctx, { token }) => {
    const hash = await hashToken(token);
    const row = await ctx.db
      .query("restoreTokens")
      .withIndex("by_hash", (q) => q.eq("tokenHash", hash))
      .unique();
    // A token redeemed within the last 5 minutes may be redeemed again:
    // if the first response was lost in transit, the registrant would
    // otherwise be locked out with the claim already rotated.
    const graceReuse =
      row?.usedAt !== undefined && Date.now() - row.usedAt < 5 * 60 * 1000;
    if (!row || row.expiresAt < Date.now() || (row.usedAt !== undefined && !graceReuse)) {
      throw new ConvexError({
        code: "UNAUTHORIZED_CLAIM",
        message: "Restore link is invalid or expired",
      });
    }
    // First use stamps usedAt; grace re-redeems keep the original stamp
    // so the 5-minute window cannot be chained indefinitely.
    if (!graceReuse) {
      await ctx.db.patch(row._id, { usedAt: Date.now() });
    }
    const reg = await ctx.db.get("registrations", row.registrationId);
    if (!reg) throw new Error("Registration not found");
    const form = await ctx.db.get("forms", reg.formId);
    const claimToken = newRawToken();
    const newHash = await hashToken(claimToken);
    await ctx.db.patch(reg._id, { claimTokenHash: newHash });
    return {
      code: reg.code,
      claimToken,
      slug: form?.slug ?? "",
      claimCookie: await claimCookieValue(reg.code, claimToken, newHash),
    };
  },
});


/**
 * Resolve a registration from its signed claim cookie (set by the
 * Next.js route handler after start/redeem). Returns the raw claim
 * token only on HMAC match against the current claim hash.
 */
export const resolveClaimByCookie = query({
  args: { cookieValue: v.string() },
  returns: v.union(
    v.object({ code: v.string(), claimToken: v.string(), slug: v.string() }),
    v.null(),
  ),
  handler: async (ctx, { cookieValue }) => {
    const verified = await verifyClaimCookie(ctx, cookieValue);
    if (!verified) return null;
    const reg = await getRegistrationByCode(ctx, verified.code);
    if (!reg) return null;
    const form = await ctx.db.get("forms", reg.formId);
    return {
      code: verified.code,
      claimToken: verified.claimToken,
      slug: form?.slug ?? "",
    };
  },
});
