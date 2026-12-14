import { v, ConvexError } from "convex/values";
import type { GenericMutationCtx, GenericQueryCtx } from "convex/server";
import { internalQuery, mutation, query } from "../_generated/server";
import { components, internal } from "../_generated/api";
import type { DataModel, Doc, Id } from "../_generated/dataModel";
import { appendRegistrationEvent } from "../lib/audit";
import {
  getFormStaff,
  requireFormStaff,
  requireSignedIn,
} from "../lib/authz";
import { normalizeValueForIndex } from "../lib/formValidation";
import { consume } from "../lib/rateLimits";
import { getStorageMetadata, storageReferenceCount } from "../lib/storage";
import { countsTowardQuota } from "../lib/registrationMachine";
import { adjustCountedQuota } from "../lib/formQuotaCounters";
import {
  operatorActionValidator,
  registrationStatusValidator,
  type OperatorAction,
} from "../lib/validators";
import { verifyRegistration } from "../registrations/internal";

type Ctx = GenericQueryCtx<DataModel> | GenericMutationCtx<DataModel>;
type MutationCtx = GenericMutationCtx<DataModel>;

type StaffAccess = NonNullable<Awaited<ReturnType<typeof getFormStaff>>>;

async function staffForForm(
  ctx: Ctx,
  formId: Id<"forms">,
): Promise<StaffAccess | null> {
  return await getFormStaff(ctx, formId);
}

async function requireStaffForm(ctx: Ctx, formId: Id<"forms">) {
  return await requireFormStaff(ctx, formId);
}

function normalizeDeskName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

async function deskNumberFor(ctx: Ctx, reg: Doc<"registrations">) {
  const row = await ctx.db
    .query("participantDeskNumbers")
    .withIndex("by_form_name", (q) =>
      q.eq("formId", reg.formId).eq("normalizedName", normalizeDeskName(reg.identity.name)),
    )
    .unique();
  return row ?? null;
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
  deskNumber: v.union(v.string(), v.null()),
  externalParticipantNumber: v.union(v.string(), v.null()),
  values: v.array(
    v.object({
      key: v.string(),
      label: v.string(),
      value: v.string(),
      hasFile: v.boolean(),
    }),
  ),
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
  const desk = await deskNumberFor(ctx, reg);
  const form = await ctx.db.get("forms", reg.formId);
  const values = form
    ? form.steps
        .flatMap((s) => s.fields)
        .map((field) => {
          const raw = reg.data[field.key];
          const hasFile =
            field.type === "file" && typeof raw === "string" && raw.length > 0;
          const value =
            field.type === "file"
              ? ""
              : Array.isArray(raw)
                ? raw.join(", ")
                : raw === undefined || raw === ""
                  ? ""
                  : String(raw);
          return {
            key: field.key,
            label: field.label.en ?? field.label.id,
            value,
            hasFile,
          };
        })
        .filter((f) => f.value !== "" || f.hasFile)
    : [];
  return {
    id: reg._id,
    code: reg.code,
    status: reg.status,
    name: reg.identity.name,
    deskNumber: desk?.deskNumber ?? null,
    externalParticipantNumber: desk?.participantNumber ?? null,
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
    values,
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
    if (profile.role !== "operator") return [];
    const rows = (await ctx.db
      .query("formStaff")
      .withIndex("by_user", (q) => q.eq("userId", profile._id))
      .take(100)).filter((s) => s.active);
    const out = [];
    for (const s of rows) {
      const f = await ctx.db.get("forms", s.formId);
      if (f) out.push({ formId: f._id, slug: f.slug, title: f.title, isLead: s.role === "lead" });
    }
    return out;
  },
});

export const lookup = query({
  args: { formId: v.id("forms"), code: v.string() },
  returns: v.union(participantValidator, v.null()),
  handler: async (ctx, { formId, code }) => {
    const form = await ctx.db.get("forms", formId);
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
  args: { formId: v.id("forms"), query: v.string() },
  returns: v.array(participantValidator),
  handler: async (ctx, { formId, query: rawQuery }) => {
    const form = await ctx.db.get("forms", formId);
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
      // Digit-free queries normalize phone prefixes to empty, which would
      // range-match every phone value. Skip those keys entirely.
      if (!prefix) continue;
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
    // Fallback substring scan over identity and all values. Paginated
    // so large forms do not silently truncate at the old 5000 cap.
    if (matched.size < 20) {
      const all: Array<Doc<"registrations">> = [];
      let cursor: string | null = null;
      for (let page = 0; page < 20 && all.length < 5000; page += 1) {
        const result = await ctx.db
          .query("registrations")
          .withIndex("by_form_created", (qq) => qq.eq("formId", form._id))
          .order("desc")
          .paginate({ numItems: 500, cursor });
        all.push(...result.page);
        cursor = result.continueCursor;
        if (result.isDone) break;
      }
      for (const reg of all) {
        const dataText = Object.values(reg.data)
          .flatMap((v) => (Array.isArray(v) ? v : [v]))
          .map((v) => String(v ?? ""))
          .join(" ");
        const hay = `${reg.identity.name} ${reg.identity.phone ?? ""} ${reg.identity.studentNumber ?? ""} ${reg.code} ${dataText}`.toLowerCase();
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

export const getParticipantInfo = query({
  args: { formId: v.id("forms"), registrationId: v.id("registrations") },
  returns: v.object({
    participant: participantValidator,
    operatorEvents: v.array(
      v.object({
        type: v.string(),
        locationName: v.union(v.string(), v.null()),
        operatorName: v.union(v.string(), v.null()),
        note: v.union(v.string(), v.null()),
        createdAt: v.number(),
      }),
    ),
    registrationEvents: v.array(
      v.object({
        type: v.string(),
        detail: v.union(v.string(), v.null()),
        createdAt: v.number(),
      }),
    ),
  }),
  handler: async (ctx, { formId, registrationId }) => {
    const access = await staffForForm(ctx, formId);
    if (!access) throw new ConvexError({ code: "FORBIDDEN", message: "Not staff for this form" });
    const reg = await ctx.db.get("registrations", registrationId);
    if (!reg || reg.formId !== formId) throw new Error("Registration not found");
    const participant = await toParticipant(ctx, reg, canSeePaymentProof(access));
    const ops = await ctx.db
      .query("operatorEvents")
      .withIndex("by_registration", (q) => q.eq("registrationId", registrationId))
      .order("desc")
      .take(100);
    const operatorEvents = [];
    for (const ev of ops) {
      const loc = ev.locationId ? await ctx.db.get("formLocations", ev.locationId) : null;
      const op = await ctx.db.get("users", ev.operatorUserId);
      operatorEvents.push({
        type: ev.type,
        locationName: loc?.name ?? null,
        operatorName: op?.name ?? null,
        note: ev.note ?? null,
        createdAt: ev.createdAt,
      });
    }
    const regs = await ctx.db
      .query("registrationEvents")
      .withIndex("by_registration", (q) => q.eq("registrationId", registrationId))
      .order("desc")
      .take(100);
    return {
      participant,
      operatorEvents,
      registrationEvents: regs.map((e) => ({
        type: e.type,
        detail: e.detail ?? null,
        createdAt: e.createdAt,
      })),
    };
  },
});

async function loadRegForOperator(
  ctx: MutationCtx,
  registrationId: Id<"registrations">,
  action: OperatorAction,
  stationId?: Id<"formLocations">,
) {
  const reg = await ctx.db.get("registrations", registrationId);
  if (!reg) throw new Error("Registration not found");
  const form = await ctx.db.get("forms", reg.formId);
  if (!form) throw new Error("Form not found");
  const access = await requireStaffForm(ctx, form._id);
  requireAction(access, action);
  // Status guard: door/payment actions only make sense for participants
  // who are at (or past) the door stages. Terminal or untouched records
  // are rejected instead of silently stamped.
  const doorOk =
    action === "payment"
      ? reg.status === "awaiting_payment_online" || reg.status === "awaiting_payment_offline"
      : action === "location"
        ? reg.status === "verified" || reg.status === "pending_review" || reg.status === "awaiting_payment_online" || reg.status === "awaiting_payment_offline"
        : reg.status === "verified" || reg.status === "pending_review" || reg.status === "awaiting_payment_online" || reg.status === "awaiting_payment_offline" || reg.status === "awaiting_document";
  if (!doorOk) {
    throw new Error("Participant status does not allow this action");
  }
  const stationActions = action === "check_in" || action === "merch" || action === "payment";
  if (!stationId && stationActions) {
    const anyLoc = await ctx.db
      .query("formLocations")
      .withIndex("by_form", (q) => q.eq("formId", reg.formId))
      .take(1);
    if (anyLoc.length > 0) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Station is required for this action",
      });
    }
  }
  if (stationId) {
    const loc = await ctx.db.get("formLocations", stationId);
    if (!loc || loc.formId !== reg.formId) throw new Error("Invalid station");
    if (
      access.staff &&
      !access.isLead &&
      !access.staff.allStations &&
      !access.staff.allowedLocationIds.includes(stationId)
    ) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Station not allowed for this operator",
      });
    }
  }
  return { access, reg, form };
}

async function logOperatorEvent(
  ctx: MutationCtx,
  reg: Doc<"registrations">,
  access: NonNullable<Awaited<ReturnType<typeof staffForForm>>>,
  type: Doc<"operatorEvents">["type"],
  locationId?: Id<"formLocations">,
  note?: string,
) {
  await ctx.db.insert("operatorEvents", {
    formId: reg.formId,
    registrationId: reg._id,
    type,
    operatorUserId: access.profile._id,
    locationId,
    note,
    createdAt: Date.now(),
  });
}

export const checkIn = mutation({
  args: {
    registrationId: v.id("registrations"),
    stationId: v.optional(v.id("formLocations")),
  },
  returns: participantValidator,
  handler: async (ctx, { registrationId, stationId }) => {
    const { access, reg } = await loadRegForOperator(ctx, registrationId, "check_in", stationId);
    if (!reg.operatorState?.checkedInAt) {
      await ctx.db.patch(reg._id, {
        operatorState: {
          ...(reg.operatorState ?? { updatedAt: Date.now() }),
          checkedInAt: Date.now(),
          checkedInBy: access.profile._id,
          updatedAt: Date.now(),
        },
      });
      await logOperatorEvent(ctx, reg, access, "check_in", stationId);
    }
    const fresh = await ctx.db.get("registrations", registrationId);
    return await toParticipant(ctx, fresh as Doc<"registrations">, canSeePaymentProof(access));
  },
});

export const giveMerch = mutation({
  args: {
    registrationId: v.id("registrations"),
    stationId: v.optional(v.id("formLocations")),
  },
  returns: participantValidator,
  handler: async (ctx, { registrationId, stationId }) => {
    const { access, reg, form } = await loadRegForOperator(ctx, registrationId, "merch", stationId);
    if (form.settings.merchEnabled === false) {
      throw new Error("Merchandise is not enabled for this form");
    }
    if (!reg.operatorState?.merchGivenAt) {
      await ctx.db.patch(reg._id, {
        operatorState: {
          ...(reg.operatorState ?? { updatedAt: Date.now() }),
          merchGivenAt: Date.now(),
          merchGivenBy: access.profile._id,
          updatedAt: Date.now(),
        },
      });
      await logOperatorEvent(ctx, reg, access, "merch_given", stationId);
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
        !access.staff.allStations &&
        !access.staff.allowedLocationIds.includes(locationId)
      ) {
        throw new ConvexError({ code: "FORBIDDEN", message: "Location not allowed for this operator" });
      }
    }
    const prev = reg.operatorState?.currentLocationId;
    if ((prev ?? null) === (locationId ?? null)) {
      return await toParticipant(ctx, reg, canSeePaymentProof(access));
    }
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
  args: {
    registrationId: v.id("registrations"),
    stationId: v.optional(v.id("formLocations")),
  },
  returns: participantValidator,
  handler: async (ctx, { registrationId, stationId }) => {
    const { access, reg, form } = await loadRegForOperator(ctx, registrationId, "payment", stationId);
    if (reg.status !== "awaiting_payment_online" && reg.status !== "awaiting_payment_offline") {
      throw new Error("Registration is not awaiting payment");
    }
    if (reg.status === "awaiting_payment_online" && !reg.paymentProofStorageId) {
      throw new Error("No payment proof uploaded");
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
    await logOperatorEvent(ctx, reg, access, "payment_verified", stationId);
    await verifyRegistration(ctx, reg, form);
    const fresh = await ctx.db.get("registrations", registrationId);
    return await toParticipant(ctx, fresh as Doc<"registrations">, true);
  },
});

export const denyPayment = mutation({
  args: {
    registrationId: v.id("registrations"),
    note: v.optional(v.string()),
    stationId: v.optional(v.id("formLocations")),
  },
  returns: participantValidator,
  handler: async (ctx, { registrationId, note, stationId }) => {
    const { access, reg } = await loadRegForOperator(ctx, registrationId, "payment", stationId);
    if (reg.status !== "awaiting_payment_online" && reg.status !== "awaiting_payment_offline") {
      throw new Error("Only pending payments can be denied");
    }
    // Owner decision 2026-12-15: door denial is terminal rejection of
    // the registration (old scanner parity). The proof blob is deleted
    // only when solely referenced; the note lands on reviewerNote and
    // the registration can be reopened by an admin via status correction.
    if (reg.paymentProofStorageId) {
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
    if (countsTowardQuota(reg)) {
      await adjustCountedQuota(ctx, reg.formId, -1);
    }
    await ctx.db.patch(reg._id, {
      status: "rejected",
      completedAt: Date.now(),
      expiresAt: undefined,
      expiryJobId: undefined,
      ...(note !== undefined ? { reviewerNote: note } : {}),
      paymentProofStorageId: undefined,
      updatedAt: Date.now(),
    });
    await appendRegistrationEvent(ctx, reg, {
      type: "rejected",
      actorKind: "operator",
      actorId: access.profile._id,
      fromStatus: reg.status,
      toStatus: "rejected",
      detail: note ? `payment denied: ${note}` : "payment denied",
    });
    await logOperatorEvent(ctx, reg, access, "payment_denied", stationId, note);
    const fresh = await ctx.db.get("registrations", registrationId);
    return await toParticipant(ctx, fresh as Doc<"registrations">, canSeePaymentProof(access));
  },
});

const operatorEventTypeValidator = v.union(
  v.literal("check_in"),
  v.literal("payment_verified"),
  v.literal("payment_denied"),
  v.literal("merch_given"),
  v.literal("location_enter"),
  v.literal("location_exit"),
);

export const listOccupants = query({
  args: { formId: v.id("forms"), locationId: v.id("formLocations") },
  returns: v.array(
    v.object({
      id: v.id("registrations"),
      code: v.string(),
      name: v.string(),
      status: registrationStatusValidator,
      checkedInAt: v.union(v.number(), v.null()),
      merchGivenAt: v.union(v.number(), v.null()),
    }),
  ),
  handler: async (ctx, { formId, locationId }) => {
    await requireStaffForm(ctx, formId);
    const regs = await ctx.db
      .query("registrations")
      .withIndex("by_form_created", (q) => q.eq("formId", formId))
      .take(5000);
    return regs
      .filter((r) => r.operatorState?.currentLocationId === locationId)
      .slice(0, 200)
      .map((r) => ({
        id: r._id,
        code: r.code,
        name: r.identity.name,
        status: r.status,
        checkedInAt: r.operatorState?.checkedInAt ?? null,
        merchGivenAt: r.operatorState?.merchGivenAt ?? null,
      }));
  },
});

export const getStats = query({
  args: {
    formId: v.id("forms"),
    recentType: v.optional(operatorEventTypeValidator),
  },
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
        operatorName: v.union(v.string(), v.null()),
        locationId: v.union(v.id("formLocations"), v.null()),
        locationName: v.union(v.string(), v.null()),
        createdAt: v.number(),
      }),
    ),
  }),
  handler: async (ctx, { formId, recentType }) => {
    await requireStaffForm(ctx, formId);
    const statuses = [
      "in_progress", "awaiting_document", "awaiting_payment_online",
      "awaiting_payment_offline", "pending_review", "verified", "rejected",
      "expired", "failed",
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
    const recentRaw = recentType
      ? await ctx.db
          .query("operatorEvents")
          .withIndex("by_form_type_created", (q) =>
            q.eq("formId", formId).eq("type", recentType),
          )
          .order("desc")
          .take(20)
      : await ctx.db
          .query("operatorEvents")
          .withIndex("by_form_created", (q) => q.eq("formId", formId))
          .order("desc")
          .take(100);
    const recentEvents = [];
    for (const ev of recentRaw) {
      const reg = await ctx.db.get("registrations", ev.registrationId);
      const loc = ev.locationId ? await ctx.db.get("formLocations", ev.locationId) : null;
      const opUser = await ctx.db.get("users", ev.operatorUserId);
      recentEvents.push({
        _id: ev._id,
        type: ev.type,
        code: reg?.code ?? "",
        name: reg?.identity.name ?? "",
        operatorName: opUser?.name ?? null,
        locationId: ev.locationId ?? null,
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
    const trimmed = name.trim().slice(0, 100);
    if (!trimmed) throw new Error("Location name is required");
    if (!Number.isInteger(sortOrder) || sortOrder < 0) {
      throw new Error("Sort order must be a non-negative integer");
    }
    const siblings = await ctx.db
      .query("formLocations")
      .withIndex("by_form", (q) => q.eq("formId", formId))
      .take(200);
    const clash = siblings.find(
      (l) =>
        l._id !== id &&
        l.name.trim().toLowerCase() === trimmed.toLowerCase(),
    );
    if (clash) throw new Error("A location with this name already exists");
    if (id) {
      const loc = await ctx.db.get("formLocations", id);
      if (!loc || loc.formId !== formId) {
        throw new Error("Location does not belong to this form");
      }
      await ctx.db.patch(id, { name: trimmed, sortOrder });
      return id;
    }
    return await ctx.db.insert("formLocations", { formId, name: trimmed, sortOrder });
  },
});

/** Staff management: site/form admins, or a lead operator of this form. */
async function requireStaffManager(ctx: Ctx, formId: Id<"forms">) {
  const access = await getFormStaff(ctx, formId);
  if (access === null || !access.isLead) {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: "Only admins or the form lead can manage staff",
    });
  }
  return access;
}

export const listStaff = query({
  args: { formId: v.id("forms") },
  returns: v.array(
    v.object({
      _id: v.id("formStaff"),
      userId: v.id("users"),
      role: v.union(v.literal("operator"), v.literal("lead")),
      allowedActions: v.array(operatorActionValidator),
      allowedLocationIds: v.array(v.id("formLocations")),
      allStations: v.optional(v.boolean()),
      active: v.boolean(),
      name: v.union(v.string(), v.null()),
      email: v.union(v.string(), v.null()),
    }),
  ),
  handler: async (ctx, { formId }) => {
    await requireStaffManager(ctx, formId);
    const rows = await ctx.db
      .query("formStaff")
      .withIndex("by_form_user", (q) => q.eq("formId", formId))
      .take(200);
    const out = [];
    for (const r of rows) {
      const user = await ctx.db.get("users", r.userId);
      const email = await ctx.runQuery(
        components.authEmail.verifiedEmails.getPrimaryEmail,
        { userId: String(r.userId) },
      );
      out.push({
        _id: r._id,
        userId: r.userId,
        role: r.role,
        allowedActions: r.allowedActions,
        allowedLocationIds: r.allowedLocationIds,
        allStations: r.allStations,
        active: r.active,
        name: user?.name ?? null,
        email,
      });
    }
    return out;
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
    allStations: v.optional(v.boolean()),
    active: v.optional(v.boolean()),
  },
  returns: v.id("formStaff"),
  handler: async (ctx, args) => {
    await requireStaffManager(ctx, args.formId);
    const user = await ctx.db.get("users", args.userId);
    if (!user) throw new Error("User not found");
    for (const locationId of args.allowedLocationIds) {
      const loc = await ctx.db.get("formLocations", locationId);
      if (!loc || loc.formId !== args.formId) {
        throw new Error("Allowed location does not belong to this form");
      }
    }
    if (user.role === "pending") {
      await ctx.db.patch(user._id, { role: "operator" });
    } else if (user.role !== "operator") {
      // Admins are implicitly lead; a staff row for any other role
      // would be inert and misleading. Promote via user management.
      throw new Error("User must be pending or an operator to join staff");
    }
    const fields = {
      role: args.role,
      allowedActions: args.allowedActions,
      allowedLocationIds: args.allowedLocationIds,
      allStations: args.allStations ?? false,
      active: args.active ?? true,
    };
    if (args.id) {
      const row = await ctx.db.get("formStaff", args.id);
      if (!row || row.formId !== args.formId || row.userId !== args.userId) {
        throw new Error("Staff row does not belong to this form and user");
      }
      await ctx.db.patch(args.id, fields);
      return args.id;
    }
    const existing = await ctx.db
      .query("formStaff")
      .withIndex("by_form_user", (q) => q.eq("formId", args.formId).eq("userId", args.userId))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, fields);
      return existing._id;
    }
    return await ctx.db.insert("formStaff", {
      formId: args.formId,
      userId: args.userId,
      ...fields,
    });
  },
});

export const removeStaff = mutation({
  args: { id: v.id("formStaff") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const row = await ctx.db.get("formStaff", id);
    if (row === null) return null;
    await requireStaffManager(ctx, row.formId);
    await ctx.db.delete(id);
    const user = await ctx.db.get("users", row.userId);
    if (user?.role === "operator") {
      const remaining = await ctx.db
        .query("formStaff")
        .withIndex("by_user", (q) => q.eq("userId", row.userId))
        .take(1);
      if (remaining.length === 0) {
        await ctx.db.patch(row.userId, { role: "pending" });
      }
    }
    return null;
  },
});

/**
 * Invite a new operator by email with their staff assignment attached.
 * The invitee registers normally, claimRole consumes the invite, grants
 * the operator role, and creates the formStaff row from this payload.
 */
export const inviteOperator = mutation({
  args: {
    formId: v.id("forms"),
    email: v.string(),
    staffRole: v.union(v.literal("operator"), v.literal("lead")),
    allowedActions: v.array(operatorActionValidator),
    allowedLocationIds: v.array(v.id("formLocations")),
    allStations: v.optional(v.boolean()),
  },
  returns: v.id("invites"),
  handler: async (ctx, args) => {
    const access = await requireStaffManager(ctx, args.formId);
    const email = args.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error("Invalid email");
    }
    for (const locationId of args.allowedLocationIds) {
      const loc = await ctx.db.get("formLocations", locationId);
      if (!loc || loc.formId !== args.formId) {
        throw new Error("Allowed location does not belong to this form");
      }
    }
    const existing = (
      await ctx.db
        .query("invites")
        .withIndex("by_email", (q) => q.eq("email", email))
        .collect()
    ).filter((r) => r.acceptedAt === undefined);
    for (const inv of existing) {
      if (inv.expiresAt > Date.now()) {
        throw new Error("An active invite already exists for this email");
      }
      await ctx.db.delete(inv._id);
    }
    const inviteId = await ctx.db.insert("invites", {
      email,
      role: "operator",
      operatorFormId: args.formId,
      operatorStaffRole: args.staffRole,
      operatorAllowedActions: args.allowedActions,
      operatorAllowedLocationIds: args.allowedLocationIds,
      operatorAllStations: args.allStations ?? false,
      createdBy: access.profile._id,
      expiresAt: Date.now() + 30 * 24 * 60 * 60 * 1000,
    });
    await ctx.scheduler.runAfter(0, internal.email.sendInviteEmail, {
      to: email,
      role: "operator",
      locale: access.profile.preferredLocale,
    });
    return inviteId;
  },
});

/**
 * Bulk operator invites: one assignment payload applied to many emails.
 * Each invite is created and mailed independently; per-email failures
 * (invalid address, duplicate active invite) are reported, not fatal.
 * Capped at 100 emails per call.
 */
export const bulkInviteOperators = mutation({
  args: {
    formId: v.id("forms"),
    emails: v.array(v.string()),
    staffRole: v.union(v.literal("operator"), v.literal("lead")),
    allowedActions: v.array(operatorActionValidator),
    allowedLocationIds: v.array(v.id("formLocations")),
    allStations: v.optional(v.boolean()),
  },
  returns: v.object({
    created: v.array(v.id("invites")),
    failed: v.array(v.object({ email: v.string(), reason: v.string() })),
  }),
  handler: async (ctx, args) => {
    const access = await requireStaffManager(ctx, args.formId);
    if (args.emails.length > 100) {
      throw new Error("At most 100 emails per bulk invite");
    }
    for (const locationId of args.allowedLocationIds) {
      const loc = await ctx.db.get("formLocations", locationId);
      if (!loc || loc.formId !== args.formId) {
        throw new Error("Allowed location does not belong to this form");
      }
    }
    const created: Array<Id<"invites">> = [];
    const failed: Array<{ email: string; reason: string }> = [];
    const seen = new Set<string>();
    for (const raw of args.emails) {
      const email = raw.trim().toLowerCase();
      if (!email) continue;
      if (seen.has(email)) {
        failed.push({ email, reason: "duplicate in list" });
        continue;
      }
      seen.add(email);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        failed.push({ email, reason: "invalid email" });
        continue;
      }
      const existing = (
        await ctx.db
          .query("invites")
          .withIndex("by_email", (q) => q.eq("email", email))
          .collect()
      ).filter((r) => r.acceptedAt === undefined);
      let blocked = false;
      for (const inv of existing) {
        if (inv.expiresAt > Date.now()) {
          blocked = true;
          break;
        }
        await ctx.db.delete(inv._id);
      }
      if (blocked) {
        failed.push({ email, reason: "active invite already exists" });
        continue;
      }
      const inviteId = await ctx.db.insert("invites", {
        email,
        role: "operator",
        operatorFormId: args.formId,
        operatorStaffRole: args.staffRole,
        operatorAllowedActions: args.allowedActions,
        operatorAllowedLocationIds: args.allowedLocationIds,
        operatorAllStations: args.allStations ?? false,
        createdBy: access.profile._id,
        expiresAt: Date.now() + 30 * 24 * 60 * 60 * 1000,
      });
      created.push(inviteId);
      await ctx.scheduler.runAfter(0, internal.email.sendInviteEmail, {
        to: email,
        role: "operator",
        locale: access.profile.preferredLocale,
      });
    }
    return { created, failed };
  },
});

export const listPendingInvites = query({
  args: { formId: v.id("forms") },
  returns: v.array(
    v.object({
      _id: v.id("invites"),
      email: v.string(),
      expiresAt: v.number(),
      staffRole: v.union(v.literal("operator"), v.literal("lead")),
    }),
  ),
  handler: async (ctx, { formId }) => {
    await requireStaffManager(ctx, formId);
    const rows = await ctx.db.query("invites").collect();
    return rows
      .filter(
        (r) =>
          r.operatorFormId === formId &&
          r.acceptedAt === undefined &&
          r.expiresAt > Date.now(),
      )
      .map((r) => ({
        _id: r._id,
        email: r.email,
        expiresAt: r.expiresAt,
        staffRole: r.operatorStaffRole ?? ("operator" as const),
      }));
  },
});

export const revokeOperatorInvite = mutation({
  args: { id: v.id("invites") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const inv = await ctx.db.get("invites", id);
    if (inv === null) return null;
    if (!inv.operatorFormId) throw new Error("Not an operator invite");
    await requireStaffManager(ctx, inv.operatorFormId);
    await ctx.db.delete(id);
    return null;
  },
});

export const resendOperatorInvite = mutation({
  args: { id: v.id("invites") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const inv = await ctx.db.get("invites", id);
    if (inv === null) throw new Error("Invite not found");
    if (!inv.operatorFormId) throw new Error("Not an operator invite");
    const access = await requireStaffManager(ctx, inv.operatorFormId);
    await ctx.db.patch(id, { expiresAt: Date.now() + 30 * 24 * 60 * 60 * 1000 });
    await ctx.scheduler.runAfter(0, internal.email.sendInviteEmail, {
      to: inv.email,
      role: "operator",
      locale: access.profile.preferredLocale,
    });
    return null;
  },
});

export const swapLocations = mutation({
  args: {
    formId: v.id("forms"),
    idA: v.id("formLocations"),
    idB: v.id("formLocations"),
  },
  returns: v.null(),
  handler: async (ctx, { formId, idA, idB }) => {
    const access = await requireStaffForm(ctx, formId);
    if (!access.isLead) throw new ConvexError({ code: "FORBIDDEN", message: "Lead only" });
    const a = await ctx.db.get("formLocations", idA);
    const b = await ctx.db.get("formLocations", idB);
    if (!a || !b || a.formId !== formId || b.formId !== formId) {
      throw new Error("Location does not belong to this form");
    }
    await ctx.db.patch(a._id, { sortOrder: b.sortOrder });
    await ctx.db.patch(b._id, { sortOrder: a.sortOrder });
    return null;
  },
});

export const removeLocation = mutation({
  args: { id: v.id("formLocations") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const loc = await ctx.db.get("formLocations", id);
    if (loc === null) return null;
    await requireStaffManager(ctx, loc.formId);
    const staffRows = await ctx.db
      .query("formStaff")
      .withIndex("by_form_user", (q) => q.eq("formId", loc.formId))
      .take(500);
    for (const row of staffRows) {
      if (row.allowedLocationIds.includes(id)) {
        await ctx.db.patch(row._id, {
          allowedLocationIds: row.allowedLocationIds.filter((l) => l !== id),
        });
      }
    }
    const regs = await ctx.db
      .query("registrations")
      .withIndex("by_form_created", (q) => q.eq("formId", loc.formId))
      .take(5000);
    for (const reg of regs) {
      if (reg.operatorState?.currentLocationId === id) {
        await ctx.db.patch(reg._id, {
          operatorState: {
            ...reg.operatorState,
            currentLocationId: undefined,
            updatedAt: Date.now(),
          },
        });
      }
    }
    const pendingInvites = await ctx.db.query("invites").collect();
    for (const inv of pendingInvites) {
      if (inv.operatorAllowedLocationIds?.includes(id)) {
        await ctx.db.patch(inv._id, {
          operatorAllowedLocationIds: inv.operatorAllowedLocationIds.filter((l) => l !== id),
        });
      }
    }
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
      .take(100);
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
    // Emergency broadcasts are available to any form staff (old parity);
    // deleting broadcasts stays lead-only.
    const access = await requireStaffForm(ctx, formId);
    const trimmed = message.trim();
    if (!trimmed) throw new Error("Message is required");
    if (trimmed.length > 500) throw new Error("Broadcast message is too long (max 500 characters)");
    return await ctx.db.insert("broadcasts", {
      formId,
      message: trimmed,
      createdBy: access.profile._id,
      createdAt: Date.now(),
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
    });
  },
});

export const deleteBroadcast = mutation({
  args: { id: v.id("broadcasts") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const row = await ctx.db.get("broadcasts", id);
    if (row === null) return null;
    const access = await requireStaffForm(ctx, row.formId);
    if (!access.isLead) throw new ConvexError({ code: "FORBIDDEN", message: "Lead only" });
    await ctx.db.delete(id);
    return null;
  },
});

/** Caller's staff scope for a form (UI gating + OCR action authorization). */
export const myStaff = query({
  args: { formId: v.id("forms") },
  returns: v.union(
    v.object({
      userId: v.id("users"),
      isLead: v.boolean(),
      isAdminScope: v.boolean(),
      merchEnabled: v.boolean(),
      allowedActions: v.array(operatorActionValidator),
      allowedLocationIds: v.array(v.id("formLocations")),
      allStations: v.boolean(),
    }),
    v.null(),
  ),
  handler: async (ctx, { formId }) => {
    const access = await staffForForm(ctx, formId);
    if (access === null) return null;
    const form = await ctx.db.get("forms", formId);
    return {
      userId: access.profile._id,
      isAdminScope: access.staff === null,
      merchEnabled: form?.settings.merchEnabled !== false,
      isLead: access.isLead,
      allowedActions: access.staff?.allowedActions ?? [
        "check_in",
        "payment",
        "merch",
        "location",
      ],
      allowedLocationIds: access.staff?.allowedLocationIds ?? [],
      allStations: access.staff === null || access.staff.allStations === true,
    };
  },
});

/** Upload URL for an OCR ID photo (staff only; blob deleted after OCR). */
const OCR_INTENT_FRESH_MS = 30 * 60 * 1000;
const OCR_INTENT_TTL_MS = 30 * 60 * 1000;
const OCR_MAX_BYTES = 10 * 1024 * 1024;

/**
 * Bind a staff OCR photo blob to this operator and form. Called right
 * after the storage POST; extractIdText refuses blobs without a live
 * intent, so a known storage ID cannot be used to burn AI quota or
 * delete someone else's file.
 */
export const registerOcrIntent = mutation({
  args: { formId: v.id("forms"), storageId: v.id("_storage") },
  returns: v.null(),
  handler: async (ctx, { formId, storageId }) => {
    const access = await requireStaffForm(ctx, formId);
    const meta = await ctx.db.system.get("_storage", storageId);
    if (!meta) throw new Error("Uploaded photo not found");
    if (meta._creationTime < Date.now() - OCR_INTENT_FRESH_MS) {
      throw new ConvexError({ code: "VALIDATION", message: "Upload is too old; please take the photo again" });
    }
    const scopeKey = `ocr:${access.profile._id}:${formId}`;
    const existing = await ctx.db
      .query("uploadIntents")
      .withIndex("by_storage", (q) => q.eq("storageId", storageId))
      .collect();
    if (existing.some((r) => r.scopeKey === scopeKey)) return null;
    const refs = await storageReferenceCount(ctx, storageId, {
      excludeUploadIntents: true,
    });
    if (refs > 0) {
      throw new ConvexError({
        code: "VALIDATION",
        message: "File is already in use",
      });
    }
    await ctx.db.insert("uploadIntents", {
      storageId,
      scopeKey,
      formId,
      purpose: "ocr",
      createdAt: Date.now(),
      expiresAt: Date.now() + OCR_INTENT_TTL_MS,
    });
    return null;
  },
});

/**
 * Gate for extractIdText: verifies the OCR intent, spends one rate-limit
 * token for this operator, and validates size/type before any AI call.
 */
export const consumeOcr = mutation({
  args: { formId: v.id("forms"), storageId: v.id("_storage") },
  returns: v.null(),
  handler: async (ctx, { formId, storageId }) => {
    const access = await requireStaffForm(ctx, formId);
    const scopeKey = `ocr:${access.profile._id}:${formId}`;
    const rows = await ctx.db
      .query("uploadIntents")
      .withIndex("by_storage", (q) => q.eq("storageId", storageId))
      .collect();
    const intent = rows.find((r) => r.scopeKey === scopeKey && r.expiresAt > Date.now());
    if (!intent) {
      throw new ConvexError({ code: "FORBIDDEN", message: "Upload was not registered for OCR" });
    }
    const meta = await getStorageMetadata(ctx, storageId);
    if (meta && (meta.size > OCR_MAX_BYTES || (meta.contentType !== null && !meta.contentType.startsWith("image/")))) {
      throw new ConvexError({ code: "VALIDATION", message: "Photo must be an image under 10 MB" });
    }
    await consume(ctx, "operatorOcr", String(access.profile._id));
    await ctx.db.delete(intent._id);
    return null;
  },
});

export const blobRefCountExcludingIntents = internalQuery({
  args: { storageId: v.id("_storage") },
  returns: v.number(),
  handler: async (ctx, { storageId }) =>
    await storageReferenceCount(ctx, storageId, {
      excludeUploadIntents: true,
    }),
});

export const generateOcrUploadUrl = mutation({
  args: { formId: v.id("forms") },
  returns: v.string(),
  handler: async (ctx, { formId }) => {
    await requireStaffForm(ctx, formId);
    return await ctx.storage.generateUploadUrl();
  },
});

/**
 * Committee desk list (participants.csv essence): rows are parsed
 * client-side from the uploaded CSV and upserted by normalized name.
 * Columns follow the old file: participant number, full name, desk
 * number in column 5 when present.
 */
export const importDeskNumbers = mutation({
  args: {
    formId: v.id("forms"),
    rows: v.array(
      v.object({
        name: v.string(),
        participantNumber: v.string(),
        deskNumber: v.string(),
      }),
    ),
  },
  returns: v.object({ imported: v.number() }),
  handler: async (ctx, { formId, rows }) => {
    const access = await requireStaffForm(ctx, formId);
    if (!access.isLead) throw new ConvexError({ code: "FORBIDDEN", message: "Lead only" });
    if (rows.length > 5000) {
      throw new Error("Too many rows in one import (max 5000)");
    }
    let imported = 0;
    for (const row of rows) {
      const normalizedName = normalizeDeskName(row.name);
      if (!normalizedName) continue;
      const existing = await ctx.db
        .query("participantDeskNumbers")
        .withIndex("by_form_name", (q) =>
          q.eq("formId", formId).eq("normalizedName", normalizedName),
        )
        .unique();
      // Blank cells on re-import preserve stored values instead of
      // wiping desk assignments with a partial CSV.
      const fields = {
        participantNumber:
          row.participantNumber.slice(0, 100) || existing?.participantNumber || "",
        deskNumber:
          row.deskNumber.slice(0, 100) || existing?.deskNumber || "",
      };
      if (existing) {
        await ctx.db.patch(existing._id, fields);
      } else {
        await ctx.db.insert("participantDeskNumbers", {
          formId,
          normalizedName,
          ...fields,
        });
      }
      imported += 1;
    }
    return { imported };
  },
});

export const deskNumberCount = query({
  args: { formId: v.id("forms") },
  returns: v.number(),
  handler: async (ctx, { formId }) => {
    await requireStaffForm(ctx, formId);
    const rows = await ctx.db
      .query("participantDeskNumbers")
      .withIndex("by_form_name", (q) => q.eq("formId", formId))
      .take(5000);
    return rows.length;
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
      deskNumber: v.union(v.string(), v.null()),
      externalParticipantNumber: v.union(v.string(), v.null()),
    }),
  ),
  handler: async (ctx, { formId }) => {
    await requireStaffManager(ctx, formId);
    const rows = await ctx.db
      .query("registrations")
      .withIndex("by_form_created", (q) => q.eq("formId", formId))
      .order("asc")
      .take(5000);
    const desks = await ctx.db
      .query("participantDeskNumbers")
      .withIndex("by_form_name", (q) => q.eq("formId", formId))
      .take(5000);
    const deskByName = new Map(desks.map((d) => [d.normalizedName, d]));
    return rows.map((r) => {
      const desk = deskByName.get(normalizeDeskName(r.identity.name));
      return {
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
        deskNumber: desk?.deskNumber ?? null,
        externalParticipantNumber: desk?.participantNumber ?? null,
      };
    });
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
      note: v.string(),
    }),
  ),
  handler: async (ctx, { formId }) => {
    await requireStaffManager(ctx, formId);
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
        note: ev.note ?? "",
      });
    }
    return out;
  },
});
