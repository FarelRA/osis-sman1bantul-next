import { v } from "convex/values";

/** Locales supported in v1. Adding one = routing + this union + messages (plan §6.1). */
export const localeValidator = v.union(v.literal("id"), v.literal("en"));
export type Locale = "id" | "en";
export const DEFAULT_LOCALE: Locale = "id";

/** Pattern B (plan §6.1): ID required, EN optional with ID fallback. */
export const localizedStringValidator = v.object({
  id: v.string(),
  en: v.optional(v.string()),
});
export type LocalizedString = { id: string; en?: string };

export function pickLocalized(value: LocalizedString, locale: Locale): string {
  if (locale === "en" && value.en) return value.en;
  return value.id;
}

export const fieldTypeValidator = v.union(
  v.literal("text"),
  v.literal("textarea"),
  v.literal("number"),
  v.literal("email"),
  v.literal("phone"),
  v.literal("select"),
  v.literal("radio"),
  v.literal("checkbox"),
  v.literal("date"),
  v.literal("file"),
);
export type FieldType = typeof fieldTypeValidator.type;

export const fieldDefValidator = v.object({
  id: v.string(),
  key: v.string(),
  label: localizedStringValidator,
  type: fieldTypeValidator,
  required: v.boolean(),
  placeholder: v.optional(localizedStringValidator),
  helpText: v.optional(localizedStringValidator),
  options: v.optional(
    v.array(
      v.object({ value: v.string(), label: localizedStringValidator }),
    ),
  ),
  validation: v.optional(
    v.object({
      minLength: v.optional(v.number()),
      maxLength: v.optional(v.number()),
      min: v.optional(v.number()),
      max: v.optional(v.number()),
    }),
  ),
});
export type FieldDef = typeof fieldDefValidator.type;

export const stepDefValidator = v.object({
  id: v.string(),
  title: localizedStringValidator,
  description: v.optional(localizedStringValidator),
  fields: v.array(fieldDefValidator),
});
export type StepDef = typeof stepDefValidator.type;

export const bankAccountValidator = v.object({
  bankName: v.string(),
  accountNumber: v.string(),
  accountHolder: v.string(),
});

export const formSettingsValidator = v.object({
  documentVerification: v.optional(
    v.object({
      title: localizedStringValidator,
      aiVerify: v.boolean(),
      maxAttempts: v.number(),
      timeoutSec: v.number(),
    }),
  ),
  payment: v.optional(
    v.object({
      feeIDR: v.number(),
      onlineEnabled: v.boolean(),
      offlineEnabled: v.boolean(),
      accounts: v.array(bankAccountValidator),
      offline: v.optional(
        v.object({
          location: v.string(),
          hours: v.string(),
          deadline: v.number(),
        }),
      ),
      timeoutSec: v.number(),
      aiVerify: v.boolean(),
      maxAttempts: v.number(),
      whatsappGroupLink: v.optional(v.string()),
      completionMessage: localizedStringValidator,
      eventPdfStorageId: v.optional(v.id("_storage")),
    }),
  ),
  assignment: v.optional(
    v.object({
      classes: v.array(v.object({ name: v.string(), max: v.number() })),
      gates: v.array(v.object({ name: v.string(), max: v.number() })),
      specialNeeds: v.optional(
        v.object({
          fieldKey: v.string(),
          value: v.string(),
          className: v.string(),
          gateName: v.string(),
        }),
      ),
    }),
  ),
  merchEnabled: v.optional(v.boolean()),
  requireApproval: v.optional(v.boolean()),
  completionMessage: v.optional(localizedStringValidator),
  whatsappGroupLink: v.optional(v.string()),
  eventPdfStorageId: v.optional(v.id("_storage")),
  uniqueFieldKeys: v.array(v.string()),
  identityFieldKeys: v.object({
    name: v.string(),
    phone: v.optional(v.string()),
    studentNumber: v.optional(v.string()),
  }),
  stepTimeoutSec: v.number(),
});
export type FormSettings = typeof formSettingsValidator.type;

export const registrationDataValueValidator = v.union(
  v.string(),
  v.number(),
  v.boolean(),
  v.array(v.string()),
);
export type RegistrationDataValue = typeof registrationDataValueValidator.type;

export const registrationStatusValidator = v.union(
  v.literal("in_progress"),
  v.literal("awaiting_document"),
  v.literal("awaiting_payment_online"),
  v.literal("awaiting_payment_offline"),
  v.literal("verified"),
  v.literal("pending_review"),
  v.literal("rejected"),
  v.literal("expired"),
  v.literal("failed"),
);
export type RegistrationStatus = typeof registrationStatusValidator.type;

export const roleValidator = v.union(
  v.literal("pending"),
  v.literal("site_admin"),
  v.literal("form_admin"),
  v.literal("operator"),
);
export type Role = typeof roleValidator.type;

export const operatorActionValidator = v.union(
  v.literal("check_in"),
  v.literal("payment"),
  v.literal("merch"),
  v.literal("location"),
);
export type OperatorAction = typeof operatorActionValidator.type;


export const slugValidator = v.string();

export const contactValidator = v.object({
  email: v.optional(v.string()),
  instagram: v.optional(v.string()),
  tiktok: v.optional(v.string()),
  facebook: v.optional(v.string()),
  whatsapp: v.optional(v.string()),
});

export const socialLinkValidator = v.object({
  label: v.string(),
  url: v.string(),
});

export const twibbonFieldValidator = v.object({
  key: v.string(),
  label: v.string(),
  placeholder: v.string(),
});
