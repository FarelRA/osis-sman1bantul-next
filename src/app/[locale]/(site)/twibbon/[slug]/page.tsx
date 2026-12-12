import type { Metadata } from "next";
import { getPathname } from "@/i18n/navigation";
import { buildAlternates, detailMetadata } from "@/lib/metadata";
import { routing } from "@/i18n/routing";

import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { api } from "@/convex/_generated/api";
import { serverQuery } from "@/lib/serverFetch";
import { toLocale } from "@/i18n/routing";
import { TwibbonStudio } from "@/features/twibbon/TwibbonStudioLazy";
import { Button } from "@/components/ui/button";
import { ArrowLeft } from "lucide-react";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale, slug } = await params;
  const locale = toLocale(rawLocale);
  const tw = await serverQuery(api.content.twibbons.getPublic, { locale, slug }).catch(() => null);
  if (!tw) return {};
  const lists = await Promise.all(
    routing.locales.map((l) => serverQuery(api.content.twibbons.listPublic, { locale: l }).catch(() => [])),
  );
  const byLocale: Partial<Record<(typeof routing.locales)[number], string>> = {};
  routing.locales.forEach((l, i) => {
    const hit = lists[i]?.find((x) => x.id === tw.id && x.resolvedLocale === l);
    if (hit) byLocale[l] = getPathname({ href: { pathname: "/twibbon/[slug]", params: { slug: hit.slug } }, locale: l });
  });
  const description = tw.captionTemplate.replace(/\{(\w+)\}/g, "").replace(/\s+/g, " ").trim() || tw.name;
  return detailMetadata({
    title: tw.name,
    description,
    image: tw.frameUrl,
    alternates: await buildAlternates(byLocale, tw.resolvedLocale),
  });
}

export default async function TwibbonDetailPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale: rawLocale, slug } = await params;
  const locale = toLocale(rawLocale);
  setRequestLocale(locale);
  let t = await getTranslations("Twibbon");
  const tw = await serverQuery(api.content.twibbons.getPublic, { locale, slug }).catch(() => null);
  if (!tw) notFound();
  // Render in place with the resolved locale instead of redirecting:
  // the school-domain proxy 500s on 3xx upstream responses.
  if (tw.resolvedLocale !== locale) {
    setRequestLocale(tw.resolvedLocale);
    t = await getTranslations("Twibbon");
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pt-28 pb-16">
      <Button asChild variant="ghost" size="sm" className="mb-6 -ml-2">
        <Link href="/twibbon"><ArrowLeft className="mr-1 size-4" /> {t("title")}</Link>
      </Button>
      <TwibbonStudio
        key={tw.id}
        name={tw.name}
        frameUrl={tw.frameUrl}
        captionTemplate={tw.captionTemplate}
        fields={tw.fields}
      />
    </main>
  );
}
