import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { api } from "@/convex/_generated/api";
import { serverQuery } from "@/lib/serverFetch";
import { toLocale } from "@/i18n/routing";
import { TwibbonStudio } from "@/features/twibbon/TwibbonStudioLazy";
import { Button } from "@/components/ui/button";
import { ArrowLeft } from "lucide-react";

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
        name={tw.name}
        frameUrl={tw.frameUrl}
        captionTemplate={tw.captionTemplate}
        fields={tw.fields}
      />
    </main>
  );
}
