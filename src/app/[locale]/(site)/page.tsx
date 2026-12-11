import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { api } from "@/convex/_generated/api";
import { serverQuery } from "@/lib/serverFetch";
import { toLocale } from "@/i18n/routing";
import { EventCard, OrganizationCard, PostCard } from "@/features/content/cards";
import { Countdown } from "@/features/events/Countdown";
import { Button } from "@/components/ui/button";
import { ArrowRight } from "lucide-react";

export default async function HomePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale = toLocale(rawLocale);
  setRequestLocale(locale);
  const t = await getTranslations("Home2");
  const nav = await getTranslations("Nav");

  const [settings, events, divisions, clubs, posts] = await Promise.all([
    serverQuery(api.content.site.getPublic, { locale }).catch(() => null),
    serverQuery(api.content.events.listPublic, { locale, upcomingOnly: true }).catch(() => []),
    serverQuery(api.content.divisions.listPublic, { locale }).catch(() => []),
    serverQuery(api.content.organizations.listPublic, { locale, kind: "club" }).catch(() => []),
    serverQuery(api.content.posts.listPublic, { locale }).catch(() => []),
  ]);

  const heroEvent = events[0];
  const core = divisions.filter((d) => d.kind === "core");

  return (
    <main>
      {/* Hero */}
      <section className="bg-gradient-to-br from-navy-800 via-navy-700 to-navy-950 pt-32 pb-20 text-white">
        <div className="mx-auto w-full max-w-6xl px-4">
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
            {settings?.name ?? "OSIS SMAN 1 Bantul"}
          </h1>
          {settings?.tagline ? (
            <p className="mt-3 max-w-2xl text-lg text-white/85">{settings.tagline}</p>
          ) : null}
          {heroEvent ? (
            <div className="mt-8 space-y-3">
              <p className="text-sm font-semibold tracking-wide text-white/70 uppercase">
                {t("upcomingEvents")}
              </p>
              <p className="text-2xl font-bold">{heroEvent.title}</p>
              <Countdown target={heroEvent.date} locale={locale} />
              <Button asChild variant="secondary" className="mt-2">
                <Link href={{ pathname: "/events/[slug]", params: { slug: heroEvent.slug } }}>
                  {t("joinEvent")} <ArrowRight className="ml-1 size-4" />
                </Link>
              </Button>
            </div>
          ) : null}
        </div>
      </section>

      {/* Upcoming events */}
      <section className="mx-auto w-full max-w-6xl px-4 py-14">
        <div className="mb-6 flex items-end justify-between">
          <h2 className="text-2xl font-bold">{t("upcomingEvents")}</h2>
          <Link href="/events" className="text-sm font-medium text-navy-700 hover:underline dark:text-navy-300">
            {t("seeAll")} →
          </Link>
        </div>
        {events.length === 0 ? (
          <p className="text-muted-foreground">{t("noEvents")}</p>
        ) : (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {events.slice(0, 3).map((e) => (
              <EventCard key={e.id} slug={e.slug} title={e.title} description={e.description} date={e.date} location={e.location} imageUrl={e.imageUrl} locale={locale} />
            ))}
          </div>
        )}
      </section>

      {/* Council teaser */}
      {core.length > 0 ? (
        <section className="bg-muted/40 py-14">
          <div className="mx-auto w-full max-w-6xl px-4">
            <div className="mb-6 flex items-end justify-between">
              <h2 className="text-2xl font-bold">{t("council")}</h2>
              <Link href="/sekbid" className="text-sm font-medium text-navy-700 hover:underline dark:text-navy-300">
                {t("seeAll")} →
              </Link>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              {core.map((d) => (
                <div key={d.id} className="rounded-xl border bg-background p-5">
                  <p className="font-semibold">{d.name}</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {d.members[0] ? `${d.members[0].name}` : ""}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {/* Clubs */}
      {clubs.length > 0 ? (
        <section className="mx-auto w-full max-w-6xl px-4 py-14">
          <div className="mb-6 flex items-end justify-between">
            <h2 className="text-2xl font-bold">{nav("clubs")}</h2>
            <Link href="/clubs" className="text-sm font-medium text-navy-700 hover:underline dark:text-navy-300">
              {t("seeAll")} →
            </Link>
          </div>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {clubs.slice(0, 4).map((c) => (
              <OrganizationCard key={c.id} kind="club" slug={c.slug} name={c.name} description={c.description} imageUrl={c.imageUrl} readMoreLabel={t("readMore")} />
            ))}
          </div>
        </section>
      ) : null}

      {/* Latest posts */}
      {posts.length > 0 ? (
        <section className="bg-muted/40 py-14">
          <div className="mx-auto w-full max-w-6xl px-4">
            <div className="mb-6 flex items-end justify-between">
              <h2 className="text-2xl font-bold">{t("latestPosts")}</h2>
              <Link href="/blog" className="text-sm font-medium text-navy-700 hover:underline dark:text-navy-300">
                {t("seeAll")} →
              </Link>
            </div>
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {posts.slice(0, 3).map((p) => (
                <PostCard key={p.id} slug={p.slug} title={p.title} excerpt={p.excerpt} category={p.category} publishedAt={p.publishedAt} coverUrl={p.coverUrl} locale={locale} readMoreLabel={t("readMore")} />
              ))}
            </div>
          </div>
        </section>
      ) : null}
    </main>
  );
}
