import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { mutation, query } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { appendRegistrationEvent } from "../lib/audit";
import { requireFormAdminOrSite, requireRole } from "../lib/authz";
import { normalizeValueForIndex } from "../lib/formValidation";
import { isTerminalStatus } from "../lib/registrationMachine";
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

export const listRegistrations = query({
  args: {
    formId: v.id("forms"),
    status: v.optional(registrationStatusValidator),
    search: v.optional(v.string()),
    paginationOpts: paginationOptsValidator,
  },
  returns: v.object({
    page: v.array(rowValidator),
    isDone: v.boolean(),
    continueCursor: v.string(),
  }),
  handler: async (ctx, { formId, status, search, paginationOpts }) => {
    await requireFormAdminOrSite(ctx);
    const form = await ctx.db.get("forms", formId);
    if (!form) return { page: [], isDone: true, continueCursor: "" };

    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      const matchedIds = new Set<string>();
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
      const docs: Doc<"registrations">[] = [];
      for (const id of matchedIds) {
        const doc = await ctx.db.get("registrations", id as Id<"registrations">);
        if (doc && (!status || doc.status === status)) docs.push(doc);
      }
      docs.sort((a, b) => b.createdAt - a.createdAt);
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
          display: v.string(),
          fileUrl: v.union(v.string(), v.null()),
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
    const form = await ctx.db.get("forms", reg.formId);
    if (!form) return null;
    const values = [];
    for (const field of form.steps.flatMap((s) => s.fields)) {
      const raw = reg.data[field.key];
      if (raw === undefined) continue;
      let fileUrl: string | null = null;
      if (field.type === "file" && typeof raw === "string") {
        fileUrl = await ctx.storage.getUrl(raw as Id<"_storage">);
      }
      values.push({
        key: field.key,
        label: field.label,
        display: Array.isArray(raw) ? raw.join(", ") : String(raw),
        fileUrl,
      });
    }
    const events = await ctx.db
      .query("registrationEvents")
      .withIndex("by_registration", (q) => q.eq("registrationId", reg._id))
      .order("asc")
      .take(200);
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
  const me = await requireFormAdminOrSite(ctx);
  const reg = await ctx.db.get("registrations", registrationId);
  if (!reg) throw new Error("Registration not found");
  const form = await ctx.db.get("forms", reg.formId);
  if (!form) throw new Error("Form not found");
  return { me, reg, form };
}

export const approveRegistration = mutation({
  args: { registrationId: v.id("registrations") },
  returns: registrationStatusValidator,
  handler: async (ctx, { registrationId }) => {
    const { me, reg, form } = await loadForReview(ctx, registrationId);
    if (isTerminalStatus(reg.status)) return reg.status;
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
    if (isTerminalStatus(reg.status) && reg.status !== "verified") return reg.status;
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
      await ctx.storage
        .delete(storageId as never)
        .catch((e) => console.error("Failed to delete registration file", e));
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
  }),
  handler: async (ctx, { formId, status }) => {
    await requireFormAdminOrSite(ctx);
    const form = await ctx.db.get("forms", formId);
    if (!form) return { headers: [], rows: [] };
    const fields = form.steps.flatMap((s) => s.fields);
    const headers = [
      "code", "status", "created_at", "payment_method",
      "assigned_class", "assigned_gate",
      ...fields.map((f) => f.key),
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
    const rows = regs.map((r) => [
      r.code,
      r.status,
      new Date(r.createdAt).toISOString(),
      r.paymentMethod ?? "",
      r.assignedClass ?? "",
      r.assignedGate ?? "",
      ...fields.map((f) => {
        const v = r.data[f.key];
        if (v === undefined) return "";
        return Array.isArray(v) ? v.join("; ") : String(v);
      }),
    ]);
    return { headers, rows };
  },
});
