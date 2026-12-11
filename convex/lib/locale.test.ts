import { describe, expect, it } from "vitest";
import { DEFAULT_LOCALE, LOCALES, localeFallbackChain, normalizeEmail } from "./locale";
import { pickLocalized } from "./validators";

describe("locale constants", () => {
  it("default locale is id and locales are id, en", () => {
    expect(DEFAULT_LOCALE).toBe("id");
    expect(LOCALES).toEqual(["id", "en"]);
  });
});

describe("localeFallbackChain", () => {
  it("en falls back to id, id stands alone", () => {
    expect(localeFallbackChain("en")).toEqual(["en", "id"]);
    expect(localeFallbackChain("id")).toEqual(["id"]);
  });
});

describe("normalizeEmail", () => {
  it("trims and lowercases", () => {
    expect(normalizeEmail("  User@Example.COM ")).toBe("user@example.com");
    expect(normalizeEmail("a@b.id")).toBe("a@b.id");
    expect(normalizeEmail("")).toBe("");
  });
});

describe("pickLocalized", () => {
  it("picks en when present, id otherwise", () => {
    expect(pickLocalized({ id: "Halo", en: "Hello" }, "en")).toBe("Hello");
    expect(pickLocalized({ id: "Halo" }, "en")).toBe("Halo");
    expect(pickLocalized({ id: "Halo", en: "Hello" }, "id")).toBe("Halo");
    expect(pickLocalized({ id: "Halo" }, "id")).toBe("Halo");
  });
});
