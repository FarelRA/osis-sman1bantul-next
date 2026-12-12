import type { MetadataRoute } from "next";
import { api } from "@/convex/_generated/api";
import { serverQuery } from "@/lib/serverFetch";
import { getPathname } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";

const HOSTS = ["https://osis.farel.is-a.dev", "https://osis.sman1bantul.sch.id"];

type StaticPath = "/" | "/about" | "/contact" | "/sekbid" | "/events" | "/clubs" | "/communities" | "/blog" | "/twibbon";

const STATIC_PATHS: StaticPath[] = [
  "/",
  "/about",
  "/contact",
  "/sekbid",
  "/events",
  "/clubs",
  "/communities",
  "/blog",
  "/twibbon",
];

type EntityPathname =
  | "/events/[slug]"
  | "/clubs/[slug]"
  | "/communities/[slug]"
  | "/blog/[slug]"
  | "/twibbon/[slug]";

type EntityItem = {
  id: string;
  slug: string;
  resolvedLocale: Locale;
  publishedAt?: number;
};

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const entries: MetadataRoute.Sitemap = [];

  for (const host of HOSTS) {
    for (const locale of routing.locales) {
      for (const pathname of STATIC_PATHS) {
        entries.push({
          url: host + getPathname({ href: pathname, locale }),
          changeFrequency: pathname === "/" ? "weekly" : "monthly",
          priority: pathname === "/" ? 1 : 0.7,
          alternates: {
            languages: Object.fromEntries(
              routing.locales.map((l) => [
                l,
                host + getPathname({ href: pathname, locale: l }),
              ]),
            ),
          },
        });
      }
    }
  }

  // Entity detail pages on the canonical host, merged across locales so
  // each entity emits one entry with per-locale alternates. A slug only
  // counts for the locale it was resolved in (fallback resolutions use
  // the other locale's slug and must not invent a translation).
  const addMergedEntities = (
    pathname: EntityPathname,
    perLocale: Array<Array<EntityItem>>,
  ) => {
    const byId = new Map<
      string,
      { slugs: Partial<Record<Locale, string>>; publishedAt?: number }
    >();
    perLocale.forEach((items, localeIndex) => {
      const queryLocale = routing.locales[localeIndex];
      for (const item of items) {
        const merged = byId.get(item.id) ?? { slugs: {} };
        if (item.resolvedLocale === queryLocale) {
          merged.slugs[queryLocale] = item.slug;
        }
        if (item.publishedAt !== undefined) merged.publishedAt = item.publishedAt;
        byId.set(item.id, merged);
      }
    });
    for (const merged of byId.values()) {
      const primaryLocale: Locale = merged.slugs.id ? "id" : "en";
      const primarySlug = merged.slugs[primaryLocale];
      if (!primarySlug) continue;
      // One entry set per host, matching the self-canonical per-host
      // metadata strategy of the detail pages themselves.
      for (const host of HOSTS) {
        entries.push({
          url:
            host +
            getPathname({
              href: { pathname, params: { slug: primarySlug } },
              locale: primaryLocale,
            }),
          changeFrequency: "monthly",
          priority: 0.6,
          ...(merged.publishedAt !== undefined
            ? { lastModified: new Date(merged.publishedAt) }
            : {}),
          alternates: {
            languages: Object.fromEntries(
              Object.entries(merged.slugs).map(([l, slug]) => [
                l,
                host +
                  getPathname({
                    href: { pathname, params: { slug: slug as string } },
                    locale: l as Locale,
                  }),
              ]),
            ),
          },
        });
      }
    }
  };

  let failedQueries = 0;
  const perLocale = await Promise.all(
    routing.locales.map(async (locale) => {
      const tracked = <T,>(p: Promise<T>): Promise<T | []> =>
        p.catch((e) => {
          failedQueries += 1;
          console.error("sitemap entity query failed", e);
          return [] as T & [];
        });
      const [events, clubs, communities, posts, twibbons] = await Promise.all([
        tracked(serverQuery(api.content.events.listPublic, { locale })),
        tracked(serverQuery(api.content.organizations.listPublic, { locale, kind: "club" })),
        tracked(serverQuery(api.content.organizations.listPublic, { locale, kind: "community" })),
        tracked(serverQuery(api.content.posts.listPublic, { locale })),
        tracked(serverQuery(api.content.twibbons.listPublic, { locale })),
      ]);
      return { events, clubs, communities, posts, twibbons };
    }),
  );
  // A total backend outage must surface loudly instead of silently
  // serving a static-only sitemap that drops every entity page.
  if (failedQueries >= 10) {
    throw new Error("sitemap: all entity queries failed");
  }
  const pick = (key: "events" | "clubs" | "communities" | "posts" | "twibbons") =>
    perLocale.map((group) => group[key]) as Array<Array<EntityItem>>;
  addMergedEntities("/events/[slug]", pick("events"));
  addMergedEntities("/clubs/[slug]", pick("clubs"));
  addMergedEntities("/communities/[slug]", pick("communities"));
  addMergedEntities("/blog/[slug]", pick("posts"));
  addMergedEntities("/twibbon/[slug]", pick("twibbons"));

  return entries;
}
