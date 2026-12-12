import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  serverQuery: vi.fn(),
}));

vi.mock("@/lib/serverFetch", () => ({
  serverQuery: (...args: unknown[]) => mocks.serverQuery(...args),
}));
vi.mock("@/i18n/navigation", async () => {
  const { routing } = await import("@/i18n/routing");
  type Href =
    | string
    | { pathname: string; params?: Record<string, string> };
  const localize = (template: string, locale: string): string => {
    const entry = (routing.pathnames as Record<string, string | { id: string; en: string }>)[template];
    const localized = typeof entry === "string" ? entry : entry[locale as "id" | "en"];
    if (locale === "id") return localized;
    return localized === "/" ? "/en" : `/en${localized}`;
  };
  return {
    getPathname: ({ href, locale }: { href: Href; locale: string }) => {
      if (typeof href === "string") return localize(href, locale);
      const routed = localize(href.pathname, locale);
      return Object.entries(href.params ?? {}).reduce(
        (acc, [k, v]) => acc.replace(`[${k}]`, v),
        routed,
      );
    },
    Link: () => null,
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
    usePathname: () => "/",
    redirect: vi.fn(),
  };
});

import sitemap from "./sitemap";


function entityFixtures(name: string) {
  switch (name) {
    case "content/events:listPublic":
      return [{ slug: "puncak-2026", resolvedLocale: "id" }];
    case "content/organizations:listPublic:club":
      return [{ slug: "paskibra", resolvedLocale: "en" }];
    case "content/organizations:listPublic:community":
      return [{ slug: "robotik", resolvedLocale: "id" }];
    case "content/posts:listPublic":
      return [{ slug: "berita-baru", resolvedLocale: "en" }];
    case "content/twibbons:listPublic":
      return [{ slug: "twibbon-2026", resolvedLocale: "id" }];
    default:
      return [];
  }
}

beforeEach(() => {
  mocks.serverQuery.mockReset();
  mocks.serverQuery.mockImplementation(async (ref: unknown, args: { locale: string; kind?: string }) => {
    const { getFunctionName } = await import("convex/server");
    const name = getFunctionName(ref as never);
    const key = args.kind ? `${name}:${args.kind}` : name;
    return entityFixtures(key);
  });
});

describe("sitemap", () => {
  it("builds static entries for both hosts and locales with alternates", async () => {
    const entries = await sitemap();
    const statics = entries.filter((e) => e.priority === 1 || e.priority === 0.7);
    expect(statics).toHaveLength(2 * 2 * 9);

    const canonicalIdAbout = statics.find(
      (e) => e.url === "https://osis.farel.is-a.dev/tentang",
    );
    expect(canonicalIdAbout).toBeDefined();
    expect(canonicalIdAbout?.changeFrequency).toBe("monthly");
    expect(canonicalIdAbout?.alternates?.languages).toEqual({
      id: "https://osis.farel.is-a.dev/tentang",
      en: "https://osis.farel.is-a.dev/en/about",
    });

    const schoolEnEvents = statics.find(
      (e) => e.url === "https://osis.sman1bantul.sch.id/en/events",
    );
    expect(schoolEnEvents).toBeDefined();

    const homes = statics.filter((e) => e.priority === 1);
    expect(homes.map((h) => h.url).sort()).toEqual([
      "https://osis.farel.is-a.dev/",
      "https://osis.farel.is-a.dev/en",
      "https://osis.sman1bantul.sch.id/",
      "https://osis.sman1bantul.sch.id/en",
    ]);
    for (const home of homes) expect(home.changeFrequency).toBe("weekly");

    // No www host anywhere, and every localized public path is present.
    for (const e of entries) expect(e.url).not.toContain("www.");
    expect(statics.map((e) => e.url)).toContain("https://osis.farel.is-a.dev/ekskul");
    expect(statics.map((e) => e.url)).toContain("https://osis.farel.is-a.dev/en/clubs");
    expect(statics.map((e) => e.url)).toContain("https://osis.farel.is-a.dev/sekbid");
  });

  it("adds entity detail pages on both hosts, in resolved locales", async () => {
    const entries = await sitemap();
    const entities = entries.filter((e) => e.priority === 0.6);
    expect(entities.map((e) => e.url).sort()).toEqual([
      "https://osis.farel.is-a.dev/acara/puncak-2026",
      "https://osis.farel.is-a.dev/en/blog/berita-baru",
      "https://osis.farel.is-a.dev/en/clubs/paskibra",
      "https://osis.farel.is-a.dev/komunitas/robotik",
      "https://osis.farel.is-a.dev/twibbon/twibbon-2026",
      "https://osis.sman1bantul.sch.id/acara/puncak-2026",
      "https://osis.sman1bantul.sch.id/en/blog/berita-baru",
      "https://osis.sman1bantul.sch.id/en/clubs/paskibra",
      "https://osis.sman1bantul.sch.id/komunitas/robotik",
      "https://osis.sman1bantul.sch.id/twibbon/twibbon-2026",
    ]);
    for (const e of entities) {
      expect(e.changeFrequency).toBe("monthly");
    }
    // Entity queries run once per locale so entries can merge alternates.
    expect(mocks.serverQuery).toHaveBeenCalledTimes(10);
    const puncak = entities.find((e) => e.url.endsWith("/acara/puncak-2026"));
    expect(puncak?.alternates?.languages).toEqual({
      id: "https://osis.farel.is-a.dev/acara/puncak-2026",
    });
    const firstCallArgs = mocks.serverQuery.mock.calls[0]?.[1] as { locale: string };
    expect(firstCallArgs.locale).toBe("id");
  });

  it("fails loudly when every entity query fails", async () => {
    mocks.serverQuery.mockRejectedValue(new Error("convex down"));
    await expect(sitemap()).rejects.toThrow(/all entity queries failed/);
  });

  it("empty entity results add no detail entries", async () => {
    mocks.serverQuery.mockResolvedValue([]);
    const entries = await sitemap();
    expect(entries).toHaveLength(36);
  });
});
