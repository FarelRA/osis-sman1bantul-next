import { ConvexError, v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import type { GenericQueryCtx } from "convex/server";
import { mutation, query } from "../_generated/server";
import type { DataModel, Doc, Id } from "../_generated/dataModel";
import { appendRegistrationEvent } from "../lib/audit";
import { storageReferenceCount } from "../lib/storage";
import { adjustCountedQuota, quotaDelta, reconcileFormQuota } from "../lib/formQuotaCounters";
import {
  requireFormAdminForForm,
  requireFormAdminOrSite,
  requireRole,
} from "../lib/authz";
import { hashToken, newRawToken, newRegistrationCode } from "../lib/claims";
import {
  normalizeValueForIndex,
  validateStepValues,
} from "../lib/formValidation";
import {
  countsTowardQuota,
  expiresAtForStage,
  isTerminalStatus,
  stageAt,
  totalStages,
} from "../lib/registrationMachine";
import { internal } from "../_generated/api";
import {
  identityFrom,
  mintRestoreTokenRow,
  rewriteValues,
} from "./public";
import {
  localizedStringValidator,
  registrationStatusValidator,
  type RegistrationStatus,
} from "../lib/validators";
import { verifyRegistration } from "./internal";

const rowValidator = v.object({
  _id: v.id("registrations"),
  code: v.string(),
  status: registrationStatusValidator,
  name: v.string(),
  phone: v.optional(v.string()),
  studentNumber: v.optional(v.string()),
  paymentMethod: v.union(v.literal("online"), v.literal("offline"), v.null()),
  assignedClass: v.union(v.string(), v.null()),
  assignedGate: v.union(v.string(), v.null()),
  hasDocument: v.boolean(),
  hasPaymentProof: v.boolean(),
  createdAt: v.number(),
  updatedAt: v.number(),
});

function toRow(r: Doc<"registrations">) {
  return {
    _id: r._id,
    code: r.code,
    status: r.status,
    name: r.identity.name,
    phone: r.identity.phone,
    studentNumber: r.identity.studentNumber,
    paymentMethod: r.paymentMethod ?? null,
    assignedClass: r.assignedClass ?? null,
    assignedGate: r.assignedGate ?? null,
    hasDocument: Boolean(r.documentStorageId),
    hasPaymentProof: Boolean(r.paymentProofStorageId),
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

/**
 * Registrations sharing a phone, student number, or email-typed field
 * value with another live registration. Name-only collisions are not
 * counted: common names produce noise, identity fields do not.
 */
function computeDuplicateIds(
  form: Doc<"forms">,
  regs: Array<Doc<"registrations">>,
): Set<string> {
  const fields = form.steps.flatMap((s) => s.fields);
  const keys = new Set<string>();
  for (const k of [
    form.settings.identityFieldKeys.phone,
    form.settings.identityFieldKeys.studentNumber,
  ]) {
    if (k) keys.add(k);
  }
  for (const f of fields) {
    if (f.type === "email" || f.type === "phone") keys.add(f.key);
  }
  const duplicateIds = new Set<string>();
  for (const key of keys) {
    const field = fields.find((f) => f.key === key);
    if (!field) continue;
    const groups = new Map<string, string[]>();
    for (const r of regs) {
      if (r.status === "rejected" || r.status === "expired" || r.status === "failed") continue;
      const raw = r.data[key];
      if (raw === undefined || raw === "") continue;
      const normalized = normalizeValueForIndex(field, raw as never);
      if (!normalized) continue;
      const list = groups.get(normalized) ?? [];
      list.push(String(r._id));
      groups.set(normalized, list);
    }
    for (const list of groups.values()) {
      if (list.length > 1) for (const id of list) duplicateIds.add(id);
    }
  }
  return duplicateIds;
}

const STATUS_RANK: Record<string, number> = {
  in_progress: 0,
  awaiting_document: 1,
  awaiting_payment_online: 2,
  awaiting_payment_offline: 3,
  pending_review: 4,
  verified: 5,
  rejected: 6,
  expired: 7,
  failed: 8,
};

/**
 * Collect every registration of a form via cursor pagination (no
 * silent 5000-row truncation). Bounded at 100 pages of 500 (50k rows),
 * far beyond school-event scale.
 */
async function collectAllFormRegistrations(
  ctx: GenericQueryCtx<DataModel>,
  formId: Id<"forms">,
): Promise<Array<Doc<"registrations">>> {
  const out: Array<Doc<"registrations">> = [];
  let cursor: string | null = null;
  for (let page = 0; page < 100; page += 1) {
    const result = await ctx.db
      .query("registrations")
      .withIndex("by_form_created", (q) => q.eq("formId", formId))
      .order("asc")
      .paginate({ numItems: 500, cursor });
    out.push(...result.page);
    cursor = result.continueCursor;
    if (result.isDone) break;
  }
  return out;
}

export const listRegistrations = query({
  args: {
    formId: v.id("forms"),
    status: v.optional(registrationStatusValidator),
    search: v.optional(v.string()),
    duplicatesOnly: v.optional(v.boolean()),
    sort: v.optional(
      v.union(
        v.literal("newest"),
        v.literal("oldest"),
        v.literal("name"),
        v.literal("name_desc"),
        v.literal("status"),
        v.literal("class"),
      ),
    ),
    paginationOpts: paginationOptsValidator,
  },
  returns: v.object({
    page: v.array(rowValidator),
    isDone: v.boolean(),
    continueCursor: v.string(),
  }),
  handler: async (ctx, { formId, status, search, sort, paginationOpts, duplicatesOnly }) => {
    await requireFormAdminForForm(ctx, formId);
    const form = await ctx.db.get("forms", formId);
    if (!form) return { page: [], isDone: true, continueCursor: "" };

    const sortMode = sort ?? "newest";
    const scanMode = Boolean(search?.trim()) || duplicatesOnly === true || sortMode !== "newest";
    if (scanMode) {
      let docs: Doc<"registrations">[] = [];
      const q = (search ?? "").trim().toLowerCase();
      if (q) {
        const matchedIds = new Set<string>();
        const codeHit = await ctx.db
          .query("registrations")
          .withIndex("by_form_code", (qq) =>
            qq.eq("formId", formId).eq("code", q.toUpperCase()),
          )
          .unique();
        if (codeHit) matchedIds.add(String(codeHit._id));
        const identityKeys = [
          form.settings.identityFieldKeys.name,
          form.settings.identityFieldKeys.phone,
          form.settings.identityFieldKeys.studentNumber,
        ].filter((k): k is string => Boolean(k));
        for (const key of identityKeys) {
          const field = form.steps.flatMap((s) => s.fields).find((f) => f.key === key);
          const normalizedPrefix = field
            ? normalizeValueForIndex(field, q)
            : q;
          // A phone search with no digits normalizes to an empty prefix,
          // which would match every row. Skip such keys entirely.
          if (!normalizedPrefix) continue;
          const rows = await ctx.db
            .query("registrationValues")
            .withIndex("by_form_field_value", (qq) =>
              qq
                .eq("formId", formId)
                .eq("fieldKey", key)
                .gte("normalizedValue", normalizedPrefix)
                .lt("normalizedValue", normalizedPrefix + "\ufffd"),
            )
            .take(200);
          for (const r of rows) matchedIds.add(String(r.registrationId));
        }
        // Substring fallback over code, identity, and every submitted
        // value, so middle-name words, partial codes, schools, and
        // emails all find their registration (bounded scan).
        const all = await collectAllFormRegistrations(ctx, formId);
        for (const reg of all) {
          if (matchedIds.has(String(reg._id))) continue;
          const dataText = Object.values(reg.data)
            .flatMap((v) => (Array.isArray(v) ? v : [v]))
            .map((v) => String(v ?? ""))
            .join(" ");
          const hay = `${reg.code} ${reg.identity.name} ${reg.identity.phone ?? ""} ${reg.identity.studentNumber ?? ""} ${dataText}`.toLowerCase();
          if (hay.includes(q)) matchedIds.add(String(reg._id));
        }
        for (const id of matchedIds) {
          const doc = await ctx.db.get("registrations", id as Id<"registrations">);
          if (doc && (!status || doc.status === status)) docs.push(doc);
        }
        if (duplicatesOnly) {
          const allRegs = await collectAllFormRegistrations(ctx, formId);
          const dupIds = computeDuplicateIds(form, allRegs);
          docs = docs.filter((d) => dupIds.has(String(d._id)));
        }
      } else {
        docs = await collectAllFormRegistrations(ctx, formId);
        if (status) docs = docs.filter((d) => d.status === status);
        if (duplicatesOnly) {
          const dupIds = computeDuplicateIds(form, docs);
          docs = docs.filter((d) => dupIds.has(String(d._id)));
        }
      }
      const byCreatedDesc = (a: Doc<"registrations">, b: Doc<"registrations">) =>
        b.createdAt - a.createdAt;
      docs.sort((a, b) => {
        if (sortMode === "oldest") return a.createdAt - b.createdAt;
        if (sortMode === "name") {
          return (
            a.identity.name.toLowerCase().localeCompare(b.identity.name.toLowerCase()) ||
            byCreatedDesc(a, b)
          );
        }
        if (sortMode === "name_desc") {
          return (
            b.identity.name.toLowerCase().localeCompare(a.identity.name.toLowerCase()) ||
            byCreatedDesc(a, b)
          );
        }
        if (sortMode === "status") {
          return (
            (STATUS_RANK[a.status] ?? 99) - (STATUS_RANK[b.status] ?? 99) ||
            byCreatedDesc(a, b)
          );
        }
        if (sortMode === "class") {
          const aBlank = a.assignedClass ? 0 : 1;
          const bBlank = b.assignedClass ? 0 : 1;
          return (
            aBlank - bBlank ||
            (a.assignedClass ?? "").localeCompare(b.assignedClass ?? "") ||
            (a.assignedGate ?? "").localeCompare(b.assignedGate ?? "") ||
            byCreatedDesc(a, b)
          );
        }
        return byCreatedDesc(a, b);
      });
      const start = paginationOpts.cursor
        ? Number(paginationOpts.cursor) || 0
        : 0;
      const slice = docs.slice(start, start + paginationOpts.numItems);
      const next = start + slice.length;
      return {
        page: slice.map(toRow),
        isDone: next >= docs.length,
        continueCursor: String(next),
      };
    }

    const base = status
      ? ctx.db
          .query("registrations")
          .withIndex("by_form_status", (q) =>
            q.eq("formId", formId).eq("status", status),
          )
          .order("desc")
      : ctx.db
          .query("registrations")
          .withIndex("by_form_created", (q) => q.eq("formId", formId))
          .order("desc");
    const result = await base.paginate(paginationOpts);
    return {
      page: result.page.map(toRow),
      isDone: result.isDone,
      continueCursor: result.continueCursor,
    };
  },
});

export const getRegistrationDetail = query({
  args: { registrationId: v.id("registrations") },
  returns: v.union(
    v.object({
      registration: v.object({
        _id: v.id("registrations"),
        code: v.string(),
        status: registrationStatusValidator,
        currentStepIndex: v.number(),
        identity: v.object({
          name: v.string(),
          phone: v.optional(v.string()),
          studentNumber: v.optional(v.string()),
        }),
        paymentMethod: v.union(v.literal("online"), v.literal("offline"), v.null()),
        assignedClass: v.union(v.string(), v.null()),
        assignedGate: v.union(v.string(), v.null()),
        reviewerNote: v.union(v.string(), v.null()),
        aiAttempts: v.object({ document: v.number(), payment: v.number() }),
        createdAt: v.number(),
        updatedAt: v.number(),
        completedAt: v.union(v.number(), v.null()),
      }),
      formTitle: localizedStringValidator,
      values: v.array(
        v.object({
          key: v.string(),
          label: localizedStringValidator,
          type: v.string(),
          value: v.union(
            v.string(),
            v.number(),
            v.boolean(),
            v.array(v.string()),
            v.null(),
          ),
          display: v.string(),
          fileUrl: v.union(v.string(), v.null()),
          options: v.array(
            v.object({ value: v.string(), label: localizedStringValidator }),
          ),
        }),
      ),
      documentUrl: v.union(v.string(), v.null()),
      paymentProofUrl: v.union(v.string(), v.null()),
      events: v.array(
        v.object({
          _id: v.id("registrationEvents"),
          type: v.string(),
          actorKind: v.string(),
          fromStatus: v.union(registrationStatusValidator, v.null()),
          toStatus: v.union(registrationStatusValidator, v.null()),
          detail: v.union(v.string(), v.null()),
          createdAt: v.number(),
        }),
      ),
      aiVerifications: v.array(
        v.object({
          _id: v.id("aiVerifications"),
          kind: v.string(),
          status: v.string(),
          confidence: v.number(),
          checks: v.record(v.string(), v.boolean()),
          detected: v.record(v.string(), v.union(v.string(), v.null())),
          issues: v.array(v.string()),
          model: v.string(),
          createdAt: v.number(),
        }),
      ),
    }),
    v.null(),
  ),
  handler: async (ctx, { registrationId }) => {
    await requireFormAdminOrSite(ctx);
    const reg = await ctx.db.get("registrations", registrationId);
    if (!reg) return null;
    await requireFormAdminForForm(ctx, reg.formId);
    const form = await ctx.db.get("forms", reg.formId);
    if (!form) return null;
    const values = [];
    for (const field of form.steps.flatMap((s) => s.fields)) {
      // Absent fields are included (value null) so admins can fill in
      // fields the registrant never submitted.
      const raw = reg.data[field.key];
      let fileUrl: string | null = null;
      if (field.type === "file" && typeof raw === "string") {
        fileUrl = await ctx.storage.getUrl(raw as Id<"_storage">);
      }
      values.push({
        key: field.key,
        label: field.label,
        type: field.type,
        value: raw ?? null,
        display: Array.isArray(raw) ? raw.join(", ") : String(raw ?? ""),
        fileUrl,
        options: field.options ?? [],
      });
    }
    const eventsDesc = await ctx.db
      .query("registrationEvents")
      .withIndex("by_registration", (q) => q.eq("registrationId", reg._id))
      .order("desc")
      .take(200);
    const events = [...eventsDesc].reverse();
    const ai = await ctx.db
      .query("aiVerifications")
      .withIndex("by_registration", (q) => q.eq("registrationId", reg._id))
      .order("desc")
      .take(20);
    return {
      registration: {
        _id: reg._id,
        code: reg.code,
        status: reg.status,
        currentStepIndex: reg.currentStepIndex,
        identity: reg.identity,
        paymentMethod: reg.paymentMethod ?? null,
        assignedClass: reg.assignedClass ?? null,
        assignedGate: reg.assignedGate ?? null,
        reviewerNote: reg.reviewerNote ?? null,
        aiAttempts: reg.aiAttempts,
        createdAt: reg.createdAt,
        updatedAt: reg.updatedAt,
        completedAt: reg.completedAt ?? null,
      },
      formTitle: form.title,
      values,
      documentUrl: reg.documentStorageId
        ? await ctx.storage.getUrl(reg.documentStorageId)
        : null,
      paymentProofUrl: reg.paymentProofStorageId
        ? await ctx.storage.getUrl(reg.paymentProofStorageId)
        : null,
      events: events.map((e) => ({
        _id: e._id,
        type: e.type,
        actorKind: e.actorKind,
        fromStatus: e.fromStatus ?? null,
        toStatus: e.toStatus ?? null,
        detail: e.detail ?? null,
        createdAt: e.createdAt,
      })),
      aiVerifications: ai.map((a) => ({
        _id: a._id,
        kind: a.kind,
        status: a.status,
        confidence: a.confidence,
        checks: a.checks,
        detected: a.detected,
        issues: a.issues,
        model: a.model,
        createdAt: a.createdAt,
      })),
    };
  },
});

async function loadForReview(ctx: Parameters<typeof requireFormAdminOrSite>[0], registrationId: Id<"registrations">) {
  const reg = await ctx.db.get("registrations", registrationId);
  if (!reg) throw new Error("Registration not found");
  const me = await requireFormAdminForForm(ctx, reg.formId);
  const form = await ctx.db.get("forms", reg.formId);
  if (!form) throw new Error("Form not found");
  return { me, reg, form };
}

export const approveRegistration = mutation({
  args: { registrationId: v.id("registrations") },
  returns: registrationStatusValidator,
  handler: async (ctx, { registrationId }) => {
    const { me, reg, form } = await loadForReview(ctx, registrationId);
    if (reg.status === "verified") return reg.status;
    if (isTerminalStatus(reg.status)) {
      throw new ConvexError({
        code: "VALIDATION",
        message: "Registration is closed and cannot be approved",
      });
    }
    await appendRegistrationEvent(ctx, reg, {
      type: "approved",
      actorKind: "admin",
      actorId: me._id,
      fromStatus: reg.status,
      toStatus: "verified",
    });
    await verifyRegistration(ctx, reg, form);
    const fresh = await ctx.db.get("registrations", registrationId);
    if (!fresh) throw new Error("Registration disappeared during approval");
    return fresh.status;
  },
});

export const rejectRegistration = mutation({
  args: { registrationId: v.id("registrations"), note: v.optional(v.string()) },
  returns: registrationStatusValidator,
  handler: async (ctx, { registrationId, note }) => {
    const { me, reg } = await loadForReview(ctx, registrationId);
    if (reg.status === "rejected") return reg.status;
    if (reg.status === "expired" || reg.status === "failed") {
      throw new ConvexError({
        code: "VALIDATION",
        message: "Registration is closed and cannot be rejected",
      });
    }
    if (countsTowardQuota(reg)) {
      await adjustCountedQuota(ctx, reg.formId, -1);
    }
    await ctx.db.patch(reg._id, {
      status: "rejected",
      reviewerNote: note,
      completedAt: Date.now(),
      expiresAt: undefined,
      expiryJobId: undefined,
      updatedAt: Date.now(),
    });
    await appendRegistrationEvent(ctx, reg, {
      type: "rejected",
      actorKind: "admin",
      actorId: me._id,
      fromStatus: reg.status,
      toStatus: "rejected",
      detail: note,
    });
    return "rejected" as RegistrationStatus;
  },
});

/**
 * Direct status correction (legacy inbox parity): an admin may reopen a
 * mistakenly rejected/expired registration or park one back into
 * in-progress. Verifying runs the normal assignment path.
 */
export const setRegistrationStatus = mutation({
  args: {
    registrationId: v.id("registrations"),
    status: registrationStatusValidator,
  },
  returns: registrationStatusValidator,
  handler: async (ctx, { registrationId, status }) => {
    const { me, reg, form } = await loadForReview(ctx, registrationId);
    if (reg.status === status) return reg.status;
    if (status === "verified") {
      await appendRegistrationEvent(ctx, reg, {
        type: "approved",
        actorKind: "admin",
        actorId: me._id,
        fromStatus: reg.status,
        toStatus: "verified",
        detail: "status set to verified by admin",
      });
      await verifyRegistration(ctx, reg, form);
      const fresh = await ctx.db.get("registrations", registrationId);
      return fresh?.status ?? ("verified" as const);
    }
    const terminal =
      status === "rejected" || status === "expired" || status === "failed";
    // Keep status and stage index in sync: reopening to in_progress
    // returns to the first form step; awaiting_* jumps to its stage;
    // pending_review sits at the complete stage. Without this the
    // wizard renders the wrong screen for the corrected status.
    let targetIndex = reg.currentStepIndex;
    if (status === "in_progress") {
      targetIndex = 0;
    } else {
      for (let i = 0; i < totalStages(form); i += 1) {
        const s = stageAt(form, i);
        const matches =
          (status === "awaiting_document" && s?.kind === "document") ||
          (status === "awaiting_payment_online" && s?.kind === "payment") ||
          (status === "awaiting_payment_offline" && s?.kind === "payment") ||
          (status === "pending_review" && s?.kind === "complete");
        if (matches) {
          targetIndex = i;
          break;
        }
      }
    }
    // Cancel any previously armed expiry timer; it is re-armed below
    // only for live stages.
    if (reg.expiryJobId) {
      await ctx.scheduler
        .cancel(reg.expiryJobId as unknown as Id<"_scheduled_functions">)
        .catch(() => undefined);
    }
    const patch: Record<string, unknown> = {
      status,
      currentStepIndex: targetIndex,
      // Reopening before the payment stage discards the stale proof and
      // method so the registrant starts payment cleanly.
      ...(status === "in_progress" || status === "awaiting_document"
        ? { paymentProofStorageId: undefined, paymentMethod: undefined }
        : {}),
      ...(status === "awaiting_payment_online"
        ? { paymentMethod: "online" as const }
        : status === "awaiting_payment_offline"
          ? { paymentMethod: "offline" as const }
          : {}),
      completedAt: terminal || status === "pending_review" ? Date.now() : undefined,
      updatedAt: Date.now(),
    };
    if (terminal || status === "pending_review") {
      patch.expiresAt = undefined;
      patch.expiryJobId = undefined;
    }
    const quotaBeforeRow = { ...reg };
    await ctx.db.patch(reg._id, patch);
    {
      const afterRow = {
        ...reg,
        status,
        currentStepIndex: targetIndex,
        data: reg.data,
        step0Submitted: reg.step0Submitted,
      };
      const delta = quotaDelta(quotaBeforeRow, afterRow);
      if (delta !== 0) await adjustCountedQuota(ctx, reg.formId, delta);
    }
    if (!terminal && status !== "pending_review") {
      const expiresAt = expiresAtForStage(form, targetIndex, Date.now());
      if (!expiresAt) {
        patch.expiresAt = undefined;
        patch.expiryJobId = undefined;
      }
      if (expiresAt) {
        const jobId = await ctx.scheduler.runAfter(
          Math.max(0, expiresAt - Date.now()),
          internal.registrations.internal.expireRegistration,
          { registrationId },
        );
        await ctx.db.patch(reg._id, { expiresAt, expiryJobId: String(jobId) });
      }
    }
    await appendRegistrationEvent(ctx, reg, {
      type: "status_changed",
      actorKind: "admin",
      actorId: me._id,
      fromStatus: reg.status,
      toStatus: status,
      detail: `status set to ${status} by admin`,
    });
    return status;
  },
});

export const setAssignment = mutation({
  args: {
    registrationId: v.id("registrations"),
    assignedClass: v.union(v.string(), v.null()),
    assignedGate: v.union(v.string(), v.null()),
  },
  returns: v.null(),
  handler: async (ctx, { registrationId, assignedClass, assignedGate }) => {
    const { me, reg } = await loadForReview(ctx, registrationId);
    await ctx.db.patch(reg._id, {
      assignedClass: assignedClass ?? undefined,
      assignedGate: assignedGate ?? undefined,
      updatedAt: Date.now(),
    });
    await appendRegistrationEvent(ctx, reg, {
      type: "assigned",
      actorKind: "admin",
      actorId: me._id,
      detail: [
          assignedClass ? `class=${assignedClass}` : null,
          assignedGate ? `gate=${assignedGate}` : null,
        ]
          .filter(Boolean)
          .join(" "),
    });
    return null;
  },
});

export const deleteRegistration = mutation({
  args: { registrationId: v.id("registrations") },
  returns: v.null(),
  handler: async (ctx, { registrationId }) => {
    await requireRole(ctx, ["site_admin"]);
    const reg = await ctx.db.get("registrations", registrationId);
    if (!reg) return null;
    if (countsTowardQuota(reg)) {
      await adjustCountedQuota(ctx, reg.formId, -1);
    }
    const values = await ctx.db
      .query("registrationValues")
      .withIndex("by_registration", (q) => q.eq("registrationId", reg._id))
      .collect();
    for (const r of values) await ctx.db.delete(r._id);
    const events = await ctx.db
      .query("registrationEvents")
      .withIndex("by_registration", (q) => q.eq("registrationId", reg._id))
      .collect();
    for (const e of events) await ctx.db.delete(e._id);
    const ai = await ctx.db
      .query("aiVerifications")
      .withIndex("by_registration", (q) => q.eq("registrationId", reg._id))
      .collect();
    for (const a of ai) await ctx.db.delete(a._id);
    const tokens = await ctx.db
      .query("restoreTokens")
      .withIndex("by_registration", (q) => q.eq("registrationId", reg._id))
      .collect();
    for (const tok of tokens) {
      await ctx.db.delete(tok._id);
    }
    const opEvents = await ctx.db
      .query("operatorEvents")
      .withIndex("by_registration", (q) => q.eq("registrationId", reg._id))
      .collect();
    for (const ev of opEvents) await ctx.db.delete(ev._id);
    const intents = await ctx.db
      .query("uploadIntents")
      .withIndex("by_scope", (q) => q.eq("scopeKey", `reg:${reg._id}`))
      .collect();
    for (const intent of intents) await ctx.db.delete(intent._id);
    const blobIds = new Set<string>();
    if (reg.documentStorageId) blobIds.add(reg.documentStorageId);
    if (reg.paymentProofStorageId) blobIds.add(reg.paymentProofStorageId);
    const form = await ctx.db.get("forms", reg.formId);
    if (form) {
      for (const field of form.steps.flatMap((s) => s.fields)) {
        if (field.type !== "file") continue;
        const value = reg.data[field.key];
        if (typeof value === "string" && value !== "") blobIds.add(value);
      }
    }
    for (const storageId of blobIds) {
      // Delete only when this registration is the blob's sole
      // referencer (excluding upload intents, which die with the row).
      const refs = await storageReferenceCount(ctx, storageId as Id<"_storage">, {
        excludeUploadIntents: true,
      });
      const occurrences = [...blobIds].filter((id) => id === storageId).length;
      if (refs <= occurrences) {
        await ctx.storage
          .delete(storageId as never)
          .catch((e) => console.error("Failed to delete registration file", e));
      }
    }
    await ctx.db.delete(reg._id);
    return null;
  },
});

export const exportRows = query({
  args: {
    formId: v.id("forms"),
    status: v.optional(registrationStatusValidator),
  },
  returns: v.object({
    headers: v.array(v.string()),
    rows: v.array(v.array(v.string())),
    truncated: v.boolean(),
  }),
  handler: async (ctx, { formId, status }) => {
    await requireFormAdminForForm(ctx, formId);
    const form = await ctx.db.get("forms", formId);
    if (!form) return { headers: [], rows: [], truncated: false };
    const fields = form.steps.flatMap((s) => s.fields);
    const headers = [
      "code", "status", "created_at", "current_step", "payment_method",
      "assigned_class", "assigned_gate",
      ...fields.map((f) => f.key),
      "document_url",
      "payment_proof_url",
      "ai_document_status", "ai_document_confidence", "ai_document_issues", "ai_document_detected",
      "ai_payment_status", "ai_payment_confidence", "ai_payment_issues", "ai_payment_detected",
      "status_history",
    ];
    const regs = status
      ? await ctx.db
          .query("registrations")
          .withIndex("by_form_status", (q) =>
            q.eq("formId", formId).eq("status", status),
          )
          .order("asc")
          .take(5000)
      : await ctx.db
          .query("registrations")
          .withIndex("by_form_created", (q) => q.eq("formId", formId))
          .order("asc")
          .take(5000);
    const rows: string[][] = [];
    for (const r of regs) {
      const fieldCells: string[] = [];
      for (const f of fields) {
        const v = r.data[f.key];
        if (v === undefined) {
          fieldCells.push("");
        } else if (f.type === "file" && typeof v === "string" && v !== "") {
          fieldCells.push((await ctx.storage.getUrl(v as Id<"_storage">)) ?? "");
        } else {
          fieldCells.push(Array.isArray(v) ? v.join("; ") : String(v));
        }
      }
      const aiRows = await ctx.db
        .query("aiVerifications")
        .withIndex("by_registration", (q) => q.eq("registrationId", r._id))
        .order("desc")
        .take(20);
      const latestAi = (kind: "student_id" | "payment") =>
        aiRows.find(
          (a) =>
            a.kind === kind &&
            !(a.issues.length === 1 && a.issues[0] === "stale verdict ignored"),
        );
      const doc = latestAi("student_id");
      const pay = latestAi("payment");
      const events = await ctx.db
        .query("registrationEvents")
        .withIndex("by_registration", (q) => q.eq("registrationId", r._id))
        .order("asc")
        .take(100);
      rows.push([
        r.code,
        r.status,
        new Date(r.createdAt).toISOString(),
        String(r.currentStepIndex),
        r.paymentMethod ?? "",
        r.assignedClass ?? "",
        r.assignedGate ?? "",
        ...fieldCells,
        r.documentStorageId
          ? ((await ctx.storage.getUrl(r.documentStorageId)) ?? "")
          : "",
        r.paymentProofStorageId
          ? ((await ctx.storage.getUrl(r.paymentProofStorageId)) ?? "")
          : "",
        doc?.status ?? "",
        doc ? String(doc.confidence) : "",
        doc?.issues.join("; ") ?? "",
        doc
          ? Object.entries(doc.detected)
              .map(([k, v]) => `${k}=${v ?? ""}`)
              .join("; ")
          : "",
        pay?.status ?? "",
        pay ? String(pay.confidence) : "",
        pay?.issues.join("; ") ?? "",
        pay
          ? Object.entries(pay.detected)
              .map(([k, v]) => `${k}=${v ?? ""}`)
              .join("; ")
          : "",
        events.map((e) => `${e.type}@${new Date(e.createdAt).toISOString()}`).join("; "),
      ]);
    }
    return { headers, rows, truncated: regs.length >= 5000 };
  },
});

/** Admin-minted restore/share link for a stuck registrant. */
export const mintShareLink = mutation({
  args: { registrationId: v.id("registrations") },
  returns: v.object({ token: v.string(), expiresAt: v.number() }),
  handler: async (ctx, { registrationId }) => {
    await requireFormAdminOrSite(ctx);
    const reg = await ctx.db.get("registrations", registrationId);
    if (!reg) throw new Error("Registration not found");
    await requireFormAdminForForm(ctx, reg.formId);
    const out = await mintRestoreTokenRow(ctx, registrationId, { bypassCap: true });
    await appendRegistrationEvent(ctx, reg, {
      type: "note",
      actorKind: "admin",
      detail: "restore link minted by admin",
    });
    return out;
  },
});

const editableValueValidator = v.union(
  v.string(),
  v.number(),
  v.boolean(),
  v.array(v.string()),
);

/**
 * Admin correction of submitted values. File fields are not editable
 * here (document/proof uploads go through the public wizard). Only the
 * submitted fields are revalidated, so in-progress records can be fixed
 * before later steps exist; clearing an optional field deletes it.
 * Uniqueness is intentionally not rechecked because an admin edit is an
 * explicit override.
 */
export const editRegistrationValues = mutation({
  args: {
    registrationId: v.id("registrations"),
    values: v.record(v.string(), editableValueValidator),
  },
  returns: v.null(),
  handler: async (ctx, { registrationId, values }) => {
    const { me, reg, form } = await loadForReview(ctx, registrationId);
    const fields = form.steps.flatMap((s) => s.fields);
    for (const key of Object.keys(values)) {
      const field = fields.find((f) => f.key === key);
      if (!field) throw new Error(`Unknown field: ${key}`);
      if (field.type === "file") {
        throw new Error(`File field cannot be edited here: ${key}`);
      }
    }
    // Validate only what the admin submitted (format checks), so fixing
    // one typo on an in-progress registration is not blocked by required
    // fields of steps the registrant has not reached yet. Explicitly
    // clearing a field deletes it; clearing a required field is an error.
    const merged: Record<string, unknown> = { ...reg.data };
    for (const [key, value] of Object.entries(values)) {
      if (value === "") delete merged[key];
      else merged[key] = value;
    }
    const fieldErrors: Record<string, string> = {};
    const normalized: Record<string, unknown> = { ...reg.data };
    for (const key of Object.keys(values)) {
      const submitted = values[key];
      if (
        submitted === "" ||
        (Array.isArray(submitted) && submitted.length === 0)
      ) {
        delete normalized[key];
      }
    }
    for (const step of form.steps) {
      const result = validateStepValues(
        step.fields,
        merged as Record<string, never>,
        { partial: true },
      );
      for (const [key, err] of Object.entries(result.errors)) {
        if (key in values) fieldErrors[key] = err;
      }
      for (const [key, val] of Object.entries(result.normalized)) {
        if (key in values) normalized[key] = val;
      }
    }
    for (const key of Object.keys(values)) {
      const field = fields.find((f) => f.key === key);
      if (field?.required && values[key] === "") fieldErrors[key] = "required";
    }
    if (Object.keys(fieldErrors).length > 0) {
      throw new ConvexError({
        code: "VALIDATION",
        message: "validation failed",
        data: { fieldErrors },
      });
    }
    const identity = identityFrom(form, normalized, reg.identity);
    await ctx.db.patch(reg._id, {
      data: normalized as never,
      identity,
      updatedAt: Date.now(),
    });
    await rewriteValues(ctx, reg, form, normalized);
    const fresh = await ctx.db.get("registrations", reg._id);
    if (fresh) {
      await appendRegistrationEvent(ctx, fresh, {
        type: "note",
        actorKind: "admin",
        actorId: me._id,
        detail: "values edited by admin",
      });
    }
    return null;
  },
});

/**
 * Manual registration entry by an admin (walk-ins, phone registrations).
 * Partial walk-in data is accepted (file fields stay empty until the
 * registrant completes them via share link); verified entries require
 * full required validation. Quota is an explicit admin override by
 * design, uniqueness is enforced. The generated claim token is
 * discarded; recovery happens through an admin-minted share link.
 */
export const addRegistration = mutation({
  args: {
    formId: v.id("forms"),
    values: v.record(v.string(), editableValueValidator),
    verified: v.optional(v.boolean()),
  },
  returns: v.object({ registrationId: v.id("registrations"), code: v.string() }),
  handler: async (ctx, { formId, values, verified }) => {
    const admin = await requireFormAdminForForm(ctx, formId);
    const form = await ctx.db.get("forms", formId);
    if (!form) throw new Error("Form not found");
    const fields = form.steps.flatMap((s) => s.fields);
    for (const key of Object.keys(values)) {
      const field = fields.find((f) => f.key === key);
      if (!field) throw new Error(`Unknown field: ${key}`);
      if (field.type === "file") {
        throw new Error(`File field cannot be set here: ${key}`);
      }
    }
    if (form.status === "archived") {
      throw new Error("Form is archived");
    }
    // Walk-in partial data is allowed: format-check what was provided
    // without requiring later steps or file uploads (the registrant can
    // complete those later through a share link). A verified manual
    // entry must instead pass full required validation (file fields
    // exempt, since admins cannot set them here).
    const fieldErrors: Record<string, string> = {};
    const normalized: Record<string, unknown> = {};
    for (const step of form.steps) {
      const result = validateStepValues(
        step.fields,
        values as Record<string, never>,
        { partial: !verified },
      );
      Object.assign(fieldErrors, result.errors);
      Object.assign(normalized, result.normalized);
    }
    if (verified) {
      for (const key of Object.keys(fieldErrors)) {
        const field = fields.find((f) => f.key === key);
        if (field?.type === "file") delete fieldErrors[key];
      }
      const nameKey = form.settings.identityFieldKeys.name;
      if (nameKey && !(typeof normalized[nameKey] === "string" && normalized[nameKey] !== "")) {
        fieldErrors[nameKey] = "required";
      }
    }
    if (Object.keys(fieldErrors).length > 0) {
      throw new ConvexError({
        code: "VALIDATION",
        message: "validation failed",
        data: { fieldErrors },
      });
    }
    // Uniqueness is enforced for manual entry (unlike edits): a clash
    // means the person probably already registered.
    for (const key of form.settings.uniqueFieldKeys) {
      const raw = normalized[key];
      if (raw === undefined || raw === "") continue;
      const field = fields.find((f) => f.key === key);
      if (!field) continue;
      const needle = normalizeValueForIndex(field, raw as never);
      const hits = await ctx.db
        .query("registrationValues")
        .withIndex("by_form_field_value", (q) =>
          q.eq("formId", formId).eq("fieldKey", key).eq("normalizedValue", needle),
        )
        .take(50);
      for (const hit of hits) {
        const other = await ctx.db.get("registrations", hit.registrationId);
        if (
          other &&
          other.status !== "rejected" &&
          other.status !== "expired" &&
          other.status !== "failed"
        ) {
          throw new ConvexError({
            code: "VALIDATION",
            message: "validation failed",
            data: { fieldErrors: { [key]: "duplicate" } },
          });
        }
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
    const now = Date.now();
    // Unverified manual rows carry the normal step-0 expiry so a
    // never-completed walk-in cannot squat quota forever.
    const manualExpiresAt = verified
      ? undefined
      : expiresAtForStage(form, 0, now) || undefined;
    const registrationId = await ctx.db.insert("registrations", {
      formId,
      code,
      claimTokenHash: await hashToken(newRawToken()),
      // Manual rows arrive with data already present; mark step 0 as
      // submitted only for verified entries so partial drafts stay
      // quota-free like wizard autosave drafts.
      step0Submitted: verified ? true : false,
      status: "in_progress",
      currentStepIndex: 0,
      data: normalized as never,
      identity: identityFrom(form, normalized, { name: "" }),
      aiAttempts: { document: 0, payment: 0 },
      expiresAt: manualExpiresAt,
      createdAt: now,
      updatedAt: now,
    });
    if (manualExpiresAt) {
      const jobId = await ctx.scheduler.runAfter(
        Math.max(0, manualExpiresAt - now),
        internal.registrations.internal.expireRegistration,
        { registrationId },
      );
      await ctx.db.patch(registrationId, { expiryJobId: String(jobId) });
    }
    const reg = await ctx.db.get("registrations", registrationId);
    if (!reg) throw new Error("Registration vanished");
    if (countsTowardQuota(reg)) {
      await adjustCountedQuota(ctx, formId, 1);
    }
    await rewriteValues(ctx, reg, form, normalized);
    await appendRegistrationEvent(ctx, reg, {
      type: "created",
      actorKind: "admin",
      actorId: admin._id,
      toStatus: "in_progress",
      detail:
        form.quota > 0
          ? "created manually by admin (quota override)"
          : "created manually by admin",
    });
    if (verified) {
      const fresh = await ctx.db.get("registrations", registrationId);
      if (fresh) await verifyRegistration(ctx, fresh, form);
    }
    return { registrationId, code };
  },
});

/** Status counts plus duplicate detection across identity-ish fields. */
export const getInboxStats = query({
  args: { formId: v.id("forms") },
  returns: v.object({
    total: v.number(),
    byStatus: v.record(v.string(), v.number()),
    duplicates: v.number(),
  }),
  handler: async (ctx, { formId }) => {
    await requireFormAdminForForm(ctx, formId);
    const form = await ctx.db.get("forms", formId);
    if (!form) return { total: 0, byStatus: {}, duplicates: 0 };
    const regs = await collectAllFormRegistrations(ctx, formId);
    const byStatus: Record<string, number> = {};
    for (const r of regs) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;

    const duplicateIds = computeDuplicateIds(form, regs);
    return { total: regs.length, byStatus, duplicates: duplicateIds.size };
  },
});

/** Rebuild a form's quota counter from registrations (site admin). */
export const reconcileQuota = mutation({
  args: { formId: v.id("forms") },
  returns: v.number(),
  handler: async (ctx, { formId }) => {
    await requireRole(ctx, ["site_admin"]);
    return await reconcileFormQuota(ctx, formId);
  },
});
