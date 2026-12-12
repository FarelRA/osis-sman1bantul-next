import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { getPathname, Link } from "@/i18n/navigation";
import { api } from "@/convex/_generated/api";
import { serverQuery } from "@/lib/serverFetch";
import { toLocale } from "@/i18n/routing";
import { getRequestOrigin } from "@/lib/siteUrl";
import { Markdown } from "@/features/content/Markdown";
import { Countdown } from "@/features/events/Countdown";
import { RsvpForm } from "@/features/events/RsvpForm";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import Image from "next/image";
import { ArrowLeft } from "lucide-react";

type Params = Promise<{ locale: string; slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale: rawLocale, slug } = await params;
  const locale = toLocale(rawLocale);
  const origin = await getRequestOrigin();
  const data = await serverQuery(api.content.events.getPublic, { locale, slug }).catch(() => null);
  if (!data) return {};
  return {
    title: data.event.title,
    description: data.event.description,
    alternates: {
      canonical: new URL(
        getPathname({
          href: { pathname: "/events/[slug]", params: { slug: data.event.slug } },
          locale: data.event.resolvedLocale,
        }),
        origin.origin,
      ).toString(),
      languages: Object.fromEntries(
        data.translations.map((tr) => [
          tr.locale,
          new URL(
            getPathname({
              href: { pathname: "/events/[slug]", params: { slug: tr.slug } },
              locale: tr.locale,
            }),
            origin.origin,
          ).toString(),
        ]),
      ),
    },
    openGraph: {
      title: data.event.title,
      description: data.event.description,
      images: data.event.imageUrl ? [data.event.imageUrl] : [],
      type: "website",
    },
  };
}

export default async function EventDetailPage({ params }: { params: Params }) {
  const { locale: rawLocale, slug } = await params;
  const locale = toLocale(rawLocale);
  setRequestLocale(locale);
  let t = await getTranslations("Events");
  const data = await serverQuery(api.content.events.getPublic, { locale, slug }).catch(() => null);
  if (!data) notFound();

  const { event } = data;
  // CTA only when an ACTIVE form is attached (context lookup), so a
  // deleted/archived target never renders a dead-link button.
  const byContext = await serverQuery(api.forms.forms.getPublicFormByContext, {
    kind: "event",
    refId: event.slug,
  }).catch(() => null);
  const bySlug = event.formSlug
    ? await serverQuery(api.forms.forms.getPublicForm, {
        slug: event.formSlug,
      }).catch(() => null)
    : null;
  const linkedForm =
    byContext ?? (bySlug?.isOpen ? bySlug : null);
  // Render in place with the resolved locale instead of redirecting:
  // the school-domain proxy 500s on 3xx upstream responses.
  if (event.resolvedLocale !== locale) {
    setRequestLocale(event.resolvedLocale);
    t = await getTranslations("Events");
  }

  return (
    <main className="mx-auto w-full max-w-4xl px-4 pt-28 pb-16">
      <Button asChild variant="ghost" size="sm" className="mb-6 -ml-2">
        <Link href="/events"><ArrowLeft className="mr-1 size-4" /> {t("backToEvents")}</Link>
      </Button>
      {event.imageUrl ? (
        <div className="relative mb-8 aspect-[16/8] w-full overflow-hidden rounded-2xl">
          <Image src={event.imageUrl} alt={event.title} fill className="object-cover" sizes="100vw" priority />
        </div>
      ) : null}
      <div className="mb-3 flex items-center gap-2">
        <Badge variant={event.status === "upcoming" ? "default" : "secondary"}>
          {event.status === "upcoming" ? t("upcoming") : t("past")}
        </Badge>
        {event.location ? <span className="text-sm text-muted-foreground">{event.location}</span> : null}
      </div>
      <h1 className="text-3xl font-bold sm:text-4xl">{event.title}</h1>
      <p className="mt-3 text-lg text-muted-foreground">{event.description}</p>
      <div className="mt-6">
        <Countdown target={event.date} locale={locale} />
      </div>
      {data.contentMarkdown ? (
        <div className="mt-10">
          <Markdown>{data.contentMarkdown}</Markdown>
        </div>
      ) : null}
      {linkedForm ? (
        <div className="mt-10">
          <Button asChild size="lg">
            <Link href={{ pathname: "/register/[formSlug]", params: { formSlug: linkedForm.slug } }}>
              {t("register")}
            </Link>
          </Button>
        </div>
      ) : null}
      {event.rsvpEnabled ? (
        <div className="mt-10">
          <RsvpForm eventId={event.id} />
        </div>
      ) : null}
    </main>
  );
}
