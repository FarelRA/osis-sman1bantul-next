import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { api } from "@/convex/_generated/api";
import { serverQuery } from "@/lib/serverFetch";
import { toLocale } from "@/i18n/routing";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import Image from "next/image";

import type { Metadata } from "next";
import { staticPageMetadata } from "@/lib/metadata";
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale = toLocale(rawLocale);
  const t = await getTranslations({ locale, namespace: "Twibbon" });
  return staticPageMetadata({ locale, href: "/twibbon", title: t("title") });
}

export default async function TwibbonPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale = toLocale(rawLocale);
  setRequestLocale(locale);
  const t = await getTranslations("Twibbon");
  const twibbons = await serverQuery(api.content.twibbons.listPublic, { locale }).catch(() => []);

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pt-28 pb-16">
      <div className="mb-8 text-center">
        <h1 className="text-4xl font-bold">{t("title")}</h1>
        <p className="mt-2 text-muted-foreground">{t("subtitle")}</p>
      </div>
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {twibbons.map((tw) => (
          <Link key={tw.id} href={{ pathname: "/twibbon/[slug]", params: { slug: tw.slug } }}>
            <Card className="overflow-hidden transition-shadow hover:shadow-md">
              <div className="relative aspect-square w-full">
                <Image src={tw.frameUrl} alt={tw.name} fill className="object-cover" sizes="(max-width: 768px) 100vw, 400px" />
              </div>
              <CardHeader>
                <CardTitle className="text-base">{tw.name}</CardTitle>
              </CardHeader>
              <CardContent>
                <span className="text-sm font-medium text-navy-700 hover:underline dark:text-navy-300">
                  {t("create")} →
                </span>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </main>
  );
}
