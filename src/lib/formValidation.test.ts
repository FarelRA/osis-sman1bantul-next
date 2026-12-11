import { describe, expect, it } from "vitest";
import {
  normalizePhone,
  normalizeValueForIndex,
  validateFormDefinition,
  validateStepValues,
} from "../../convex/lib/formValidation";
import type { FieldDef, FormSettings } from "../../convex/lib/validators";

const field = (over: Partial<FieldDef>): FieldDef => ({
  id: Math.random().toString(36).slice(2),
  key: "f",
  label: { id: "Field" },
  type: "text",
  required: true,
  ...over,
});

describe("normalizePhone", () => {
  it("converts 08xx to 62xx and strips punctuation", () => {
    expect(normalizePhone("0812-3456-7890")).toBe("6281234567890");
    expect(normalizePhone("+62 812 3456 7890")).toBe("6281234567890");
  });
});

describe("validateStepValues", () => {
  it("validates phone, email, select, checkbox, number ranges", () => {
    const fields = [
      field({ key: "phone", type: "phone" }),
      field({ key: "email", type: "email" }),
      field({
        key: "choice",
        type: "select",
        options: [
          { value: "a", label: { id: "A" } },
          { value: "b", label: { id: "B" } },
        ],
      }),
      field({ key: "age", type: "number", validation: { min: 5, max: 90 } }),
    ];
    const ok = validateStepValues(fields, {
      phone: "081234567890",
      email: "  A@B.CO ",
      choice: "b",
      age: 17,
    });
    expect(ok.errors).toEqual({});
    expect(ok.normalized.phone).toBe("6281234567890");
    expect(ok.normalized.email).toBe("a@b.co");

    const bad = validateStepValues(fields, {
      phone: "123",
      email: "nope",
      choice: "zzz",
      age: 3,
    });
    expect(Object.keys(bad.errors).sort()).toEqual([
      "age",
      "choice",
      "email",
      "phone",
    ]);
  });

  it("partial mode skips required but still validates present values", () => {
    const fields = [field({ key: "name" }), field({ key: "email", type: "email" })];
    const partial = validateStepValues(fields, { email: "bad" }, { partial: true });
    expect(partial.errors).toEqual({ email: "invalid_email" });
    const missing = validateStepValues(fields, {});
    expect(missing.errors.name).toBe("required");
  });

  it("checkbox requires known options", () => {
    const fields = [
      field({
        key: "hobby",
        type: "checkbox",
        options: [
          { value: "read", label: { id: "Baca" } },
          { value: "sport", label: { id: "Olahraga" } },
        ],
      }),
    ];
    expect(validateStepValues(fields, { hobby: ["read"] }).errors).toEqual({});
    expect(
      validateStepValues(fields, { hobby: ["hack"] }).errors.hobby,
    ).toBe("invalid_option");
  });
});

describe("normalizeValueForIndex", () => {
  it("normalizes phones and emails for uniqueness", () => {
    expect(
      normalizeValueForIndex(field({ type: "phone" }), "0812 3456 7890"),
    ).toBe("6281234567890");
    expect(normalizeValueForIndex(field({ type: "email" }), " A@B.CO ")).toBe(
      "a@b.co",
    );
  });
});

describe("validateFormDefinition", () => {
  const settings: FormSettings = {
    uniqueFieldKeys: [],
    identityFieldKeys: { name: "name" },
    stepTimeoutSec: 900,
  };
  const base = {
    slug: "form-uji",
    title: { id: "Form Uji" },
    quota: 0,
    steps: [
      {
        id: "s1",
        title: { id: "Langkah 1" },
        fields: [field({ key: "name", label: { id: "Nama" } })],
      },
    ],
    settings,
  };

  it("accepts a valid definition", () => {
    expect(validateFormDefinition(base)).toEqual([]);
  });

  it("rejects bad slug, duplicate keys, unknown unique fields", () => {
    const errors = validateFormDefinition({
      ...base,
      slug: "Bad Slug!",
      steps: [
        {
          id: "s1",
          title: { id: "S" },
          fields: [
            field({ key: "name" }),
            field({ key: "name" }),
            field({ key: "9bad" }),
          ],
        },
      ],
      settings: { ...settings, uniqueFieldKeys: ["ghost"] },
    });
    expect(errors.join(" ")).toContain("slug");
    expect(errors.join(" ")).toContain("duplicate");
    expect(errors.join(" ")).toContain("ghost");
  });
});
