import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { requireFormAdminOrSite, requireRole } from "../lib/authz";
import { countsTowardQuota } from "../lib/registrationMachine";
import { validateFormDefinition } from "../lib/formValidation";
import {
  formSettingsValidator,
  localizedStringValidator,
  stepDefValidator,
} from "../lib/validators";

const formDoc = v.object({
  _id: v.id("forms"),
  _creationTime: v.number(),
  slug: v.string(),
  title: localizedStringValidator,
  description: v.optional(localizedStringValidator),
  status: v.union(v.literal("active"), v.literal("paused"), v.literal("archived")),
  quota: v.number(),
  opensAt: v.optional(v.number()),
  closesAt: v.optional(v.number()),
  context: v.optional(
    v.object({
      kind: v.union(v.literal("event"), v.literal("organization"), v.literal("standalone")),
      refId: v.optional(v.string()),
    }),
  ),
  steps: v.array(stepDefValidator),
  settings: formSettingsValidator,
  createdBy: v.id("users"),
  createdAt: v.number(),
  updatedAt: v.number(),
  registrationCount: v.number(),
});

/** Admin list with live registration counts (quota-counting statuses only). */
export const listForms = query({
  args: {},
  returns: v.array(formDoc),
  handler: async (ctx) => {
    await requireFormAdminOrSite(ctx);
    const forms = await ctx.db.query("forms").order("desc").take(200);
    const out = [];
    for (const f of forms) {
      const regs = await ctx.db
        .query("registrations")
        .withIndex("by_form_status", (q) => q.eq("formId", f._id))
        .take(5000);
      out.push({
        ...f,
        registrationCount: regs.filter((r) => countsTowardQuota(r.status)).length,
      });
    }
    return out;
  },
});

export const getFormAdmin = query({
  args: { id: v.id("forms") },
  returns: v.union(formDoc, v.null()),
  handler: async (ctx, { id }) => {
    await requireFormAdminOrSite(ctx);
    const f = await ctx.db.get("forms", id);
    if (!f) return null;
    const regs = await ctx.db
      .query("registrations")
      .withIndex("by_form_status", (q) => q.eq("formId", f._id))
      .take(5000);
    return {
      ...f,
      registrationCount: regs.filter((r) => countsTowardQuota(r.status)).length,
    };
  },
});

const publicForm = v.object({
  slug: v.string(),
  title: localizedStringValidator,
  description: v.optional(localizedStringValidator),
  steps: v.array(stepDefValidator),
  quota: v.number(),
  isOpen: v.boolean(),
  closedReason: v.union(v.literal("not_found"), v.literal("paused"), v.literal("window"), v.literal("full"), v.null()),
  documentVerification: v.union(
    v.object({ title: localizedStringValidator, timeoutSec: v.number() }),
    v.null(),
  ),
  payment: v.union(
    v.object({
      feeIDR: v.number(),
      onlineEnabled: v.boolean(),
      offlineEnabled: v.boolean(),
      accounts: v.array(
        v.object({
          bankName: v.string(),
          accountNumber: v.string(),
          accountHolder: v.string(),
        }),
      ),
      offline: v.union(
        v.object({ location: v.string(), hours: v.string(), deadline: v.number() }),
        v.null(),
      ),
      timeoutSec: v.number(),
      whatsappGroupLink: v.union(v.string(), v.null()),
      completionMessage: localizedStringValidator,
      eventPdfUrl: v.union(v.string(), v.null()),
    }),
    v.null(),
  ),
  hasAssignment: v.boolean(),
});

/** Public projection for the wizard. Internal ids, keys, and admin settings are stripped. */
export const getPublicForm = query({
  args: { slug: v.string() },
  returns: v.union(publicForm, v.null()),
  handler: async (ctx, { slug }) => {
    const form = await ctx.db
      .query("forms")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (!form || form.status === "archived") return null;
    const now = Date.now();
    let closedReason: "paused" | "window" | "full" | null = null;
    if (form.status === "paused") closedReason = "paused";
    else if (
      (form.opensAt !== undefined && now < form.opensAt) ||
      (form.closesAt !== undefined && now > form.closesAt)
    ) {
      closedReason = "window";
    } else if (form.quota > 0) {
      const regs = await ctx.db
        .query("registrations")
        .withIndex("by_form_status", (q) => q.eq("formId", form._id))
        .take(5000);
      const count = regs.filter((r) => countsTowardQuota(r.status)).length;
      if (count >= form.quota) closedReason = "full";
    }
    const s = form.settings;
    return {
      slug: form.slug,
      title: form.title,
      description: form.description,
      steps: form.steps,
      quota: form.quota,
      isOpen: closedReason === null,
      closedReason,
      documentVerification: s.documentVerification
        ? { title: s.documentVerification.title, timeoutSec: s.documentVerification.timeoutSec }
        : null,
      payment: s.payment
        ? {
            feeIDR: s.payment.feeIDR,
            onlineEnabled: s.payment.onlineEnabled,
            offlineEnabled: s.payment.offlineEnabled,
            accounts: s.payment.accounts,
            offline: s.payment.offline ?? null,
            timeoutSec: s.payment.timeoutSec,
            whatsappGroupLink: s.payment.whatsappGroupLink ?? null,
            completionMessage: s.payment.completionMessage,
            eventPdfUrl: s.payment.eventPdfStorageId
              ? await ctx.storage.getUrl(s.payment.eventPdfStorageId)
              : null,
          }
        : null,
      hasAssignment: Boolean(s.assignment),
    };
  },
});

const formInput = v.object({
  slug: v.string(),
  title: localizedStringValidator,
  description: v.optional(localizedStringValidator),
  status: v.union(v.literal("active"), v.literal("paused"), v.literal("archived")),
  quota: v.number(),
  opensAt: v.optional(v.number()),
  closesAt: v.optional(v.number()),
  context: v.optional(
    v.object({
      kind: v.union(v.literal("event"), v.literal("organization"), v.literal("standalone")),
      refId: v.optional(v.string()),
    }),
  ),
  steps: v.array(stepDefValidator),
  settings: formSettingsValidator,
});

export const upsertForm = mutation({
  args: { id: v.optional(v.id("forms")), form: formInput },
  returns: v.id("forms"),
  handler: async (ctx, { id, form }) => {
    const me = await requireFormAdminOrSite(ctx);
    const errors = validateFormDefinition(form);
    if (errors.length > 0) throw new Error(errors.join("; "));
    const clash = await ctx.db
      .query("forms")
      .withIndex("by_slug", (q) => q.eq("slug", form.slug))
      .unique();
    if (clash && clash._id !== id) throw new Error("slug already in use");

    const now = Date.now();
    if (id) {
      await ctx.db.patch(id, { ...form, updatedAt: now });
      return id;
    }
    return await ctx.db.insert("forms", {
      ...form,
      createdBy: me._id,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const setFormStatus = mutation({
  args: {
    id: v.id("forms"),
    status: v.union(v.literal("active"), v.literal("paused"), v.literal("archived")),
  },
  returns: v.null(),
  handler: async (ctx, { id, status }) => {
    await requireFormAdminOrSite(ctx);
    await ctx.db.patch(id, { status, updatedAt: Date.now() });
    return null;
  },
});

/** Hard delete with cascade (site_admin only). Prefer archiving via status. */
export const removeForm = mutation({
  args: { id: v.id("forms") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    await requireRole(ctx, ["site_admin"]);
    const regs = await ctx.db
      .query("registrations")
      .withIndex("by_form_code", (q) => q.eq("formId", id))
      .take(5000);
    for (const reg of regs) {
      const values = await ctx.db
        .query("registrationValues")
        .withIndex("by_registration", (q) => q.eq("registrationId", reg._id))
        .collect();
      for (const vrow of values) await ctx.db.delete(vrow._id);
      const events = await ctx.db
        .query("registrationEvents")
        .withIndex("by_registration", (q) => q.eq("registrationId", reg._id))
        .collect();
      for (const e of events) await ctx.db.delete(e._id);
      const tokens = await ctx.db
        .query("restoreTokens")
        .withIndex("by_hash")
        .take(5000);
      for (const tok of tokens) {
        if (tok.registrationId === reg._id) await ctx.db.delete(tok._id);
      }
      if (reg.documentStorageId) await ctx.storage.delete(reg.documentStorageId);
      if (reg.paymentProofStorageId) await ctx.storage.delete(reg.paymentProofStorageId);
      await ctx.db.delete(reg._id);
    }
    const staff = await ctx.db
      .query("formStaff")
      .withIndex("by_form_user", (q) => q.eq("formId", id))
      .collect();
    for (const s of staff) await ctx.db.delete(s._id);
    await ctx.db.delete(id);
    return null;
  },
});

export type PublicForm = Doc<"forms">;
export type { Id };
