import { v, ConvexError } from "convex/values";
import type { GenericMutationCtx, GenericQueryCtx } from "convex/server";
import { mutation, query } from "../_generated/server";
import type { DataModel, Doc, Id } from "../_generated/dataModel";
import { appendRegistrationEvent } from "../lib/audit";
import {
  getCurrentProfile,
  requireFormAdminOrSite,
  requireSignedIn,
} from "../lib/authz";
import { normalizeValueForIndex } from "../lib/formValidation";
import { isTerminalStatus } from "../lib/registrationMachine";
import {
  operatorActionValidator,
  registrationStatusValidator,
  type OperatorAction,
} from "../lib/validators";
import { verifyRegistration } from "../registrations/internal";

type Ctx = GenericQueryCtx<DataModel> | GenericMutationCtx<DataModel>;
type MutationCtx = GenericMutationCtx<DataModel>;

async function staffForForm(
  ctx: Ctx,
  formId: Id<"forms">,
): Promise<{
  profile: Doc<"users">;
  staff: Doc<"formStaff"> | null;
  isLead: boolean;
} | null> {
  const profile = await getCurrentProfile(ctx);
  if (profile === null) return null;
  if (profile.role === "site_admin" || profile.role === "form_admin") {
    return { profile, staff: null, isLead: true };
  }
  const staff = await ctx.db
    .query("formStaff")
    .withIndex("by_form_user", (q) =>
      q.eq("formId", formId).eq("userId", profile._id),
    )
    .unique();
  if (!staff) return null;
  return { profile, staff, isLead: staff.role === "lead" };
}

async function requireStaffForm(ctx: Ctx, formId: Id<"forms">) {
  const result = await staffForForm(ctx, formId);
  if (!result) {
    throw new ConvexError({ code: "FORBIDDEN", message: "Not staff for this form" });
  }
  return result;
}

function requireAction(
  result: NonNullable<Awaited<ReturnType<typeof staffForForm>>>,
  action: OperatorAction,
) {
  if (result.staff === null || result.isLead) return;
  if (!result.staff.allowedActions.includes(action)) {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: `Operator is not allowed to: ${action}`,
    });
  }
}

async function formBySlug(ctx: Ctx, slug: string) {
  return await ctx.db
    .query("forms")
    .withIndex("by_slug", (q) => q.eq("slug", slug))
    .unique();
}

const participantValidator = v.object({
  id: v.id("registrations"),
  code: v.string(),
  status: registrationStatusValidator,
  name: v.string(),
  phone: v.union(v.string(), v.null()),
  studentNumber: v.union(v.string(), v.null()),
  paymentMethod: v.union(v.literal("online"), v.literal("offline"), v.null()),
  assignedClass: v.union(v.string(), v.null()),
  assignedGate: v.union(v.string(), v.null()),
  hasPaymentProof: v.boolean(),
  paymentProofUrl: v.union(v.string(), v.null()),
  checkedInAt: v.union(v.number(), v.null()),
  merchGivenAt: v.union(v.number(), v.null()),
  currentLocationId: v.union(v.id("formLocations"), v.null()),
  currentLocationName: v.union(v.string(), v.null()),
  updatedAt: v.number(),
});

async function toParticipant(
  ctx: Ctx,
  reg: Doc<"registrations">,
  canSeeProof: boolean,
) {
  const state = reg.operatorState;
  let locationName: string | null = null;
  if (state?.currentLocationId) {
    const loc = await ctx.db.get("formLocations", state.currentLocationId);
    locationName = loc?.name ?? null;
  }
  return {
    id: reg._id,
    code: reg.code,
    status: reg.status,
    name: reg.identity.name,
    phone: reg.identity.phone ?? null,
    studentNumber: reg.identity.studentNumber ?? null,
    paymentMethod: reg.paymentMethod ?? null,
    assignedClass: reg.assignedClass ?? null,
    assignedGate: reg.assignedGate ?? null,
    hasPaymentProof: Boolean(reg.paymentProofStorageId),
    paymentProofUrl:
      canSeeProof && reg.paymentProofStorageId
        ? await ctx.storage.getUrl(reg.paymentProofStorageId)
        : null,
    checkedInAt: state?.checkedInAt ?? null,
    merchGivenAt: state?.merchGivenAt ?? null,
    currentLocationId: state?.currentLocationId ?? null,
    currentLocationName: locationName,
    updatedAt: reg.updatedAt,
  };
}

function canSeePaymentProof(
  result: NonNullable<Awaited<ReturnType<typeof staffForForm>>>,
) {
  return result.staff === null || result.isLead || result.staff.allowedActions.includes("payment");
}

export const myForms = query({
  args: {},
  returns: v.array(
    v.object({
      formId: v.id("forms"),
      slug: v.string(),
      title: v.object({ id: v.string(), en: v.optional(v.string()) }),
      isLead: v.boolean(),
    }),
  ),
  handler: async (ctx) => {
    const profile = await requireSignedIn(ctx);
    if (profile.role === "site_admin" || profile.role === "form_admin") {
      const forms = await ctx.db.query("forms").take(200);
      return forms.map((f) => ({
        formId: f._id,
        slug: f.slug,
        title: f.title,
        isLead: true,
      }));
    }
    const rows = await ctx.db
      .query("formStaff")
      .withIndex("by_user", (q) => q.eq("userId", profile._id))
      .take(100);
    const out = [];
    for (const s of rows) {
      const f = await ctx.db.get("forms", s.formId);
      if (f) out.push({ formId: f._id, slug: f.slug, title: f.title, isLead: s.role === "lead" });
    }
    return out;
  },
});

export const lookup = query({
  args: { formSlug: v.string(), code: v.string() },
  returns: v.union(participantValidator, v.null()),
  handler: async (ctx, { formSlug, code }) => {
    const form = await formBySlug(ctx, formSlug);
    if (!form) return null;
    const access = await staffForForm(ctx, form._id);
    if (!access) return null;
    const reg = await ctx.db
      .query("registrations")
      .withIndex("by_form_code", (q) =>
        q.eq("formId", form._id).eq("code", code.trim().toUpperCase()),
      )
      .unique();
    if (!reg) return null;
    return await toParticipant(ctx, reg, canSeePaymentProof(access));
  },
});

export const searchParticipants = query({
  args: { formSlug: v.string(), query: v.string() },
  returns: v.array(participantValidator),
  handler: async (ctx, { formSlug, query: rawQuery }) => {
    const form = await formBySlug(ctx, formSlug);
    if (!form) return [];
    const access = await staffForForm(ctx, form._id);
    if (!access) return [];
    const q = rawQuery.trim().toLowerCase();
    if (q.length < 2) return [];

    const matched = new Map<string, Doc<"registrations">>();
    const identityKeys = [
      form.settings.identityFieldKeys.name,
      form.settings.identityFieldKeys.phone,
      form.settings.identityFieldKeys.studentNumber,
    ].filter((k): k is string => Boolean(k));
    for (const key of identityKeys) {
      const field = form.steps.flatMap((s) => s.fields).find((f) => f.key === key);
      const prefix = field ? normalizeValueForIndex(field, q) : q;
      const rows = await ctx.db
        .query("registrationValues")
        .withIndex("by_form_field_value", (qq) =>
          qq
            .eq("formId", form._id)
            .eq("fieldKey", key)
            .gte("normalizedValue", prefix)
            .lt("normalizedValue", prefix + "\ufffd"),
        )
        .take(50);
      for (const r of rows) {
        const reg = await ctx.db.get("registrations", r.registrationId);
        if (reg) matched.set(String(reg._id), reg);
      }
    }
    // Fallback substring scan over identity (bounded).
    if (matched.size < 20) {
      const all = await ctx.db
        .query("registrations")
        .withIndex("by_form_created", (qq) => qq.eq("formId", form._id))
        .order("desc")
        .take(500);
      for (const reg of all) {
        const hay = `${reg.identity.name} ${reg.identity.phone ?? ""} ${reg.identity.studentNumber ?? ""} ${reg.code}`.toLowerCase();
        if (hay.includes(q)) matched.set(String(reg._id), reg);
      }
    }
    const out = [];
    for (const reg of [...matched.values()].slice(0, 20)) {
      out.push(await toParticipant(ctx, reg, canSeePaymentProof(access)));
    }
    return out;
  },
});

async function loadRegForOperator(
  ctx: MutationCtx,
  registrationId: Id<"registrations">,
  action: OperatorAction,
) {
  const reg = await ctx.db.get("registrations", registrationId);
  if (!reg) throw new Error("Registration not found");
  const form = await ctx.db.get("forms", reg.formId);
  if (!form) throw new Error("Form not found");
  const access = await requireStaffForm(ctx, form._id);
  requireAction(access, action);
  return { access, reg, form };
}

async function logOperatorEvent(
  ctx: MutationCtx,
  reg: Doc<"registrations">,
  access: NonNullable<Awaited<ReturnType<typeof staffForForm>>>,
  type: Doc<"operatorEvents">["type"],
  locationId?: Id<"formLocations">,
) {
  await ctx.db.insert("operatorEvents", {
    formId: reg.formId,
    registrationId: reg._id,
    type,
    operatorUserId: access.profile._id,
    locationId,
    createdAt: Date.now(),
  });
}

export const checkIn = mutation({
  args: { registrationId: v.id("registrations") },
  returns: participantValidator,
  handler: async (ctx, { registrationId }) => {
    const { access, reg } = await loadRegForOperator(ctx, registrationId, "check_in");
    if (!reg.operatorState?.checkedInAt) {
      await ctx.db.patch(reg._id, {
        operatorState: {
          ...(reg.operatorState ?? { updatedAt: Date.now() }),
          checkedInAt: Date.now(),
          checkedInBy: access.profile._id,
          updatedAt: Date.now(),
        },
      });
      await logOperatorEvent(ctx, reg, access, "check_in");
    }
    const fresh = await ctx.db.get("registrations", registrationId);
    return await toParticipant(ctx, fresh as Doc<"registrations">, canSeePaymentProof(access));
  },
});

export const giveMerch = mutation({
  args: { registrationId: v.id("registrations") },
  returns: participantValidator,
  handler: async (ctx, { registrationId }) => {
    const { access, reg } = await loadRegForOperator(ctx, registrationId, "merch");
    if (!reg.operatorState?.merchGivenAt) {
      await ctx.db.patch(reg._id, {
        operatorState: {
          ...(reg.operatorState ?? { updatedAt: Date.now() }),
          merchGivenAt: Date.now(),
          merchGivenBy: access.profile._id,
          updatedAt: Date.now(),
        },
      });
      await logOperatorEvent(ctx, reg, access, "merch_given");
    }
    const fresh = await ctx.db.get("registrations", registrationId);
    return await toParticipant(ctx, fresh as Doc<"registrations">, canSeePaymentProof(access));
  },
});

export const setLocation = mutation({
  args: {
    registrationId: v.id("registrations"),
    locationId: v.union(v.id("formLocations"), v.null()),
  },
  returns: participantValidator,
  handler: async (ctx, { registrationId, locationId }) => {
    const { access, reg } = await loadRegForOperator(ctx, registrationId, "location");
    if (locationId) {
      const loc = await ctx.db.get("formLocations", locationId);
      if (!loc || loc.formId !== reg.formId) throw new Error("Invalid location");
      if (
        access.staff &&
        !access.isLead &&
        access.staff.allowedLocationIds.length > 0 &&
        !access.staff.allowedLocationIds.includes(locationId)
      ) {
        throw new ConvexError({ code: "FORBIDDEN", message: "Location not allowed for this operator" });
      }
    }
    const prev = reg.operatorState?.currentLocationId;
    if (prev) await logOperatorEvent(ctx, reg, access, "location_exit", prev);
    if (locationId) await logOperatorEvent(ctx, reg, access, "location_enter", locationId);
    await ctx.db.patch(reg._id, {
      operatorState: {
        ...(reg.operatorState ?? { updatedAt: Date.now() }),
        currentLocationId: locationId ?? undefined,
        updatedAt: Date.now(),
      },
    });
    const fresh = await ctx.db.get("registrations", registrationId);
    return await toParticipant(ctx, fresh as Doc<"registrations">, canSeePaymentProof(access));
  },
});

export const verifyPaymentManually = mutation({
  args: { registrationId: v.id("registrations") },
  returns: participantValidator,
  handler: async (ctx, { registrationId }) => {
    const { access, reg, form } = await loadRegForOperator(ctx, registrationId, "payment");
    if (isTerminalStatus(reg.status)) {
      throw new Error("Registration already finalized");
    }
    await appendRegistrationEvent(ctx, reg, {
      type: "approved",
      actorKind: "operator",
      actorId: access.profile._id,
      fromStatus: reg.status,
      toStatus: "verified",
      detail: "payment verified manually by operator",
    });
    await ctx.db.patch(reg._id, {
      operatorState: {
        ...(reg.operatorState ?? { updatedAt: Date.now() }),
        paymentVerifiedAt: Date.now(),
        updatedAt: Date.now(),
      },
    });
    await logOperatorEvent(ctx, reg, access, "payment_verified");
    await verifyRegistration(ctx, reg, form);
    const fresh = await ctx.db.get("registrations", registrationId);
    return await toParticipant(ctx, fresh as Doc<"registrations">, true);
  },
});

export const denyPayment = mutation({
  args: { registrationId: v.id("registrations"), note: v.optional(v.string()) },
  returns: participantValidator,
  handler: async (ctx, { registrationId, note }) => {
    const { access, reg } = await loadRegForOperator(ctx, registrationId, "payment");
    if (reg.status !== "awaiting_payment_online" && reg.status !== "awaiting_payment_offline") {
      throw new Error("Only pending payments can be denied");
    }
    await ctx.db.patch(reg._id, {
      reviewerNote: note,
      paymentProofStorageId: undefined,
      updatedAt: Date.now(),
    });
    await appendRegistrationEvent(ctx, reg, {
      type: "rejected",
      actorKind: "operator",
      actorId: access.profile._id,
      fromStatus: reg.status,
      toStatus: reg.status,
      detail: note ? `payment denied: ${note}` : "payment denied",
    });
    await logOperatorEvent(ctx, reg, access, "payment_denied");
    const fresh = await ctx.db.get("registrations", registrationId);
    return await toParticipant(ctx, fresh as Doc<"registrations">, canSeePaymentProof(access));
  },
});

export const getStats = query({
  args: { formId: v.id("forms") },
  returns: v.object({
    total: v.number(),
    byStatus: v.record(v.string(), v.number()),
    checkedIn: v.number(),
    merchGiven: v.number(),
    locations: v.array(
      v.object({ locationId: v.id("formLocations"), name: v.string(), count: v.number() }),
    ),
    recentEvents: v.array(
      v.object({
        _id: v.id("operatorEvents"),
        type: v.string(),
        code: v.string(),
        name: v.string(),
        locationName: v.union(v.string(), v.null()),
        createdAt: v.number(),
      }),
    ),
  }),
  handler: async (ctx, { formId }) => {
    await requireStaffForm(ctx, formId);
    const statuses = [
      "in_progress", "awaiting_document", "awaiting_payment_online",
      "awaiting_payment_offline", "verified", "rejected", "expired", "failed",
    ] as const;
    const byStatus: Record<string, number> = {};
    let total = 0;
    for (const s of statuses) {
      const rows = await ctx.db
        .query("registrations")
        .withIndex("by_form_status", (q) => q.eq("formId", formId).eq("status", s))
        .take(5000);
      byStatus[s] = rows.length;
      total += rows.length;
    }
    const all = await ctx.db
      .query("registrations")
      .withIndex("by_form_created", (q) => q.eq("formId", formId))
      .take(5000);
    const locations = await ctx.db
      .query("formLocations")
      .withIndex("by_form", (q) => q.eq("formId", formId))
      .take(100);
    const locCounts = new Map<string, number>();
    let checkedIn = 0;
    let merchGiven = 0;
    for (const r of all) {
      if (r.operatorState?.checkedInAt) checkedIn += 1;
      if (r.operatorState?.merchGivenAt) merchGiven += 1;
      if (r.operatorState?.currentLocationId) {
        const id = String(r.operatorState.currentLocationId);
        locCounts.set(id, (locCounts.get(id) ?? 0) + 1);
      }
    }
    const recentRaw = await ctx.db
      .query("operatorEvents")
      .withIndex("by_form_created", (q) => q.eq("formId", formId))
      .order("desc")
      .take(20);
    const recentEvents = [];
    for (const ev of recentRaw) {
      const reg = await ctx.db.get("registrations", ev.registrationId);
      const loc = ev.locationId ? await ctx.db.get("formLocations", ev.locationId) : null;
      recentEvents.push({
        _id: ev._id,
        type: ev.type,
        code: reg?.code ?? "",
        name: reg?.identity.name ?? "",
        locationName: loc?.name ?? null,
        createdAt: ev.createdAt,
      });
    }
    return {
      total,
      byStatus,
      checkedIn,
      merchGiven,
      locations: locations.map((l) => ({
        locationId: l._id,
        name: l.name,
        count: locCounts.get(String(l._id)) ?? 0,
      })),
      recentEvents,
    };
  },
});

// --- locations / staff / broadcasts -------------------------------------------

export const listLocations = query({
  args: { formId: v.id("forms") },
  returns: v.array(
    v.object({
      _id: v.id("formLocations"),
      _creationTime: v.number(),
      formId: v.id("forms"),
      name: v.string(),
      sortOrder: v.number(),
    }),
  ),
  handler: async (ctx, { formId }) => {
    await requireStaffForm(ctx, formId);
    return await ctx.db
      .query("formLocations")
      .withIndex("by_form", (q) => q.eq("formId", formId))
      .take(100);
  },
});

export const upsertLocation = mutation({
  args: {
    id: v.optional(v.id("formLocations")),
    formId: v.id("forms"),
    name: v.string(),
    sortOrder: v.number(),
  },
  returns: v.id("formLocations"),
  handler: async (ctx, { id, formId, name, sortOrder }) => {
    const access = await requireStaffForm(ctx, formId);
    if (!access.isLead) throw new ConvexError({ code: "FORBIDDEN", message: "Lead only" });
    if (id) {
      await ctx.db.patch(id, { name, sortOrder });
      return id;
    }
    return await ctx.db.insert("formLocations", { formId, name, sortOrder });
  },
});

export const listStaff = query({
  args: { formId: v.id("forms") },
  returns: v.array(
    v.object({
      _id: v.id("formStaff"),
      userId: v.id("users"),
      role: v.union(v.literal("operator"), v.literal("lead")),
      allowedActions: v.array(operatorActionValidator),
      allowedLocationIds: v.array(v.id("formLocations")),
    }),
  ),
  handler: async (ctx, { formId }) => {
    await requireFormAdminOrSite(ctx);
    const rows = await ctx.db
      .query("formStaff")
      .withIndex("by_form_user", (q) => q.eq("formId", formId))
      .take(200);
    return rows.map((r) => ({
      _id: r._id,
      userId: r.userId,
      role: r.role,
      allowedActions: r.allowedActions,
      allowedLocationIds: r.allowedLocationIds,
    }));
  },
});

export const upsertStaff = mutation({
  args: {
    id: v.optional(v.id("formStaff")),
    formId: v.id("forms"),
    userId: v.id("users"),
    role: v.union(v.literal("operator"), v.literal("lead")),
    allowedActions: v.array(operatorActionValidator),
    allowedLocationIds: v.array(v.id("formLocations")),
  },
  returns: v.id("formStaff"),
  handler: async (ctx, args) => {
    await requireFormAdminOrSite(ctx);
    const user = await ctx.db.get("users", args.userId);
    if (!user) throw new Error("User not found");
    if (args.id) {
      const { id, ...fields } = args;
      await ctx.db.patch(id, fields);
      return id;
    }
    const existing = await ctx.db
      .query("formStaff")
      .withIndex("by_form_user", (q) => q.eq("formId", args.formId).eq("userId", args.userId))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, {
        role: args.role,
        allowedActions: args.allowedActions,
        allowedLocationIds: args.allowedLocationIds,
      });
      return existing._id;
    }
    return await ctx.db.insert("formStaff", args);
  },
});

export const removeStaff = mutation({
  args: { id: v.id("formStaff") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    await requireFormAdminOrSite(ctx);
    await ctx.db.delete(id);
    return null;
  },
});

export const listBroadcasts = query({
  args: { formId: v.id("forms") },
  returns: v.array(
    v.object({
      _id: v.id("broadcasts"),
      message: v.string(),
      createdAt: v.number(),
    }),
  ),
  handler: async (ctx, { formId }) => {
    await requireStaffForm(ctx, formId);
    const rows = await ctx.db
      .query("broadcasts")
      .withIndex("by_form_created", (q) => q.eq("formId", formId))
      .order("desc")
      .take(20);
    const now = Date.now();
    return rows
      .filter((b) => b.expiresAt === undefined || b.expiresAt > now)
      .map((b) => ({ _id: b._id, message: b.message, createdAt: b.createdAt }));
  },
});

export const postBroadcast = mutation({
  args: { formId: v.id("forms"), message: v.string() },
  returns: v.id("broadcasts"),
  handler: async (ctx, { formId, message }) => {
    const access = await requireStaffForm(ctx, formId);
    if (!access.isLead) throw new ConvexError({ code: "FORBIDDEN", message: "Lead only" });
    const trimmed = message.trim();
    if (!trimmed) throw new Error("Message is required");
    return await ctx.db.insert("broadcasts", {
      formId,
      message: trimmed.slice(0, 500),
      createdBy: access.profile._id,
      createdAt: Date.now(),
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
    });
  },
});

export const exportAttendees = query({
  args: { formId: v.id("forms") },
  returns: v.array(
    v.object({
      code: v.string(),
      name: v.string(),
      studentNumber: v.union(v.string(), v.null()),
      phone: v.union(v.string(), v.null()),
      status: registrationStatusValidator,
      assignedClass: v.union(v.string(), v.null()),
      assignedGate: v.union(v.string(), v.null()),
      paymentMethod: v.union(v.literal("online"), v.literal("offline"), v.null()),
      checkedInAt: v.union(v.number(), v.null()),
      merchGivenAt: v.union(v.number(), v.null()),
    }),
  ),
  handler: async (ctx, { formId }) => {
    await requireStaffForm(ctx, formId);
    const rows = await ctx.db
      .query("registrations")
      .withIndex("by_form_created", (q) => q.eq("formId", formId))
      .order("asc")
      .take(5000);
    return rows.map((r) => ({
      code: r.code,
      name: r.identity.name,
      studentNumber: r.identity.studentNumber ?? null,
      phone: r.identity.phone ?? null,
      status: r.status,
      assignedClass: r.assignedClass ?? null,
      assignedGate: r.assignedGate ?? null,
      paymentMethod: r.paymentMethod ?? null,
      checkedInAt: r.operatorState?.checkedInAt ?? null,
      merchGivenAt: r.operatorState?.merchGivenAt ?? null,
    }));
  },
});

export const exportOperatorEvents = query({
  args: { formId: v.id("forms") },
  returns: v.array(
    v.object({
      timestamp: v.number(),
      type: v.string(),
      code: v.string(),
      name: v.string(),
      operator: v.string(),
      location: v.string(),
    }),
  ),
  handler: async (ctx, { formId }) => {
    await requireStaffForm(ctx, formId);
    const events = await ctx.db
      .query("operatorEvents")
      .withIndex("by_form_created", (q) => q.eq("formId", formId))
      .order("asc")
      .take(5000);
    const out = [];
    for (const ev of events) {
      const reg = await ctx.db.get("registrations", ev.registrationId);
      const op = await ctx.db.get("users", ev.operatorUserId);
      const loc = ev.locationId ? await ctx.db.get("formLocations", ev.locationId) : null;
      out.push({
        timestamp: ev.createdAt,
        type: ev.type,
        code: reg?.code ?? "",
        name: reg?.identity.name ?? "",
        operator: op?.name ?? op?._id ?? "",
        location: loc?.name ?? "",
      });
    }
    return out;
  },
});
