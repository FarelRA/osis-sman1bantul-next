import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import type { DataModel, Id } from "../_generated/dataModel";
import { requireFormAdminOrSite } from "../lib/authz";
import { countForQuota } from "../lib/assignment";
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
      out.push({
        ...f,
        registrationCount: await countForQuota(ctx, f._id),
      });
    }
    return out;
  },
});

const publicForm = v.object({
  slug: v.string(),
  title: localizedStringValidator,
  description: v.optional(localizedStringValidator),
  steps: v.array(stepDefValidator),
  quota: v.number(),
  isOpen: v.boolean(),
  closedReason: v.union(v.literal("paused"), v.literal("window"), v.literal("full"), v.null()),
  documentVerification: v.union(
    v.object({
      title: localizedStringValidator,
      timeoutSec: v.number(),
      aiVerify: v.boolean(),
      maxAttempts: v.number(),
    }),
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
      aiVerify: v.boolean(),
      maxAttempts: v.number(),
      whatsappGroupLink: v.union(v.string(), v.null()),
      completionMessage: localizedStringValidator,
      eventPdfUrl: v.union(v.string(), v.null()),
    }),
    v.null(),
  ),
  hasAssignment: v.boolean(),
  completionMessage: v.union(localizedStringValidator, v.null()),
  whatsappGroupLink: v.union(v.string(), v.null()),
  eventPdfUrl: v.union(v.string(), v.null()),
});

/**
 * Public projection for the wizard. Admin-only settings are stripped
 * (unique/identity keys, timeouts); AI on/off flags and attempt caps are
 * exposed because wizard copy must distinguish processing, awaiting
 * human review, and failed attempts. Step and field definitions pass
 * through because the wizard renders them.
 */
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
      const count = await countForQuota(ctx, form._id, form.quota);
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
        ? {
            title: s.documentVerification.title,
            timeoutSec: s.documentVerification.timeoutSec,
            aiVerify: s.documentVerification.aiVerify,
            maxAttempts: s.documentVerification.maxAttempts,
          }
        : null,
      payment: s.payment
        ? {
            feeIDR: s.payment.feeIDR,
            onlineEnabled: s.payment.onlineEnabled,
            offlineEnabled: s.payment.offlineEnabled,
            accounts: s.payment.accounts,
            offline: s.payment.offline ?? null,
            timeoutSec: s.payment.timeoutSec,
            aiVerify: s.payment.aiVerify,
            maxAttempts: s.payment.maxAttempts,
            whatsappGroupLink:
              s.whatsappGroupLink ?? s.payment.whatsappGroupLink ?? null,
            completionMessage: s.completionMessage ?? s.payment.completionMessage,
            eventPdfUrl: (s.eventPdfStorageId ?? s.payment.eventPdfStorageId)
              ? await ctx.storage.getUrl(
                  (s.eventPdfStorageId ?? s.payment.eventPdfStorageId) as Id<"_storage">,
                )
              : null,
          }
        : null,
      hasAssignment: Boolean(s.assignment),
      completionMessage:
        s.completionMessage ?? s.payment?.completionMessage ?? null,
      whatsappGroupLink:
        s.whatsappGroupLink ?? s.payment?.whatsappGroupLink ?? null,
      eventPdfUrl: (s.eventPdfStorageId ?? s.payment?.eventPdfStorageId)
        ? await ctx.storage.getUrl(
            (s.eventPdfStorageId ?? s.payment?.eventPdfStorageId) as Id<"_storage">,
          )
        : null,
    };
  },
});

/**
 * First active form attached to an event/organization entity slug, for
 * detail-page registration CTAs. Returns only slug + title.
 */
export const getPublicFormByContext = query({
  args: {
    kind: v.union(v.literal("event"), v.literal("organization")),
    refId: v.string(),
  },
  returns: v.union(
    v.object({ slug: v.string(), title: localizedStringValidator }),
    v.null(),
  ),
  handler: async (ctx, { kind, refId }) => {
    // The builder stores the default-locale slug, but detail pages ask
    // with the resolved-locale slug. Match against every locale slug of
    // the same entity so EN pages keep their registration CTA.
    const refIds = new Set<string>([refId]);
    if (kind === "organization") {
      const all = await ctx.db.query("organizationTranslations").collect();
      const mine = all.find((r) => r.slug === refId);
      if (mine) {
        for (const r of all) {
          if (r.organizationId === mine.organizationId) refIds.add(r.slug);
        }
      }
    } else {
      const all = await ctx.db.query("eventTranslations").collect();
      const mine = all.find((r) => r.slug === refId);
      if (mine) {
        for (const r of all) {
          if (r.eventId === mine.eventId) refIds.add(r.slug);
        }
      }
    }
    const forms = await ctx.db.query("forms").take(200);
    const found = forms.find(
      (f) =>
        f.status === "active" &&
        f.context?.kind === kind &&
        f.context.refId !== undefined &&
        refIds.has(f.context.refId),
    );
    return found ? { slug: found.slug, title: found.title } : null;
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

async function deleteFormCascade(
  ctx: import("convex/server").GenericMutationCtx<DataModel>,
  formId: Id<"forms">,
) {
  const staff = await ctx.db
    .query("formStaff")
    .withIndex("by_form_user", (q) => q.eq("formId", formId))
    .collect();
  for (const r of staff) await ctx.db.delete(r._id);
  const locations = await ctx.db
    .query("formLocations")
    .withIndex("by_form", (q) => q.eq("formId", formId))
    .collect();
  for (const r of locations) await ctx.db.delete(r._id);
  const broadcasts = await ctx.db
    .query("broadcasts")
    .withIndex("by_form_created", (q) => q.eq("formId", formId))
    .collect();
  for (const r of broadcasts) await ctx.db.delete(r._id);
  const desks = await ctx.db
    .query("participantDeskNumbers")
    .withIndex("by_form_name", (q) => q.eq("formId", formId))
    .collect();
  for (const r of desks) await ctx.db.delete(r._id);
  await ctx.db.delete(formId);
}

/** Hard-delete a form that never collected a registration (form admins or site admins). */
export const deleteForm = mutation({
  args: { id: v.id("forms") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    await requireFormAdminOrSite(ctx);
    const hasRegs =
      (await ctx.db
        .query("registrations")
        .withIndex("by_form_created", (q) => q.eq("formId", id))
        .take(1)).length > 0;
    if (hasRegs) {
      throw new Error("Forms with registrations cannot be deleted; archive instead");
    }
    await deleteFormCascade(ctx, id);
    return null;
  },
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
    if (clash && clash._id !== id) {
      // An archived form with zero registrations frees its slug: delete
      // it so the slug can be reused instead of blocked forever.
      const hasRegs =
        (await ctx.db
          .query("registrations")
          .withIndex("by_form_created", (q) => q.eq("formId", clash._id))
          .take(1)).length > 0;
      if (clash.status === "archived" && !hasRegs) {
        await deleteFormCascade(ctx, clash._id);
      } else {
        throw new Error("slug already in use");
      }
    }

    const now = Date.now();
    if (id) {
      // Structural edits (step/field shape, doc/payment presence) while
      // registrations are in flight reinterpret their currentStepIndex
      // against the new definition and corrupt them. Block those edits
      // until the queue drains; cosmetic edits stay allowed.
      const existing = await ctx.db.get("forms", id);
      if (existing) {
        const signature = (f: typeof form) =>
          JSON.stringify({
            steps: f.steps.map((s) => ({
              title: s.title.id,
              fields: s.fields.map((fld) => [fld.key, fld.type, fld.required]),
            })),
            doc: Boolean(f.settings.documentVerification),
            pay: Boolean(f.settings.payment),
          });
        if (signature(existing) !== signature(form)) {
          const inFlight = (
            await ctx.db
              .query("registrations")
              .withIndex("by_form_created", (q) => q.eq("formId", id))
              .take(500)
          ).filter(
            (r) =>
              r.status === "in_progress" ||
              r.status === "awaiting_document" ||
              r.status === "awaiting_payment_online" ||
              r.status === "awaiting_payment_offline",
          );
          if (inFlight.length > 0) {
            throw new Error(
              "This form has registrations in progress. Archive new submissions first or wait for them to finish before restructuring steps.",
            );
          }
        }
      }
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
