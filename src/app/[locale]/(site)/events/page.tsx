import { getTranslations, setRequestLocale } from "next-intl/server";
import { api } from "@/convex/_generated/api";
import { serverQuery } from "@/lib/serverFetch";
import { toLocale } from "@/i18n/routing";
import { EventsList } from "@/features/events/EventsList";

import type { Metadata } from "next";
import { staticPageMetadata } from "@/lib/metadata";
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale = toLocale(rawLocale);
  const t = await getTranslations({ locale, namespace: "Events" });
  return staticPageMetadata({ locale, href: "/events", title: t("title") });
}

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

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pt-28 pb-16">
      <h1 className="mb-8 text-4xl font-bold">{t("title")}</h1>
      {events.length === 0 ? (
        <p className="text-muted-foreground">{t("noEvents")}</p>
      ) : (
        <EventsList events={events} locale={locale} />
      )}
    </main>
  );
}
