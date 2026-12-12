import { getTranslations, setRequestLocale } from "next-intl/server";
import { api } from "@/convex/_generated/api";
import { serverQuery } from "@/lib/serverFetch";
import { toLocale } from "@/i18n/routing";
import { Markdown } from "@/features/content/Markdown";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

import type { Metadata } from "next";
import { staticPageMetadata } from "@/lib/metadata";
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale = toLocale(rawLocale);
  const t = await getTranslations({ locale, namespace: "About" });
  return staticPageMetadata({ locale, href: "/about", title: t("title") });
}

export default async function AboutPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale = toLocale(rawLocale);
  setRequestLocale(locale);
  const t = await getTranslations("About");
  const settings = await serverQuery(api.content.site.getPublic, { locale }).catch(() => null);

  return (
    <main className="mx-auto w-full max-w-4xl px-4 pt-28 pb-16">
      <h1 className="mb-8 text-4xl font-bold">{t("title")}</h1>
      <div className="grid gap-6 md:grid-cols-2">
        {settings?.mission ? (
          <Card>
            <CardHeader><CardTitle>{t("mission")}</CardTitle></CardHeader>
            <CardContent><p className="text-muted-foreground">{settings.mission}</p></CardContent>
          </Card>
        ) : null}
        {settings?.vision ? (
          <Card>
            <CardHeader><CardTitle>{t("vision")}</CardTitle></CardHeader>
            <CardContent><p className="text-muted-foreground">{settings.vision}</p></CardContent>
          </Card>
        ) : null}
      </div>
      {settings?.activities && settings.activities.length > 0 ? (
        <section className="mt-10">
          <h2 className="mb-4 text-2xl font-bold">{t("activities")}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {settings.activities.map((a) => (
              <Card key={a.title}>
                <CardHeader><CardTitle className="text-base">{a.title}</CardTitle></CardHeader>
                <CardContent><p className="text-sm text-muted-foreground">{a.description}</p></CardContent>
              </Card>
            ))}
          </div>
        </section>
      ) : null}
      {settings?.aboutMarkdown ? (
        <div className="mt-10">
          <Markdown>{settings.aboutMarkdown}</Markdown>
        </div>
      ) : null}
      <Card className="mt-10">
        <CardHeader><CardTitle>{t("getInvolved")}</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <p className="text-muted-foreground">{t("getInvolvedText")}</p>
          <Button asChild>
            <Link href="/sekbid">{t("getInvolved")}</Link>
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
