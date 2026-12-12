"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { EventCard } from "@/features/content/cards";
import { Input } from "@/components/ui/input";
import { Search } from "lucide-react";

type EventItem = {
  id: string;
  slug: string;
  title: string;
  description: string;
  date: number;
  location: string | null;
  imageUrl: string | null;
  status: string;
};

export function EventsList({
  events,
  locale,
}: {
  events: EventItem[];
  locale: string;
}) {
  const t = useTranslations("Events");
  const homeT = useTranslations("Home2");
  const common = useTranslations("Common");
  const [q, setQ] = useState("");
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return events;
    return events.filter((e) =>
      `${e.title} ${e.description} ${e.location ?? ""}`.toLowerCase().includes(needle),
    );
  }, [events, q]);

  const upcoming = filtered.filter((e) => e.status === "upcoming");
  const past = filtered.filter((e) => e.status !== "upcoming");

  return (
    <div className="space-y-12">
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("searchPlaceholder")}
          aria-label={common("search")}
          className="pl-9"
        />
      </div>
      {q.trim() ? (
        <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
          {filtered.length}
        </p>
      ) : null}
      {filtered.length === 0 ? (
        <p className="text-muted-foreground">{q.trim() ? t("noResults") : t("noEvents")}</p>
      ) : (
        <>
          {upcoming.length > 0 ? (
            <section>
              <h2 className="mb-4 text-xl font-semibold">{t("upcoming")}</h2>
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {upcoming.map((e) => (
                  <EventCard key={e.id} slug={e.slug} title={e.title} description={e.description} date={e.date} location={e.location} imageUrl={e.imageUrl} locale={locale} readMoreLabel={homeT("joinEvent")} />
                ))}
              </div>
            </section>
          ) : null}
          {past.length > 0 ? (
            <section>
              <h2 className="mb-4 text-xl font-semibold">{t("past")}</h2>
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {past.map((e) => (
                  <EventCard key={e.id} slug={e.slug} title={e.title} description={e.description} date={e.date} location={e.location} imageUrl={e.imageUrl} locale={locale} readMoreLabel={homeT("joinEvent")} />
                ))}
              </div>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
