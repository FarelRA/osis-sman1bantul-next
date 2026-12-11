import { describe, expect, it } from "vitest";
import {
  allFields,
  fieldByKey,
  normalizePhone,
  validateFormDefinition,
  validateStepValues,
  type FormLike,
} from "./formValidation";
import type { FieldDef, FormSettings, StepDef } from "./validators";

let seq = 0;
function field(partial: Partial<FieldDef> = {}): FieldDef {
  seq += 1;
  return {
    id: `f${seq}`,
    key: `field_${seq}`,
    label: { id: `Field ${seq}` },
    required: false,
    type: "text",
    ...partial,
  };
}

const settings: FormSettings = {
  uniqueFieldKeys: [],
  identityFieldKeys: { name: "full_name" },
  stepTimeoutSec: 900,
};

describe("validateStepValues empty handling", () => {
  it("required empty string, blank string, empty array, missing all fail as required", () => {
    const f = field({ key: "nama", required: true });
    for (const v of [{}, { nama: "" }, { nama: "   " }] as Record<string, string>[]) {
      expect(validateStepValues([f], v).errors).toEqual({ nama: "required" });
    }
    const cb = field({ key: "pilih", required: true, type: "checkbox", options: [{ value: "a", label: { id: "A" } }] });
    expect(validateStepValues([cb], { pilih: [] }).errors).toEqual({ pilih: "required" });
  });

  it("optional empty values pass and are omitted from normalized", () => {
    const f = field({ key: "nama" });
    const r = validateStepValues([f], { nama: "  " });
    expect(r.errors).toEqual({});
    expect(r.normalized).toEqual({});
  });

  it("partial mode skips required but still validates present values", () => {
    const email = field({ key: "email", type: "email", required: true });
    expect(validateStepValues([email], {}, { partial: true }).errors).toEqual({});
    expect(validateStepValues([email], { email: "bukan-email" }, { partial: true }).errors).toEqual({
      email: "invalid_email",
    });
  });

  it("unknown keys in values are ignored", () => {
    const f = field({ key: "nama" });
    const r = validateStepValues([f], { nama: "A", hantu: "x" });
    expect(r.normalized).toEqual({ nama: "A" });
  });
});

describe("text and textarea", () => {
  it("trims and enforces min and max length, still normalized on length error", () => {
    const f = field({ key: "nama", validation: { minLength: 3, maxLength: 5 } });
    expect(validateStepValues([f], { nama: "  abc  " }).normalized).toEqual({ nama: "abc" });
    const short = validateStepValues([f], { nama: "ab" });
    expect(short.errors).toEqual({ nama: "too_short" });
    expect(short.normalized).toEqual({ nama: "ab" });
    const long = validateStepValues([f], { nama: "abcdef" });
    expect(long.errors).toEqual({ nama: "too_long" });
    expect(long.normalized).toEqual({ nama: "abcdef" });
  });

  it("boundary lengths pass", () => {
    const f = field({ key: "nama", validation: { minLength: 3, maxLength: 5 } });
    expect(validateStepValues([f], { nama: "abc" }).errors).toEqual({});
    expect(validateStepValues([f], { nama: "abcde" }).errors).toEqual({});
  });

  it("non-string text value is invalid_type", () => {
    const f = field({ key: "nama" });
    expect(validateStepValues([f], { nama: 42 }).errors).toEqual({ nama: "invalid_type" });
    const t = field({ key: "bio", type: "textarea" });
    expect(validateStepValues([t], { bio: true }).errors).toEqual({ bio: "invalid_type" });
    expect(validateStepValues([t], { bio: "  halo  " }).normalized).toEqual({ bio: "halo" });
  });
});

describe("email", () => {
  const f = field({ key: "email", type: "email" });
  it("lowercases and trims valid emails", () => {
    expect(validateStepValues([f], { email: "  User@Example.COM " }).normalized).toEqual({
      email: "user@example.com",
    });
  });
  it("rejects malformed emails and non-strings", () => {
    for (const v of ["plain", "a@b", "a b@c.d", "@c.d", "a@.d", 42, true]) {
      expect(validateStepValues([f], { email: v as never }).errors).toEqual({ email: "invalid_email" });
    }
  });
  it("accepts minimal valid addresses", () => {
    expect(validateStepValues([f], { email: "a@b.co" }).errors).toEqual({});
  });
});

describe("phone", () => {
  const f = field({ key: "wa", type: "phone" });
  it("normalizePhone strips punctuation and rewrites leading 0 to 62", () => {
    expect(normalizePhone("0812-3456-7890")).toBe("6281234567890");
    expect(normalizePhone("+62 812 3456 7890")).toBe("6281234567890");
    expect(normalizePhone("6281234567890")).toBe("6281234567890");
    expect(normalizePhone("(021) 5550100")).toBe("62215550100");
    expect(normalizePhone("")).toBe("");
    expect(normalizePhone("abc")).toBe("");
  });

  it("accepts 628 plus 8 to 12 digits, rejects shorter and longer", () => {
    expect(validateStepValues([f], { wa: "0812345678" }).errors).toEqual({}); // 628 + 8
    expect(validateStepValues([f], { wa: "08123456789012" }).errors).toEqual({}); // 628 + 12
    expect(validateStepValues([f], { wa: "081234567" }).errors).toEqual({ wa: "invalid_phone" }); // 628 + 7
    expect(validateStepValues([f], { wa: "081234567890123" }).errors).toEqual({ wa: "invalid_phone" }); // 628 + 13
    expect(validateStepValues([f], { wa: "12345" }).errors).toEqual({ wa: "invalid_phone" });
    expect(validateStepValues([f], { wa: 812 }).errors).toEqual({ wa: "invalid_phone" });
  });

  it("normalized phone value is the 62 form", () => {
    expect(validateStepValues([f], { wa: "0812 3456 7890" }).normalized).toEqual({
      wa: "6281234567890",
    });
  });
});

describe("number", () => {
  const f = field({ key: "usia", type: "number", validation: { min: 5, max: 10 } });
  it("accepts numbers and numeric strings, boundaries inclusive", () => {
    expect(validateStepValues([f], { usia: 5 }).normalized).toEqual({ usia: 5 });
    expect(validateStepValues([f], { usia: 10 }).normalized).toEqual({ usia: 10 });
    expect(validateStepValues([f], { usia: "7" }).normalized).toEqual({ usia: 7 });
    expect(validateStepValues([f], { usia: "7.5" }).normalized).toEqual({ usia: 7.5 });
  });
  it("rejects below min, above max, and non-finite input without normalizing", () => {
    expect(validateStepValues([f], { usia: 4 }).errors).toEqual({ usia: "too_small" });
    expect(validateStepValues([f], { usia: 11 }).errors).toEqual({ usia: "too_large" });
    expect(validateStepValues([f], { usia: "4x" }).errors).toEqual({ usia: "invalid_number" });
    expect(validateStepValues([f], { usia: Number.NaN }).errors).toEqual({ usia: "invalid_number" });
  });
  it("invalid_number when the parse fails outright or the type is not number/string", () => {
    expect(validateStepValues([f], { usia: "abc" }).errors).toEqual({ usia: "invalid_number" });
    expect(validateStepValues([f], { usia: true }).errors).toEqual({ usia: "invalid_number" });
    expect(validateStepValues([f], { usia: ["7"] }).errors).toEqual({ usia: "invalid_number" });
    expect(validateStepValues([f], { usia: {} as never }).errors).toEqual({ usia: "invalid_number" });
  });
});

describe("date", () => {
  const f = field({ key: "tgl", type: "date" });
  it("accepts real YYYY-MM-DD dates including leap day", () => {
    expect(validateStepValues([f], { tgl: "2024-02-29" }).normalized).toEqual({ tgl: "2024-02-29" });
    expect(validateStepValues([f], { tgl: "2026-12-31" }).errors).toEqual({});
  });
  it("rejects impossible calendar dates instead of rolling them over", () => {
    expect(validateStepValues([f], { tgl: "2024-02-31" }).errors).toEqual({ tgl: "invalid_date" });
    expect(validateStepValues([f], { tgl: "2023-02-29" }).errors).toEqual({ tgl: "invalid_date" });
    expect(validateStepValues([f], { tgl: "2024-13-01" }).errors).toEqual({ tgl: "invalid_date" });
    expect(validateStepValues([f], { tgl: "2024-00-10" }).errors).toEqual({ tgl: "invalid_date" });
    expect(validateStepValues([f], { tgl: "2024-04-31" }).errors).toEqual({ tgl: "invalid_date" });
  });
  it("rejects wrong shapes and non-strings", () => {
    for (const v of ["2024/02/03", "24-02-03", "2024-2-3", "kemarin", 20240203]) {
      expect(validateStepValues([f], { tgl: v as never }).errors).toEqual({ tgl: "invalid_date" });
    }
  });
});

describe("select, radio, checkbox", () => {
  const opts = [
    { value: "m", label: { id: "M" } },
    { value: "l", label: { id: "L" } },
  ];
  it("select and radio require an allowed option", () => {
    const s = field({ key: "ukuran", type: "select", options: opts });
    const r = field({ key: "jk", type: "radio", options: opts });
    expect(validateStepValues([s], { ukuran: "m" }).normalized).toEqual({ ukuran: "m" });
    expect(validateStepValues([s], { ukuran: "xl" }).errors).toEqual({ ukuran: "invalid_option" });
    expect(validateStepValues([r], { jk: "l" }).normalized).toEqual({ jk: "l" });
    expect(validateStepValues([r], { jk: 1 }).errors).toEqual({ jk: "invalid_option" });
  });
  it("field without options rejects any value", () => {
    const s = field({ key: "ukuran", type: "select" });
    expect(validateStepValues([s], { ukuran: "m" }).errors).toEqual({ ukuran: "invalid_option" });
  });
  it("checkbox accepts arrays and wraps scalars, rejects unknown members", () => {
    const c = field({ key: "hobi", type: "checkbox", options: opts });
    expect(validateStepValues([c], { hobi: ["m", "l"] }).normalized).toEqual({ hobi: ["m", "l"] });
    expect(validateStepValues([c], { hobi: "m" }).normalized).toEqual({ hobi: ["m"] });
    expect(validateStepValues([c], { hobi: ["m", "xl"] }).errors).toEqual({ hobi: "invalid_option" });
    expect(validateStepValues([c], { hobi: 7 }).errors).toEqual({ hobi: "invalid_option" });
  });
});

describe("file", () => {
  const f = field({ key: "berkas", type: "file" });
  it("accepts a non-empty storage id string", () => {
    expect(validateStepValues([f], { berkas: "storage123" }).normalized).toEqual({ berkas: "storage123" });
  });
  it("rejects empty and non-string file values", () => {
    expect(validateStepValues([f], { berkas: 42 }).errors).toEqual({ berkas: "invalid_file" });
    expect(validateStepValues([f], { berkas: ["x"] }).errors).toEqual({ berkas: "invalid_file" });
  });
});

describe("validateFormDefinition", () => {
  function baseForm(): FormLike {
    return {
      slug: "uji-coba",
      title: { id: "Uji Coba" },
      quota: 10,
      steps: [
        {
          id: "s1",
          title: { id: "Data" },
          fields: [field({ key: "full_name" }), field({ key: "whatsapp", type: "phone" })],
        },
      ],
      settings: {
        uniqueFieldKeys: ["whatsapp"],
        identityFieldKeys: { name: "full_name", phone: "whatsapp" },
        stepTimeoutSec: 900,
      },
    };
  }

  it("valid definition passes", () => {
    expect(validateFormDefinition(baseForm())).toEqual([]);
  });

  it("collects slug, title, quota, and step errors", () => {
    const f = baseForm();
    f.slug = "Bad Slug!";
    f.title = { id: "  " };
    f.quota = -1;
    f.steps = [{ id: "s1", title: { id: "" }, fields: [] }];
    const errors = validateFormDefinition(f);
    expect(errors).toContain("slug: invalid format");
    expect(errors).toContain("title.id: required");
    expect(errors).toContain("quota: must be >= 0");
    expect(errors).toContain("step.title.id: required");
    expect(errors).toContain("steps: at least one field required total");
  });

  it("rejects fractional and NaN quotas", () => {
    const a = baseForm();
    a.quota = 1.5;
    expect(validateFormDefinition(a)).toContain("quota: must be >= 0");
    const b = baseForm();
    b.quota = Number.NaN;
    expect(validateFormDefinition(b)).toContain("quota: must be >= 0");
    const c = baseForm();
    c.quota = 0;
    expect(validateFormDefinition(c)).toEqual([]);
  });

  it("requires at least one step", () => {
    const f = baseForm();
    f.steps = [];
    f.settings = { ...settings, identityFieldKeys: { name: "full_name" } };
    const errors = validateFormDefinition(f);
    expect(errors).toContain("steps: at least one step required");
  });

  it("validates field keys, duplicates, and labels", () => {
    const f = baseForm();
    f.steps[0]!.fields = [
      field({ key: "1abc", label: { id: "Satu" } }),
      field({ key: "UPPER", label: { id: "Dua" } }),
      field({ key: "punya strip-x", label: { id: "Tiga" } }),
      field({ key: "dup", label: { id: "Empat" } }),
      field({ key: "dup", label: { id: "" } }),
    ];
    f.settings = { uniqueFieldKeys: [], identityFieldKeys: { name: "dup" }, stepTimeoutSec: 900 };
    const errors = validateFormDefinition(f);
    expect(errors).toContain('field key "1abc": invalid');
    expect(errors).toContain('field key "UPPER": invalid');
    expect(errors).toContain('field key "punya strip-x": invalid');
    expect(errors).toContain('field key "dup": duplicate');
    expect(errors).toContain('field "dup".label.id: required');
  });

  it("choice fields need at least two unique options", () => {
    const f = baseForm();
    f.steps[0]!.fields = [
      field({ key: "satu", type: "select", options: [{ value: "a", label: { id: "A" } }] }),
      field({
        key: "dua",
        type: "radio",
        options: [
          { value: "a", label: { id: "A" } },
          { value: "a", label: { id: "A lagi" } },
        ],
      }),
      field({ key: "tiga", type: "text" }),
    ];
    f.settings = { uniqueFieldKeys: [], identityFieldKeys: { name: "tiga" }, stepTimeoutSec: 900 };
    const errors = validateFormDefinition(f);
    expect(errors).toContain('field "satu": needs at least 2 options');
    expect(errors).toContain('field "dua": duplicate option "a"');
    expect(errors.some((e) => e.includes('"tiga"'))).toBe(false);
  });

  it("unknown unique and identity fields are reported", () => {
    const f = baseForm();
    f.settings = {
      uniqueFieldKeys: ["tidak_ada"],
      identityFieldKeys: { name: "full_name", phone: "tidak_ada2", studentNumber: "tidak_ada3" },
      stepTimeoutSec: 900,
    };
    const errors = validateFormDefinition(f);
    expect(errors).toContain('uniqueFieldKeys: unknown field "tidak_ada"');
    expect(errors).toContain('identityFieldKeys: unknown field "tidak_ada2"');
    expect(errors).toContain('identityFieldKeys: unknown field "tidak_ada3"');
  });

  it("negative payment fee is reported, zero is fine", () => {
    const f = baseForm();
    f.settings = {
      ...f.settings,
      payment: {
        feeIDR: -5,
        onlineEnabled: true,
        offlineEnabled: false,
        accounts: [],
        timeoutSec: 7200,
        aiVerify: false,
        maxAttempts: 2,
        completionMessage: { id: "Selesai" },
      },
    };
    expect(validateFormDefinition(f)).toContain("payment.feeIDR: must be >= 0");
    f.settings.payment!.feeIDR = 0;
    expect(validateFormDefinition(f)).toEqual([]);
  });
});

describe("allFields and fieldByKey", () => {
  const steps: StepDef[] = [
    { id: "s1", title: { id: "A" }, fields: [field({ key: "a" })] },
    { id: "s2", title: { id: "B" }, fields: [field({ key: "b" }), field({ key: "c" })] },
  ];
  it("flattens fields across steps in order", () => {
    expect(allFields(steps).map((f) => f.key)).toEqual(["a", "b", "c"]);
    expect(allFields([])).toEqual([]);
  });
  it("finds by key and returns undefined when missing", () => {
    expect(fieldByKey(steps, "b")?.key).toBe("b");
    expect(fieldByKey(steps, "zzz")).toBeUndefined();
  });
});
