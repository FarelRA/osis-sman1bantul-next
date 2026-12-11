import { getTranslations, setRequestLocale } from "next-intl/server";
import { api } from "@/convex/_generated/api";
import { serverQuery } from "@/lib/serverFetch";
import { toLocale } from "@/i18n/routing";
import { EventCard } from "@/features/content/cards";

export default async function EventsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale = toLocale(rawLocale);
  setRequestLocale(locale);
  const t = await getTranslations("Events");
  const events = await serverQuery(api.content.events.listPublic, { locale }).catch(() => []);
  const upcoming = events.filter((e) => e.status === "upcoming");
  const past = events.filter((e) => e.status !== "upcoming");

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pt-28 pb-16">
      <h1 className="mb-8 text-4xl font-bold">{t("title")}</h1>
      {events.length === 0 ? (
        <p className="text-muted-foreground">{t("noEvents")}</p>
      ) : (
        <div className="space-y-12">
          {upcoming.length > 0 ? (
            <section>
              <h2 className="mb-4 text-xl font-semibold">{t("upcoming")}</h2>
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {upcoming.map((e) => (
                  <EventCard key={e.id} slug={e.slug} title={e.title} description={e.description} date={e.date} location={e.location} imageUrl={e.imageUrl} locale={locale} />
                ))}
              </div>
            </section>
          ) : null}
          {past.length > 0 ? (
            <section>
              <h2 className="mb-4 text-xl font-semibold">{t("past")}</h2>
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {past.map((e) => (
                  <EventCard key={e.id} slug={e.slug} title={e.title} description={e.description} date={e.date} location={e.location} imageUrl={e.imageUrl} locale={locale} />
                ))}
              </div>
            </section>
          ) : null}
        </div>
      )}
    </main>
  );
}
