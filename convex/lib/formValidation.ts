import type {
  FieldDef,
  FormSettings,
  RegistrationDataValue,
  StepDef,
} from "./validators";

/**
 * Pure validation shared by Convex mutations (canonical) and mirrored by the
 * client zod builder (src/features/forms/schema.ts). Parity-tested.
 */

export type FormLike = {
  slug: string;
  title: { id: string };
  steps: StepDef[];
  settings: FormSettings;
  quota: number;
};

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const KEY_RE = /^[a-z][a-z0-9_]*$/;

export function validateFormDefinition(form: FormLike): string[] {
  const errors: string[] = [];
  if (!SLUG_RE.test(form.slug)) errors.push("slug: invalid format");
  if (!form.title.id.trim()) errors.push("title.id: required");
  if (!Number.isInteger(form.quota) || form.quota < 0) errors.push("quota: must be >= 0");
  if (form.steps.length === 0) errors.push("steps: at least one step required");
  const seenKeys = new Set<string>();
  let fieldCount = 0;
  for (const step of form.steps) {
    if (!step.title.id.trim()) errors.push("step.title.id: required");
    for (const field of step.fields) {
      fieldCount += 1;
      if (!KEY_RE.test(field.key)) errors.push(`field key "${field.key}": invalid`);
      if (seenKeys.has(field.key)) errors.push(`field key "${field.key}": duplicate`);
      seenKeys.add(field.key);
      if (!field.label.id.trim()) errors.push(`field "${field.key}".label.id: required`);
      if (["select", "radio", "checkbox"].includes(field.type)) {
        const opts = field.options ?? [];
        if (opts.length < 2) errors.push(`field "${field.key}": needs at least 2 options`);
        const values = new Set<string>();
        for (const o of opts) {
          if (values.has(o.value)) errors.push(`field "${field.key}": duplicate option "${o.value}"`);
          values.add(o.value);
        }
      }
    }
  }
  if (fieldCount === 0) errors.push("steps: at least one field required total");
  const s = form.settings;
  for (const key of s.uniqueFieldKeys) {
    if (!seenKeys.has(key)) errors.push(`uniqueFieldKeys: unknown field "${key}"`);
  }
  for (const key of [s.identityFieldKeys.name, s.identityFieldKeys.phone, s.identityFieldKeys.studentNumber]) {
    if (key && !seenKeys.has(key)) errors.push(`identityFieldKeys: unknown field "${key}"`);
  }
  if (s.payment && s.payment.feeIDR < 0) errors.push("payment.feeIDR: must be >= 0");
  return errors;
}

export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.startsWith("0")) return "62" + digits.slice(1);
  return digits;
}

export function normalizeValueForIndex(
  field: FieldDef,
  value: RegistrationDataValue,
): string {
  if (field.type === "phone" && typeof value === "string") return normalizePhone(value);
  if (field.type === "email" && typeof value === "string") return value.trim().toLowerCase();
  if (typeof value === "string") return value.trim().toLowerCase();
  if (Array.isArray(value)) return value.join(",").toLowerCase();
  return String(value).toLowerCase();
}

export type StepValidationResult = {
  errors: Record<string, string>;
  normalized: Record<string, RegistrationDataValue>;
};

function isEmptyValue(v: RegistrationDataValue | undefined): boolean {
  if (v === undefined) return true;
  if (typeof v === "string") return v.trim() === "";
  if (Array.isArray(v)) return v.length === 0;
  return false;
}

export function validateStepValues(
  fields: FieldDef[],
  values: Record<string, RegistrationDataValue>,
  opts: { partial?: boolean } = {},
): StepValidationResult {
  const errors: Record<string, string> = {};
  const normalized: Record<string, RegistrationDataValue> = {};

  for (const field of fields) {
    const raw = values[field.key];
    if (isEmptyValue(raw)) {
      if (field.required && !opts.partial) errors[field.key] = "required";
      continue;
    }

    switch (field.type) {
      case "text":
      case "textarea": {
        if (typeof raw !== "string") { errors[field.key] = "invalid_type"; break; }
        const v = raw.trim();
        checkLength(field, v, errors);
        normalized[field.key] = v;
        break;
      }
      case "email": {
        if (typeof raw !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw.trim())) {
          errors[field.key] = "invalid_email";
          break;
        }
        checkLength(field, raw.trim(), errors);
        if (!errors[field.key]) normalized[field.key] = raw.trim().toLowerCase();
        break;
      }
      case "phone": {
        if (typeof raw !== "string") { errors[field.key] = "invalid_phone"; break; }
        const phone = normalizePhone(raw);
        if (!/^628\d{8,12}$/.test(phone)) { errors[field.key] = "invalid_phone"; break; }
        checkLength(field, phone, errors);
        if (!errors[field.key]) normalized[field.key] = phone;
        break;
      }
      case "number": {
        const n =
          typeof raw === "number"
            ? raw
            : typeof raw === "string"
              ? Number(raw)
              : Number.NaN;
        if (!Number.isFinite(n)) { errors[field.key] = "invalid_number"; break; }
        if (field.validation?.min !== undefined && n < field.validation.min) errors[field.key] = "too_small";
        else if (field.validation?.max !== undefined && n > field.validation.max) errors[field.key] = "too_large";
        else normalized[field.key] = n;
        break;
      }
      case "date": {
        if (typeof raw !== "string" || !isRealCalendarDate(raw)) {
          errors[field.key] = "invalid_date";
          break;
        }
        normalized[field.key] = raw;
        break;
      }
      case "select":
      case "radio": {
        const allowed = new Set((field.options ?? []).map((o) => o.value));
        if (typeof raw !== "string" || !allowed.has(raw)) { errors[field.key] = "invalid_option"; break; }
        normalized[field.key] = raw;
        break;
      }
      case "checkbox": {
        const allowed = new Set((field.options ?? []).map((o) => o.value));
        const arr = Array.isArray(raw) ? raw : [String(raw)];
        if (arr.some((v) => !allowed.has(v))) { errors[field.key] = "invalid_option"; break; }
        normalized[field.key] = arr;
        break;
      }
      case "file": {
        if (typeof raw !== "string" || raw.length === 0) { errors[field.key] = "invalid_file"; break; }
        normalized[field.key] = raw;
        break;
      }
    }
  }
  return { errors, normalized };
}

/** True only for a real YYYY-MM-DD calendar date (rejects Feb 31 rollovers). */
export function isRealCalendarDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function checkLength(field: FieldDef, v: string, errors: Record<string, string>) {
  const { minLength, maxLength } = field.validation ?? {};
  if (minLength !== undefined && v.length < minLength) errors[field.key] = "too_short";
  else if (maxLength !== undefined && v.length > maxLength) errors[field.key] = "too_long";
}

export function allFields(steps: StepDef[]): FieldDef[] {
  return steps.flatMap((s) => s.fields);
}

export function fieldByKey(steps: StepDef[], key: string): FieldDef | undefined {
  return allFields(steps).find((f) => f.key === key);
}
