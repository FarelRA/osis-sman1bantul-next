// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { downloadCsv, escapeCsvCell } from "./csv";

describe("escapeCsvCell", () => {
  it("quotes cells and doubles inner quotes", () => {
    expect(escapeCsvCell('Budi "Hebat", Jr')).toBe('"Budi ""Hebat"", Jr"');
    expect(escapeCsvCell("plain")).toBe('"plain"');
  });

  it("prefixes spreadsheet-formula-leading values", () => {
    for (const v of ["=1+1", "+62 812", "-3+cmd", "@SUM(A1)", "\tTabbed", "\rCarriage"]) {
      expect(escapeCsvCell(v).startsWith(`"'`)).toBe(true);
    }
  });
});

describe("downloadCsv", () => {
  it("downloads a BOM-prefixed csv and defers URL revocation", () => {
    vi.useFakeTimers();
    try {
      const createObjectURL = vi.fn(() => "blob:csv-9");
      const revokeObjectURL = vi.fn();
      vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL });
      const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
      downloadCsv("out.csv", [
        ["name", "phone"],
        ["=evil", "0812"],
      ]);
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(click).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1000);
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:csv-9");
      click.mockRestore();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});
