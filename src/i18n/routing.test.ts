import { describe, expect, it } from "vitest";
import { isLocale, routing, toLocale } from "./routing";

describe("toLocale", () => {
  it("en stays en, everything else falls back to id", () => {
    expect(toLocale("en")).toBe("en");
    expect(toLocale("id")).toBe("id");
    expect(toLocale("fr")).toBe("id");
    expect(toLocale("")).toBe("id");
    expect(toLocale("EN")).toBe("id");
    expect(toLocale("en-US")).toBe("id");
  });
});

describe("isLocale", () => {
  it("accepts exactly the configured locales", () => {
    expect(isLocale("id")).toBe(true);
    expect(isLocale("en")).toBe(true);
    expect(isLocale("fr")).toBe(false);
    expect(isLocale("")).toBe(false);
    expect(isLocale("EN")).toBe(false);
  });
});

describe("routing config", () => {
  it("locales, default, prefix mode, detection", () => {
    expect(routing.locales).toEqual(["id", "en"]);
    expect(routing.defaultLocale).toBe("id");
    expect(routing.localePrefix).toBe("as-needed");
    expect(routing.localeDetection).toBe(true);
  });

  it("localized public pathnames differ per locale", () => {
    const p = routing.pathnames as Record<string, { id: string; en: string } | string>;
    expect(p["/about"]).toEqual({ id: "/tentang", en: "/about" });
    expect(p["/contact"]).toEqual({ id: "/kontak", en: "/contact" });
    expect(p["/events"]).toEqual({ id: "/acara", en: "/events" });
    expect(p["/events/[slug]"]).toEqual({ id: "/acara/[slug]", en: "/events/[slug]" });
    expect(p["/clubs"]).toEqual({ id: "/ekskul", en: "/clubs" });
    expect(p["/communities"]).toEqual({ id: "/komunitas", en: "/communities" });
    expect(p["/communities/[slug]"]).toEqual({
      id: "/komunitas/[slug]",
      en: "/communities/[slug]",
    });
  });

  it("shared pathnames are identical strings in both locales", () => {
    const p = routing.pathnames as Record<string, unknown>;
    for (const key of [
      "/",
      "/sekbid",
      "/blog",
      "/blog/[slug]",
      "/twibbon",
      "/login",
      "/reset-password",
      "/verify-email",
      "/register/[formSlug]",
      "/restore/[token]",
      "/dashboard",
      "/dashboard/forms/[formId]/registrations",
    ]) {
      expect(typeof p[key]).toBe("string");
    }
  });
});
