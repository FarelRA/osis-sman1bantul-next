import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { api } from "@/convex/_generated/api";
import { serverQuery } from "@/lib/serverFetch";
import { toLocale } from "@/i18n/routing";
import { EventCard, OrganizationCard, PostCard } from "@/features/content/cards";
import { Countdown } from "@/features/events/Countdown";
import Image from "next/image";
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
  const orgT = await getTranslations("Organizations");

  const [settings, eventsRaw, divisionsRaw, clubsRaw, communitiesRaw, posts, allEventsRaw] =
    await Promise.all([
      serverQuery(api.content.site.getPublic, { locale }).catch(() => null),
      serverQuery(api.content.events.listPublic, { locale, upcomingOnly: true }).catch(() => null),
      serverQuery(api.content.divisions.listPublic, { locale }).catch(() => null),
      serverQuery(api.content.organizations.listPublic, { locale, kind: "club" }).catch(() => null),
      serverQuery(api.content.organizations.listPublic, { locale, kind: "community" }).catch(() => null),
      serverQuery(api.content.posts.listPublic, { locale }).catch(() => []),
      serverQuery(api.content.events.listPublic, { locale }).catch(() => null),
    ]);
  const events = eventsRaw ?? [];
  const divisions = divisionsRaw ?? [];
  const clubs = clubsRaw ?? [];
  const communities = communitiesRaw ?? [];
  const allEvents = allEventsRaw ?? [];
  // Stats are only rendered for queries that succeeded, so a backend
  // hiccup can never masquerade as a genuine "0" count.
  const statItems = [
    ...(divisionsRaw !== null
      ? [
          { label: t("statsDepartments"), value: divisions.filter((d) => d.kind !== "core").length },
          { label: t("statsMembers"), value: divisions.reduce((n, d) => n + d.members.length, 0) },
        ]
      : []),
    ...(allEventsRaw !== null
      ? [{ label: t("statsEvents"), value: allEvents.length }]
      : []),
    ...(clubsRaw !== null && communitiesRaw !== null
      ? [{ label: t("statsClubsComms"), value: clubs.length + communities.length }]
      : []),
  ];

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
          <div className="mt-6 flex flex-wrap gap-3">
            <Button asChild variant="secondary">
              <Link href="/events">{nav("events")}</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/clubs">{nav("clubs")}</Link>
            </Button>
          </div>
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
                <div key={d.id} className="overflow-hidden rounded-xl border bg-background">
                  {(d.imageUrl ?? d.teamPhotoUrl) ? (
                    <div className="relative aspect-[16/8] w-full">
                      <Image src={(d.imageUrl ?? d.teamPhotoUrl) as string} alt={d.name} fill className="object-cover" sizes="(max-width: 768px) 100vw, 400px" />
                    </div>
                  ) : null}
                  {d.imageUrl && d.teamPhotoUrl && d.imageUrl !== d.teamPhotoUrl ? (
                    <div className="relative aspect-[16/8] w-full border-t">
                      <Image src={d.teamPhotoUrl} alt={d.name} fill className="object-cover" sizes="(max-width: 768px) 100vw, 400px" />
                    </div>
                  ) : null}
                  <div className="p-5">
                    <p className="font-semibold">{d.name}</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {d.members[0] ? `${d.members[0].name}` : ""}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {statItems.length > 0 ? (
        <section className="mx-auto w-full max-w-6xl px-4 py-10">
          <div className="grid grid-cols-2 gap-4 text-center sm:grid-cols-4">
            {statItems.map((s) => (
              <div key={s.label} className="rounded-xl border bg-background px-4 py-5">
                <p className="text-2xl font-bold tabular-nums">{s.value}+</p>
                <p className="mt-1 text-sm text-muted-foreground">{s.label}</p>
              </div>
            ))}
          </div>
        </section>
      ) : null}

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
              <EventCard key={e.id} slug={e.slug} title={e.title} description={e.description} date={e.date} location={e.location} imageUrl={e.imageUrl} locale={locale} readMoreLabel={t("joinEvent")} />
            ))}
          </div>
        )}
      </section>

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
              <OrganizationCard key={c.id} kind="club" slug={c.slug} name={c.name} description={c.description} imageUrl={c.logoUrl ?? c.imageUrl} tagline={c.tagline} membersNote={c.membersNote} category={c.category} memberCount={c.memberCount} membersLabel={orgT("membersLabel")} readMoreLabel={t("readMore")} />
            ))}
          </div>
        </section>
      ) : null}

      {/* Communities */}
      {communities.length > 0 ? (
        <section className="mx-auto w-full max-w-6xl px-4 py-14">
          <div className="mb-6 flex items-end justify-between">
            <h2 className="text-2xl font-bold">{t("communities")}</h2>
            <Link href="/communities" className="text-sm font-medium text-navy-700 hover:underline dark:text-navy-300">
              {t("seeAll")} →
            </Link>
          </div>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {communities.slice(0, 4).map((c) => (
              <OrganizationCard key={c.id} kind="community" slug={c.slug} name={c.name} description={c.description} imageUrl={c.logoUrl ?? c.imageUrl} tagline={c.tagline} membersNote={c.membersNote} category={c.category} memberCount={c.memberCount} membersLabel={orgT("membersLabel")} readMoreLabel={t("readMore")} />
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
                <PostCard key={p.id} slug={p.slug} title={p.title} excerpt={p.excerpt} category={p.category} tags={p.tags} publishedAt={p.publishedAt} coverUrl={p.coverUrl} locale={locale} readMoreLabel={t("readMore")} />
              ))}
            </div>
          </div>
        </section>
      ) : null}
      {/* Join CTA */}
      <section className="bg-gradient-to-br from-navy-800 via-navy-700 to-navy-950 py-14 text-white">
        <div className="mx-auto w-full max-w-6xl px-4 text-center">
          <h2 className="text-2xl font-bold">{t("ctaJoinTitle")}</h2>
          <p className="mx-auto mt-2 max-w-xl text-white/85">{t("ctaJoinText")}</p>
          <Button asChild variant="secondary" className="mt-6">
            <Link href="/clubs">{t("clubs")}</Link>
          </Button>
        </div>
      </section>
    </main>
  );
}
