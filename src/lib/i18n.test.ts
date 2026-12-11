import { describe, expect, it } from "vitest";
import idMessages from "../../messages/id.json";
import enMessages from "../../messages/en.json";
import { pickLocalized } from "../../convex/lib/validators";
import { localeFallbackChain } from "../../convex/lib/locale";

function keyTree(obj: unknown, prefix = ""): string[] {
  if (obj === null || typeof obj !== "object") return [prefix];
  return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) =>
    keyTree(v, prefix ? `${prefix}.${k}` : k),
  );
}

describe("message catalogs", () => {
  it("id and en have identical key trees (parity)", () => {
    expect(keyTree(enMessages).sort()).toEqual(keyTree(idMessages).sort());
  });

  it("all messages are non-empty strings", () => {
    const leaves = (obj: unknown): unknown[] =>
      obj !== null && typeof obj === "object"
        ? Object.values(obj as Record<string, unknown>).flatMap(leaves)
        : [obj];
    for (const v of [...leaves(idMessages), ...leaves(enMessages)]) {
      expect(typeof v).toBe("string");
      expect((v as string).length).toBeGreaterThan(0);
    }
  });
});

describe("pickLocalized", () => {
  it("returns en when present", () => {
    expect(pickLocalized({ id: "Nama", en: "Name" }, "en")).toBe("Name");
  });
  it("falls back to id when en missing", () => {
    expect(pickLocalized({ id: "Nama" }, "en")).toBe("Nama");
  });
  it("returns id for id locale", () => {
    expect(pickLocalized({ id: "Nama", en: "Name" }, "id")).toBe("Nama");
  });
});

describe("localeFallbackChain", () => {
  it("en falls back to id", () => {
    expect(localeFallbackChain("en")).toEqual(["en", "id"]);
  });
  it("id is its own chain", () => {
    expect(localeFallbackChain("id")).toEqual(["id"]);
  });
});
