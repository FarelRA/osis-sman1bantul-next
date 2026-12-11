import { describe, expect, it } from "vitest";
import { buildFieldSchema, buildStepSchema, type FieldMessages } from "./schema";
import { validateStepValues } from "@/convex/lib/formValidation";
import type { FieldDef } from "@/convex/lib/validators";

const msgs: FieldMessages = {
  required: "required",
  invalidEmail: "invalid_email",
  invalidPhone: "invalid_phone",
  invalidNumber: "invalid_number",
  invalidOption: "invalid_option",
  tooShort: "too_short",
  tooLong: "too_long",
  tooSmall: "too_small",
  tooLarge: "too_large",
  invalidDate: "invalid_date",
};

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

function parse(f: FieldDef, value: unknown) {
  return buildFieldSchema(f, msgs).safeParse(value);
}

describe("text and textarea schema", () => {
  const required = field({ key: "nama", required: true });
  const optional = field({ key: "nama2" });
  const bounded = field({ key: "kode", required: true, validation: { minLength: 3, maxLength: 5 } });

  it("required rejects empty and whitespace-only", () => {
    expect(parse(required, "").success).toBe(false);
    expect(parse(required, "   ").success).toBe(false);
    expect(parse(required, undefined).success).toBe(false);
  });

  it("optional accepts empty string and undefined", () => {
    expect(parse(optional, "").success).toBe(true);
    expect(parse(optional, undefined).success).toBe(true);
  });

  it("valid values pass and trim", () => {
    const r = parse(required, "  Budi  ");
    expect(r.success).toBe(true);
    if (r.success) expect(r.data).toBe("Budi");
  });

  it("length bounds produce tooShort and tooLong messages", () => {
    const short = parse(bounded, "ab");
    expect(short.success).toBe(false);
    if (!short.success) expect(short.error.issues[0]?.message).toBe("too_short");
    const long = parse(bounded, "abcdef");
    expect(long.success).toBe(false);
    if (!long.success) expect(long.error.issues[0]?.message).toBe("too_long");
    expect(parse(bounded, "abc").success).toBe(true);
    expect(parse(bounded, "abcde").success).toBe(true);
  });
});

describe("email schema", () => {
  const required = field({ key: "email", type: "email", required: true });
  const optional = field({ key: "email2", type: "email" });

  it("required accepts valid and rejects malformed", () => {
    expect(parse(required, "User@Example.com").success).toBe(true);
    const bad = parse(required, "bukan-email");
    expect(bad.success).toBe(false);
    if (!bad.success) expect(bad.error.issues[0]?.message).toBe("invalid_email");
    expect(parse(required, "").success).toBe(false);
  });

  it("optional accepts empty string and a missing value, rejects malformed", () => {
    expect(parse(optional, "").success).toBe(true);
    expect(parse(optional, undefined).success).toBe(true);
    expect(parse(optional, "a@b.co").success).toBe(true);
    expect(parse(optional, "nope").success).toBe(false);
  });
});

describe("phone schema", () => {
  const required = field({ key: "wa", type: "phone", required: true });
  const optional = field({ key: "wa2", type: "phone" });

  it("accepts Indonesian numbers in local and international form", () => {
    expect(parse(required, "081234567890").success).toBe(true);
    expect(parse(required, "+62 812-3456-7890").success).toBe(true);
  });

  it("required rejects empty with the required message and bad numbers with invalid_phone", () => {
    const empty = parse(required, "");
    expect(empty.success).toBe(false);
    expect(parse(required, "12345").success).toBe(false);
    const bad = parse(required, "12345");
    if (!bad.success) expect(bad.error.issues.map((i) => i.message)).toContain("invalid_phone");
  });

  it("optional accepts empty and missing", () => {
    expect(parse(optional, "").success).toBe(true);
    expect(parse(optional, undefined).success).toBe(true);
  });
});

describe("number schema", () => {
  const required = field({ key: "usia", type: "number", required: true, validation: { min: 5, max: 10 } });
  const optional = field({ key: "opt", type: "number" });

  it("accepts in-range numbers, boundaries inclusive", () => {
    expect(parse(required, 5).success).toBe(true);
    expect(parse(required, 10).success).toBe(true);
    expect(parse(required, 7.5).success).toBe(true);
  });

  it("min and max produce tooSmall and tooLarge", () => {
    const small = parse(required, 4);
    expect(small.success).toBe(false);
    if (!small.success) expect(small.error.issues[0]?.message).toBe("too_small");
    const large = parse(required, 11);
    expect(large.success).toBe(false);
    if (!large.success) expect(large.error.issues[0]?.message).toBe("too_large");
  });

  it("non-numbers and booleans are invalid; optional accepts undefined", () => {
    expect(parse(required, "7").success).toBe(false);
    expect(parse(required, true).success).toBe(false);
    expect(parse(required, Number.NaN).success).toBe(false);
    expect(parse(optional, undefined).success).toBe(true);
  });
});

describe("date schema", () => {
  const required = field({ key: "tgl", type: "date", required: true });
  const optional = field({ key: "tgl2", type: "date" });

  it("accepts real dates including leap day", () => {
    expect(parse(required, "2024-02-29").success).toBe(true);
    expect(parse(required, "2026-12-31").success).toBe(true);
  });

  it("rejects impossible calendar dates (no rollover acceptance)", () => {
    for (const v of ["2024-02-31", "2023-02-29", "2024-13-01", "2024-04-31", "2024-00-10"]) {
      const r = parse(required, v);
      expect(r.success, v).toBe(false);
      if (!r.success) expect(r.error.issues[0]?.message).toBe("invalid_date");
    }
  });

  it("rejects wrong shapes; optional accepts empty and missing", () => {
    expect(parse(required, "31/12/2026").success).toBe(false);
    expect(parse(optional, "").success).toBe(true);
    expect(parse(optional, undefined).success).toBe(true);
  });
});

describe("select, radio, checkbox, file schemas", () => {
  const opts = [
    { value: "m", label: { id: "M" } },
    { value: "l", label: { id: "L" } },
  ];

  it("select required rejects empty and unknown, accepts allowed", () => {
    const f = field({ key: "ukuran", type: "select", required: true, options: opts });
    expect(parse(f, "m").success).toBe(true);
    expect(parse(f, "").success).toBe(false);
    const bad = parse(f, "xl");
    expect(bad.success).toBe(false);
    if (!bad.success) expect(bad.error.issues[0]?.message).toBe("invalid_option");
  });

  it("radio optional accepts empty, missing, and allowed values", () => {
    const f = field({ key: "jk", type: "radio", options: opts });
    expect(parse(f, "").success).toBe(true);
    expect(parse(f, undefined).success).toBe(true);
    expect(parse(f, "l").success).toBe(true);
    expect(parse(f, "x").success).toBe(false);
  });

  it("checkbox required needs at least one allowed member", () => {
    const f = field({ key: "hobi", type: "checkbox", required: true, options: opts });
    expect(parse(f, ["m"]).success).toBe(true);
    expect(parse(f, []).success).toBe(false);
    expect(parse(f, ["m", "x"]).success).toBe(false);
    expect(parse(f, "m").success).toBe(false);
  });

  it("checkbox optional accepts empty array and a missing value", () => {
    const f = field({ key: "hobi2", type: "checkbox", options: opts });
    expect(parse(f, []).success).toBe(true);
    expect(parse(f, undefined).success).toBe(true);
    expect(parse(f, ["l"]).success).toBe(true);
  });

  it("file required needs a non-empty string; optional accepts missing", () => {
    const req = field({ key: "berkas", type: "file", required: true });
    const opt = field({ key: "berkas2", type: "file" });
    expect(parse(req, "storage-id").success).toBe(true);
    expect(parse(req, "").success).toBe(false);
    expect(parse(opt, undefined).success).toBe(true);
    expect(parse(opt, "storage-id").success).toBe(true);
  });
});

describe("buildStepSchema", () => {
  it("validates a whole step and strips unknown keys", () => {
    const fields = [
      field({ key: "full_name", required: true }),
      field({ key: "email", type: "email" }),
    ];
    const schema = buildStepSchema(fields, msgs);
    const ok = schema.safeParse({ full_name: "Budi", email: "", hantu: "x" });
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.data).toEqual({ full_name: "Budi", email: "" });
    expect(schema.safeParse({ email: "a@b.co" }).success).toBe(false);
    expect(schema.safeParse({ full_name: "Budi" }).success).toBe(true);
  });

  it("duplicate keys: the later field definition wins", () => {
    const fields = [
      field({ key: "sama", type: "text", required: true }),
      field({ key: "sama", type: "email" }),
    ];
    const schema = buildStepSchema(fields, msgs);
    expect(schema.safeParse({ sama: "" }).success).toBe(true);
  });
});

describe("parity with the server validator", () => {
  const cases: Array<{ f: FieldDef; value: unknown }> = [
    { f: field({ key: "a", required: true }), value: "Budi" },
    { f: field({ key: "a", required: true }), value: "" },
    { f: field({ key: "a", type: "email", required: true }), value: "User@Example.COM" },
    { f: field({ key: "a", type: "email" }), value: "" },
    { f: field({ key: "a", type: "phone", required: true }), value: "081234567890" },
    { f: field({ key: "a", type: "phone", required: true }), value: "123" },
    { f: field({ key: "a", type: "number", required: true, validation: { min: 5 } }), value: 3 },
    { f: field({ key: "a", type: "number", required: true }), value: 9 },
    { f: field({ key: "a", type: "date", required: true }), value: "2024-02-31" },
    { f: field({ key: "a", type: "date", required: true }), value: "2024-02-29" },
    {
      f: field({
        key: "a",
        type: "select",
        required: true,
        options: [
          { value: "m", label: { id: "M" } },
          { value: "l", label: { id: "L" } },
        ],
      }),
      value: "xl",
    },
    {
      f: field({
        key: "a",
        type: "checkbox",
        options: [
          { value: "m", label: { id: "M" } },
          { value: "l", label: { id: "L" } },
        ],
      }),
      value: ["m"],
    },
    { f: field({ key: "a", type: "file", required: true }), value: "storage-id" },
  ];

  it("client and server agree on accept/reject for shared fixtures", () => {
    for (const { f, value } of cases) {
      const clientOk = buildFieldSchema(f, msgs).safeParse(value).success;
      const serverErrors = validateStepValues([f], { [f.key]: value } as never).errors;
      const serverOk = Object.keys(serverErrors).length === 0;
      expect(clientOk, `${f.type} ${String(value)}`).toBe(serverOk);
    }
  });

  it("missing optional values pass on both sides for every type", () => {
    const types = ["text", "textarea", "email", "phone", "number", "date", "select", "radio", "checkbox", "file"] as const;
    for (const type of types) {
      const f = field({
        key: "opt",
        type,
        options: [
          { value: "m", label: { id: "M" } },
          { value: "l", label: { id: "L" } },
        ],
      });
      expect(buildFieldSchema(f, msgs).safeParse(undefined).success, type).toBe(true);
      expect(Object.keys(validateStepValues([f], {}).errors), type).toEqual([]);
    }
  });
});
