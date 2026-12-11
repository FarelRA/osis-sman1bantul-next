import { z } from "zod";
import type { FieldDef } from "@/convex/lib/validators";
import { isRealCalendarDate, normalizePhone } from "@/convex/lib/formValidation";

/** Client zod mirror of the pure server validator (parity-tested). */
export type FieldMessages = {
  required: string;
  invalidEmail: string;
  invalidPhone: string;
  invalidNumber: string;
  invalidOption: string;
  tooShort: string;
  tooLong: string;
  tooSmall: string;
  tooLarge: string;
  invalidDate: string;
};

export function buildFieldSchema(field: FieldDef, msgs: FieldMessages) {
  const required = (schema: z.ZodTypeAny) =>
    field.required ? schema : schema.optional();

  switch (field.type) {
    case "text":
    case "textarea": {
      // Trim first so length checks (and the required check) see the
      // trimmed value, matching the server validator: a whitespace-only
      // required value must fail here, not only on submit to the server.
      let s = z.string().trim();
      if (field.required) s = s.min(1, msgs.required);
      if (field.validation?.minLength !== undefined)
        s = s.min(field.validation.minLength, msgs.tooShort);
      if (field.validation?.maxLength !== undefined)
        s = s.max(field.validation.maxLength, msgs.tooLong);
      return required(s);
    }
    case "email": {
      const base = z
        .string()
        .trim()
        .pipe(
          field.required
            ? z.email(msgs.invalidEmail)
            : z.union([z.literal(""), z.email(msgs.invalidEmail)]),
        );
      return field.required ? base : base.optional();
    }
    case "phone": {
      const base = z
        .string()
        .trim()
        .refine(
          (v) => v === "" || /^628\d{8,12}$/.test(normalizePhone(v)),
          msgs.invalidPhone,
        );
      if (field.required) return base.min(1, msgs.required);
      return base.optional();
    }
    case "number": {
      let s = z.number({ error: msgs.invalidNumber });
      if (field.validation?.min !== undefined)
        s = s.min(field.validation.min, msgs.tooSmall);
      if (field.validation?.max !== undefined)
        s = s.max(field.validation.max, msgs.tooLarge);
      return field.required ? s : s.optional();
    }
    case "date": {
      const base = z
        .string()
        .refine(
          (v) => v === "" || isRealCalendarDate(v),
          msgs.invalidDate,
        );
      if (field.required) return base.min(1, msgs.required);
      return base.optional();
    }
    case "select":
    case "radio": {
      const allowed = new Set((field.options ?? []).map((o) => o.value));
      const base = z
        .string()
        .refine((v) => v === "" || allowed.has(v), msgs.invalidOption);
      if (field.required) return base.min(1, msgs.required);
      return base.optional();
    }
    case "checkbox": {
      const allowed = new Set((field.options ?? []).map((o) => o.value));
      const base = z
        .array(z.string())
        .refine((arr) => arr.every((v) => allowed.has(v)), msgs.invalidOption);
      if (field.required) return base.min(1, msgs.required);
      return base.optional();
    }
    case "file": {
      const base = z.string();
      if (field.required) return base.min(1, msgs.required);
      return base.optional();
    }
  }
}

export function buildStepSchema(
  fields: FieldDef[],
  msgs: FieldMessages,
): z.ZodObject<Record<string, z.ZodTypeAny>> {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const f of fields) shape[f.key] = buildFieldSchema(f, msgs);
  return z.object(shape);
}
