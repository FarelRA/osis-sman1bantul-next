import type { MetadataRoute } from "next";
import { api } from "@/convex/_generated/api";
import { serverQuery } from "@/lib/serverFetch";
import { getPathname } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";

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

  // Entity detail pages per locale (slugs come from each locale's resolution).
  const addEntities = async (
    pathname:
      | "/events/[slug]"
      | "/clubs/[slug]"
      | "/communities/[slug]"
      | "/blog/[slug]"
      | "/twibbon/[slug]",
    items: Array<{ slug: string; resolvedLocale: string }>,
  ) => {
    for (const item of items) {
      entries.push({
        url:
          HOSTS[0] +
          getPathname({
            href: { pathname, params: { slug: item.slug } },
            locale: item.resolvedLocale as "id" | "en",
          }),
        changeFrequency: "monthly",
        priority: 0.6,
      });
    }
  };

  for (const locale of routing.locales) {
    const [events, clubs, communities, posts, twibbons] = await Promise.all([
      serverQuery(api.content.events.listPublic, { locale }).catch(() => []),
      serverQuery(api.content.organizations.listPublic, { locale, kind: "club" }).catch(() => []),
      serverQuery(api.content.organizations.listPublic, { locale, kind: "community" }).catch(() => []),
      serverQuery(api.content.posts.listPublic, { locale }).catch(() => []),
      serverQuery(api.content.twibbons.listPublic, { locale }).catch(() => []),
    ]);
    await addEntities("/events/[slug]", events);
    await addEntities("/clubs/[slug]", clubs);
    await addEntities("/communities/[slug]", communities);
    await addEntities("/blog/[slug]", posts);
    await addEntities("/twibbon/[slug]", twibbons);
    break; // entity slugs per locale resolved via fallback. One pass per slug set is enough with the canonical host.
  }

  return entries;
}
