import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers({
      host: "osis.sman1bantul.sch.id",
      "x-forwarded-host": "osis.sman1bantul.sch.id",
      "x-forwarded-proto": "https",
    }),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => (key === "description" ? "Deskripsi situs" : key),
}));
vi.mock("@/i18n/navigation", () => ({
  getPathname: ({
    href,
    locale,
  }: {
    href: string | { pathname: string; params: Record<string, string> };
    locale: string;
  }) => {
    const raw = typeof href === "string" ? href : href.pathname;
    const params = typeof href === "string" ? {} : href.params;
    const mapped: Record<string, string> = {
      "/events": "/acara",
      "/events/[slug]": "/acara/[slug]",
    };
    let p = locale === "id" ? (mapped[raw] ?? raw) : raw;
    for (const [k, v] of Object.entries(params)) p = p.replace(`[${k}]`, v);
    return locale === "en" ? `/en${p === "/" ? "" : p}` : p;
  },
  Link: () => null,
  redirect: vi.fn(),
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn() }),
}));

import { buildAlternates, detailMetadata, staticPageMetadata } from "./metadata";

describe("metadata helpers", () => {
  it("buildAlternates prefixes paths with the request origin", async () => {
    const alt = await buildAlternates({ id: "/tentang", en: "/en/about" }, "id");
    expect(alt?.canonical).toBe("https://osis.sman1bantul.sch.id/tentang");
    expect(alt?.languages).toEqual({
      id: "https://osis.sman1bantul.sch.id/tentang",
      en: "https://osis.sman1bantul.sch.id/en/about",
      "x-default": "https://osis.sman1bantul.sch.id/tentang",
    });
  });

  it("staticPageMetadata carries title, site description, and own canonical", async () => {
    const meta = await staticPageMetadata({ locale: "en", href: "/events", title: "Events" });
    expect(meta.title).toBe("Events");
    expect(meta.description).toBe("Deskripsi situs");
    expect(meta.alternates?.canonical).toBe("https://osis.sman1bantul.sch.id/en/events");
    expect(meta.openGraph?.title).toBe("Events");
  });

  it("detailMetadata shapes OG with and without image and publishedTime", async () => {
    const withImage = await detailMetadata({
      title: "Puncak",
      description: "Desc",
      image: "https://files.example/x.webp",
      type: "article",
      publishedTime: "2026-01-01T00:00:00.000Z",
      alternates: { canonical: "https://x.test/a" },
    });
    expect(withImage.openGraph).toMatchObject({
      title: "Puncak",
      images: ["https://files.example/x.webp"],
      type: "article",
      publishedTime: "2026-01-01T00:00:00.000Z",
    });
    const bare = await detailMetadata({
      title: "Puncak",
      description: "Desc",
      alternates: { canonical: "https://x.test/a" },
    });
    expect(bare.openGraph).toMatchObject({ images: [], type: "website" });
    expect(bare.openGraph).not.toHaveProperty("publishedTime");
  });
});
