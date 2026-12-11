import { describe, expect, it } from "vitest";
import { formatDateLong, formatDateTime, formatIDR, intlLocale } from "./format";

describe("intlLocale", () => {
  it("en maps to en-US, everything else to id-ID", () => {
    expect(intlLocale("en")).toBe("en-US");
    expect(intlLocale("id")).toBe("id-ID");
    expect(intlLocale("")).toBe("id-ID");
    expect(intlLocale("fr")).toBe("id-ID");
    expect(intlLocale("EN")).toBe("id-ID");
    expect(intlLocale("en-US")).toBe("id-ID");
  });
});

describe("formatDateLong", () => {
  it("formats in Asia/Jakarta with long month per locale", () => {
    const ts = Date.UTC(2026, 0, 15, 3, 0, 0);
    expect(formatDateLong(ts, "id")).toContain("Januari");
    expect(formatDateLong(ts, "id")).toContain("2026");
    expect(formatDateLong(ts, "en")).toContain("January");
  });

  it("Jakarta date flips ahead of UTC (UTC evening is next day in Jakarta)", () => {
    // 2026-01-01 17:30 UTC is 2026-01-02 00:30 in Asia/Jakarta.
    const ts = Date.UTC(2026, 0, 1, 17, 30, 0);
    expect(formatDateLong(ts, "id")).toContain("2 Januari 2026");
    expect(formatDateLong(ts, "en")).toContain("January 2, 2026");
  });

  it("throws RangeError for NaN", () => {
    expect(() => formatDateLong(Number.NaN, "id")).toThrow(RangeError);
  });
});

describe("formatDateTime", () => {
  it("includes shorthand date and 2-digit time", () => {
    const out = formatDateTime(Date.UTC(2026, 5, 3, 2, 5, 0), "id");
    expect(out).toContain("2026");
    expect(out).toContain("09.05");
  });

  it("throws RangeError for NaN", () => {
    expect(() => formatDateTime(Number.NaN, "en")).toThrow(RangeError);
  });
});

describe("formatIDR", () => {
  it("formats rupiah with no fraction digits", () => {
    const id = formatIDR(150000, "id");
    expect(id).toContain("150.000");
    expect(id).toMatch(/Rp/);
    const en = formatIDR(150000, "en");
    expect(en).toContain("150,000");
  });

  it("formats zero and negatives", () => {
    expect(formatIDR(0, "id")).toContain("0");
    expect(formatIDR(-5000, "id")).toContain("5.000");
  });

  it("rounds fractional amounts to whole rupiah", () => {
    expect(formatIDR(150000.6, "en")).toContain("150,001");
  });
});
