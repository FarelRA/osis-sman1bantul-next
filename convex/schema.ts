import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  contactValidator,
  formSettingsValidator,
  localeValidator,
  localizedStringValidator,
  operatorActionValidator,
  registrationDataValueValidator,
  registrationStatusValidator,
  roleValidator,
  socialLinkValidator,
  stepDefValidator,
  twibbonFieldValidator,
} from "./lib/validators";

// Full schema per docs/IMPLEMENTATION_PLAN.md §8.1 (written in M1 to avoid
// schema churn later; tables are populated milestone by milestone).
export default defineSchema({
  // --- identity -------------------------------------------------------------
  users: defineTable({
    name: v.optional(v.string()),
    role: roleValidator,
    preferredLocale: localeValidator,
    lastSignInAt: v.optional(v.number()),
  }),

  // Short-lived proof that password step-up happened for passkey
  // enrolment start; finishEnrollPasskey consumes it (single use).
  passkeyStepUps: defineTable({
    userId: v.id("users"),
    expiresAt: v.number(),
    challengeHash: v.optional(v.string()),
  }).index("by_user", ["userId"]),

  // Proof of ownership for an uploaded blob: bound at upload time to a
  // registration claim (registrant uploads) or a staff operator (OCR).
  // Attach/OCR paths require a matching unexpired intent before they may
  // reference or delete the blob, so a known storage ID alone (public
  // content images expose theirs in URLs) cannot hijack or delete it.
  uploadIntents: defineTable({
    storageId: v.id("_storage"),
    scopeKey: v.string(),
    formId: v.id("forms"),
    purpose: v.union(v.literal("registration"), v.literal("ocr")),
    createdAt: v.number(),
    expiresAt: v.number(),
  })
    .index("by_storage", ["storageId"])
    .index("by_scope", ["scopeKey"]),

  // Personalization captured at register/login (and synced while signed
  // in) so auth emails speak the user's language, link back to the domain
  // they visited, and match their theme. Keyed by normalized email because
  // the registration email is sent before any profile row exists.
  emailPreferences: defineTable({
    email: v.string(),
    locale: localeValidator,
    theme: v.union(v.literal("light"), v.literal("dark"), v.literal("system")),
    origin: v.string(),
    updatedAt: v.number(),
  }).index("by_email", ["email"]),

  invites: defineTable({
    email: v.string(),
    role: v.union(
      v.literal("site_admin"),
      v.literal("form_admin"),
      v.literal("operator"),
    ),
    // Operator invites carry their staff assignment so claimRole can
    // create the formStaff row when the invite is accepted.
    operatorFormId: v.optional(v.id("forms")),
    operatorStaffRole: v.optional(v.union(v.literal("operator"), v.literal("lead"))),
    operatorAllowedActions: v.optional(v.array(operatorActionValidator)),
    operatorAllowedLocationIds: v.optional(v.array(v.id("formLocations"))),
    operatorAllStations: v.optional(v.boolean()),
    createdBy: v.id("users"),
    expiresAt: v.number(),
    acceptedAt: v.optional(v.number()),
    acceptedUserId: v.optional(v.id("users")),
  })
    .index("by_email", ["email"])
    .index("by_created_by", ["createdBy"])
    .index("by_accepted_user", ["acceptedUserId"]),

  // --- site content (Pattern A translations, plan §6.1) ---------------------
  siteSettings: defineTable({
    locale: localeValidator,
    name: v.string(),
    tagline: v.optional(v.string()),
    vision: v.optional(v.string()),
    mission: v.optional(v.string()),
    aboutMarkdown: v.optional(v.string()),
    contact: contactValidator,
    address: v.optional(v.string()),
    activities: v.optional(
      v.array(v.object({ title: v.string(), description: v.string() })),
    ),
  }).index("by_locale", ["locale"]),

  divisions: defineTable({
    kind: v.union(v.literal("core"), v.literal("division")),
    number: v.optional(v.number()),
    imageStorageId: v.optional(v.id("_storage")),
    teamPhotoStorageId: v.optional(v.id("_storage")),
    sortOrder: v.number(),
  }).index("by_kind_order", ["kind", "sortOrder"]),

  divisionTranslations: defineTable({
    divisionId: v.id("divisions"),
    locale: localeValidator,
    slug: v.string(),
    name: v.string(),
    description: v.string(),
    vision: v.optional(v.string()),
    mission: v.optional(v.string()),
  })
    .index("by_entity_locale", ["divisionId", "locale"])
    .index("by_locale_slug", ["locale", "slug"]),

  members: defineTable({
    divisionId: v.id("divisions"),
    name: v.string(),
    roleKey: v.union(
      v.literal("chair"),
      v.literal("vice_chair"),
      v.literal("secretary"),
      v.literal("treasurer"),
      v.literal("coordinator"),
      v.literal("member"),
    ),
    customRole: v.optional(v.string()),
    photoStorageId: v.optional(v.id("_storage")),
    instagram: v.optional(v.string()),
    sortOrder: v.number(),
  }).index("by_division", ["divisionId", "sortOrder"]),

  programs: defineTable({
    divisionId: v.optional(v.id("divisions")),
    sortOrder: v.number(),
    role: v.optional(v.string()),
  }).index("by_division", ["divisionId", "sortOrder"]),

  programTranslations: defineTable({
    programId: v.id("programs"),
    locale: localeValidator,
    title: v.string(),
    description: v.string(),
  }).index("by_entity_locale", ["programId", "locale"]),

  organizations: defineTable({
    kind: v.union(v.literal("club"), v.literal("community")),
    category: v.optional(v.string()),
    memberCount: v.optional(v.number()),
    imageStorageId: v.optional(v.id("_storage")),
    logoStorageId: v.optional(v.id("_storage")),
    socials: v.array(socialLinkValidator),
    published: v.boolean(),
    sortOrder: v.number(),
  })
    .index("by_kind_published", ["kind", "published", "sortOrder"]),

  organizationTranslations: defineTable({
    organizationId: v.id("organizations"),
    locale: localeValidator,
    slug: v.string(),
    name: v.string(),
    tagline: v.optional(v.string()),
    description: v.string(),
    content: v.optional(v.string()),
    membersNote: v.optional(v.string()),
    activities: v.array(v.string()),
  })
    .index("by_entity_locale", ["organizationId", "locale"])
    .index("by_locale_slug", ["locale", "slug"]),

  events: defineTable({
    date: v.number(),
    location: v.optional(v.string()),
    imageStorageId: v.optional(v.id("_storage")),
    status: v.union(v.literal("upcoming"), v.literal("done")),
    published: v.boolean(),
    formSlug: v.optional(v.string()),
    rsvpEnabled: v.boolean(),
  }).index("by_published_date", ["published", "date"]),

  eventTranslations: defineTable({
    eventId: v.id("events"),
    locale: localeValidator,
    slug: v.string(),
    title: v.string(),
    description: v.string(),
    contentMarkdown: v.optional(v.string()),
  })
    .index("by_entity_locale", ["eventId", "locale"])
    .index("by_locale_slug", ["locale", "slug"]),

  posts: defineTable({
    category: v.string(),
    authorName: v.string(),
    coverStorageId: v.optional(v.id("_storage")),
    publishedAt: v.optional(v.number()),
    tags: v.array(v.string()),
  }).index("by_published_at", ["publishedAt"]),

  postTranslations: defineTable({
    postId: v.id("posts"),
    locale: localeValidator,
    slug: v.string(),
    title: v.string(),
    excerpt: v.string(),
    contentMarkdown: v.string(),
  })
    .index("by_entity_locale", ["postId", "locale"])
    .index("by_locale_slug", ["locale", "slug"]),

  twibbons: defineTable({
    frameStorageId: v.id("_storage"),
    published: v.boolean(),
    sortOrder: v.number(),
  }).index("by_published_order", ["published", "sortOrder"]),

  twibbonTranslations: defineTable({
    twibbonId: v.id("twibbons"),
    locale: localeValidator,
    slug: v.string(),
    name: v.string(),
    captionTemplate: v.string(),
    fields: v.array(twibbonFieldValidator),
  })
    .index("by_entity_locale", ["twibbonId", "locale"])
    .index("by_locale_slug", ["locale", "slug"]),

  // --- forms & registrations (plan §8.3/§8.4) --------------------------------
  forms: defineTable({
    slug: v.string(),
    title: localizedStringValidator,
    description: v.optional(localizedStringValidator),
    status: v.union(
      v.literal("active"),
      v.literal("paused"),
      v.literal("archived"),
    ),
    quota: v.number(),
    opensAt: v.optional(v.number()),
    closesAt: v.optional(v.number()),
    context: v.optional(
      v.object({
        kind: v.union(
          v.literal("event"),
          v.literal("organization"),
          v.literal("standalone"),
        ),
        refId: v.optional(v.string()),
      }),
    ),
    steps: v.array(stepDefValidator),
    settings: formSettingsValidator,
    createdBy: v.id("users"),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_slug", ["slug"]).index("by_created_by", ["createdBy"]),

  registrations: defineTable({
    formId: v.id("forms"),
    code: v.string(),
    claimTokenHash: v.string(),
    attemptKey: v.optional(v.string()),
    step0Submitted: v.optional(v.boolean()),
    status: registrationStatusValidator,
    currentStepIndex: v.number(),
    data: v.record(v.string(), registrationDataValueValidator),
    identity: v.object({
      name: v.string(),
      phone: v.optional(v.string()),
      studentNumber: v.optional(v.string()),
    }),
    operatorState: v.optional(
      v.object({
        checkedInAt: v.optional(v.number()),
        checkedInBy: v.optional(v.id("users")),
        paymentVerifiedAt: v.optional(v.number()),
        merchGivenAt: v.optional(v.number()),
        merchGivenBy: v.optional(v.id("users")),
        currentLocationId: v.optional(v.id("formLocations")),
        updatedAt: v.number(),
      }),
    ),
    documentStorageId: v.optional(v.id("_storage")),
    paymentProofStorageId: v.optional(v.id("_storage")),
    paymentMethod: v.optional(
      v.union(v.literal("online"), v.literal("offline")),
    ),
    aiAttempts: v.object({ document: v.number(), payment: v.number() }),
    assignedClass: v.optional(v.string()),
    assignedGate: v.optional(v.string()),
    reviewerNote: v.optional(v.string()),
    expiresAt: v.optional(v.number()),
    stageEnteredAt: v.optional(v.number()),
    expiryJobId: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    completedAt: v.optional(v.number()),
  })
    .index("by_form_status", ["formId", "status"])
    .index("by_form_code", ["formId", "code"])
    .index("by_code", ["code"])
    .index("by_expiry", ["expiresAt"])
    .index("by_form_created", ["formId", "createdAt"])
    .index("by_status_created", ["status", "createdAt"])
    .index("by_form_attempt", ["formId", "attemptKey"]),

  restoreTokens: defineTable({
    tokenHash: v.string(),
    registrationId: v.id("registrations"),
    expiresAt: v.number(),
    usedAt: v.optional(v.number()),
  })
    .index("by_hash", ["tokenHash"])
    .index("by_registration", ["registrationId"]),

  registrationValues: defineTable({
    registrationId: v.id("registrations"),
    formId: v.id("forms"),
    fieldKey: v.string(),
    normalizedValue: v.string(),
    displayValue: v.string(),
  })
    .index("by_form_field_value", ["formId", "fieldKey", "normalizedValue"])
    .index("by_registration", ["registrationId"]),

  registrationEvents: defineTable({
    registrationId: v.id("registrations"),
    formId: v.id("forms"),
    type: v.union(
      v.literal("created"),
      v.literal("step_saved"),
      v.literal("status_changed"),
      v.literal("document_uploaded"),
      v.literal("payment_uploaded"),
      v.literal("ai_verified"),
      v.literal("ai_rejected"),
      v.literal("approved"),
      v.literal("rejected"),
      v.literal("expired"),
      v.literal("assigned"),
      v.literal("note"),
    ),
    actorKind: v.union(
      v.literal("public"),
      v.literal("admin"),
      v.literal("operator"),
      v.literal("system"),
      v.literal("ai"),
    ),
    actorId: v.optional(v.id("users")),
    fromStatus: v.optional(registrationStatusValidator),
    toStatus: v.optional(registrationStatusValidator),
    detail: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_registration", ["registrationId", "createdAt"])
    .index("by_form_created", ["formId", "createdAt"])
    .index("by_actor", ["actorId"]),

  aiVerifications: defineTable({
    registrationId: v.id("registrations"),
    kind: v.union(v.literal("student_id"), v.literal("payment")),
    status: v.union(
      v.literal("passed"),
      v.literal("failed"),
      v.literal("error"),
    ),
    confidence: v.number(),
    checks: v.record(v.string(), v.boolean()),
    detected: v.record(v.string(), v.union(v.string(), v.null())),
    issues: v.array(v.string()),
    model: v.string(),
    storageId: v.optional(v.id("_storage")),
    createdAt: v.number(),
  }).index("by_registration", ["registrationId", "createdAt"]),

  // --- operator domain (event-day console, under /dashboard) ------------------
  // Per-form ownership for form_admin users (owner decision 2026-12-15).
  // A form_admin may act only on forms they are assigned to; site_admin
  // bypasses. Legacy behaviour was a global form_admin role.
  formAdmins: defineTable({
    formId: v.id("forms"),
    userId: v.id("users"),
    createdBy: v.id("users"),
    createdAt: v.number(),
  })
    .index("by_form_user", ["formId", "userId"])
    .index("by_user", ["userId"]),

  formStaff: defineTable({
    formId: v.id("forms"),
    userId: v.id("users"),
    role: v.union(v.literal("operator"), v.literal("lead")),
    allowedActions: v.array(operatorActionValidator),
    allowedLocationIds: v.array(v.id("formLocations")),
    // Fail-closed stations: empty allowedLocationIds now means NO
    // stations unless allStations is explicitly true (owner decision
    // 2026-12-15). Legacy rows without the flag are treated as
    // restricted and must be re-granted by a lead.
    allStations: v.optional(v.boolean()),
    active: v.boolean(),
  })
    .index("by_form_user", ["formId", "userId"])
    .index("by_user", ["userId"]),

  formLocations: defineTable({
    formId: v.id("forms"),
    name: v.string(),
    sortOrder: v.number(),
  }).index("by_form", ["formId", "sortOrder"]),

  operatorEvents: defineTable({
    formId: v.id("forms"),
    registrationId: v.id("registrations"),
    type: v.union(
      v.literal("check_in"),
      v.literal("payment_verified"),
      v.literal("payment_denied"),
      v.literal("merch_given"),
      v.literal("location_enter"),
      v.literal("location_exit"),
    ),
    operatorUserId: v.id("users"),
    locationId: v.optional(v.id("formLocations")),
    note: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_form_created", ["formId", "createdAt"])
    .index("by_form_type_created", ["formId", "type", "createdAt"])
    .index("by_registration", ["registrationId", "createdAt"]),

  broadcasts: defineTable({
    formId: v.id("forms"),
    message: v.string(),
    createdBy: v.id("users"),
    createdAt: v.number(),
    expiresAt: v.optional(v.number()),
  }).index("by_form_created", ["formId", "createdAt"]),

  // Desk/participant numbers imported from the committee CSV
  // (columns: participant number, full name, ..., desk number).
  participantDeskNumbers: defineTable({
    formId: v.id("forms"),
    normalizedName: v.string(),
    participantNumber: v.string(),
    deskNumber: v.string(),
  }).index("by_form_name", ["formId", "normalizedName"]),

  // --- misc -------------------------------------------------------------------
  eventRsvps: defineTable({
    eventId: v.id("events"),
    name: v.string(),
    attendance: v.union(
      v.literal("yes"),
      v.literal("maybe"),
      v.literal("no"),
    ),
    guests: v.number(),
    phone: v.optional(v.string()),
    message: v.optional(v.string()),
    generation: v.optional(v.string()),
    checkedInAt: v.optional(v.number()),
    checkedOutAt: v.optional(v.number()),
    createdAt: v.number(),
  }).index("by_event", ["eventId", "createdAt"]),

  mediaAssets: defineTable({
    storageId: v.id("_storage"),
    name: v.string(),
    mimeType: v.string(),
    size: v.number(),
    uploadedBy: v.id("users"),
    createdAt: v.number(),
    alt: v.optional(v.string()),
  })
    .index("by_created", ["createdAt"])
    .index("by_uploaded_by", ["uploadedBy"]),

  // Denormalized quota counter per form (owner decision: harden
  // immediately). `counted` = quota-consuming registrations; kept in
  // sync on every status/entry transition. Rebuildable from registrations.
  quotaCounters: defineTable({
    formId: v.id("forms"),
    counted: v.number(),
    updatedAt: v.number(),
  }).index("by_form", ["formId"]),

  pageViews: defineTable({
    path: v.string(),
    referrerHost: v.optional(v.string()),
    utm: v.optional(
      v.object({
        source: v.optional(v.string()),
        medium: v.optional(v.string()),
        campaign: v.optional(v.string()),
      }),
    ),
    day: v.string(),
    // Restored IP analytics (owner decision 2026-12-15): hashed IP for
    // unique-visitor counts plus the raw address and user agent for
    // the admin recent-visits log. Pruned with the table at 180 days.
    ipHash: v.optional(v.string()),
    ip: v.optional(v.string()),
    userAgent: v.optional(v.string()),
    hour: v.optional(v.string()),
  })
    .index("by_day", ["day"])
    .index("by_day_hour", ["day", "hour"]),

});
