import { describe, expect, it } from "vitest";
import { resolveLocalized, slugify, uniqueSlug } from "./content";

describe("slugify", () => {
  it("lowercases, folds accents, collapses separators", () => {
    expect(slugify("Acara Puncak 2026!")).toBe("acara-puncak-2026");
    expect(slugify("Café Körper")).toBe("cafe-korper");
    expect(slugify("  Hello__World--Again  ")).toBe("hello-world-again");
  });

  it("strips leading and trailing separators", () => {
    expect(slugify("---alpha beta---")).toBe("alpha-beta");
  });

  it("caps at 80 chars and re-trims a trailing separator", () => {
    const long = `${"a".repeat(79)} bbbb`;
    const slug = slugify(long);
    expect(slug.length).toBeLessThanOrEqual(80);
    expect(slug.endsWith("-")).toBe(false);
    expect(slugify("a".repeat(100))).toBe("a".repeat(80));
  });

  it("throws when nothing slugifiable remains", () => {
    expect(() => slugify("")).toThrow("Title produces an empty slug");
    expect(() => slugify("!!!")).toThrow("Title produces an empty slug");
    expect(() => slugify("   ")).toThrow("Title produces an empty slug");
  });
});

describe("resolveLocalized", () => {
  const rows = [
    { locale: "en" as const, v: "english" },
    { locale: "id" as const, v: "indonesia" },
  ];

  it("id request picks id row only", () => {
    expect(resolveLocalized(rows, "id")).toEqual({ row: rows[1], resolvedLocale: "id" });
  });

  it("en request picks en, falls back to id when en missing", () => {
    expect(resolveLocalized(rows, "en")?.resolvedLocale).toBe("en");
    expect(resolveLocalized([rows[1]], "en")).toEqual({ row: rows[1], resolvedLocale: "id" });
  });

  it("id request does not fall back to en", () => {
    expect(resolveLocalized([rows[0]], "id")).toBeNull();
  });

  it("empty rows resolve to null", () => {
    expect(resolveLocalized([], "en")).toBeNull();
    expect(resolveLocalized([], "id")).toBeNull();
  });
});

describe("uniqueSlug", () => {
  it("returns the base slug when free", async () => {
    const slug = await uniqueSlug(async () => [], "id", "My Event");
    expect(slug).toBe("my-event");
  });

  it("suffixes -2, -3 until free", async () => {
    const taken = new Set(["my-event", "my-event-2"]);
    const slug = await uniqueSlug(
      async (_locale, candidate) =>
        taken.has(candidate) ? [{ _id: "other", slug: candidate }] : [],
      "id",
      "My Event",
    );
    expect(slug).toBe("my-event-3");
  });

  it("ignores a clash with the excluded translation id", async () => {
    const slug = await uniqueSlug(
      async () => [{ _id: "self", slug: "my-event" }],
      "id",
      "My Event",
      "self",
    );
    expect(slug).toBe("my-event");
  });

  it("keeps suffixing past 50 collisions instead of returning an unchecked slug", async () => {
    // Every candidate below wanted-60 clashes; wanted-60 is free. The result
    // must be that verified-free slug, never an unchecked timestamp slug.
    const slug = await uniqueSlug(
      async (_locale, candidate) => {
        if (candidate === "post-60") return [];
        return [{ _id: "other", slug: candidate }];
      },
      "en",
      "Post",
    );
    expect(slug).toBe("post-60");
  });

  it("passes the requested locale to the finder", async () => {
    const seen: string[] = [];
    await uniqueSlug(
      async (locale) => {
        seen.push(locale);
        return [];
      },
      "en",
      "Hello",
    );
    expect(seen).toEqual(["en"]);
  });
});
