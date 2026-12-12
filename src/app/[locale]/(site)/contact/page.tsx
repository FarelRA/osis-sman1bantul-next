import { getTranslations, setRequestLocale } from "next-intl/server";
import { api } from "@/convex/_generated/api";
import { serverQuery } from "@/lib/serverFetch";
import { toLocale } from "@/i18n/routing";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Mail, MessageCircle, Music2, MapPin } from "lucide-react";
import { FacebookIcon, InstagramIcon } from "@/components/icons";

import type { Metadata } from "next";
import { staticPageMetadata } from "@/lib/metadata";
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale = toLocale(rawLocale);
  const t = await getTranslations({ locale, namespace: "Contact" });
  return staticPageMetadata({ locale, href: "/contact", title: t("title") });
}

export default async function ContactPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale = toLocale(rawLocale);
  setRequestLocale(locale);
  const t = await getTranslations("Contact");
  const settings = await serverQuery(api.content.site.getPublic, { locale }).catch(() => null);
  const c = settings?.contact;

  const handleFromUrl = (url: string, fallback: string) => {
    try {
      const seg = new URL(url).pathname.split("/").filter(Boolean).at(-1);
      return seg ? `@${seg}` : fallback;
    } catch {
      return fallback;
    }
  };
  const cards = [
    c?.instagram
      ? { title: "Instagram", desc: t("dmUs"), href: c.instagram, cta: handleFromUrl(c.instagram, "@sabaevent"), Icon: InstagramIcon }
      : null,
    c?.tiktok
      ? { title: "TikTok", desc: t("dmUs"), href: c.tiktok, cta: handleFromUrl(c.tiktok, "@sabaevent"), Icon: Music2 }
      : null,
    c?.facebook
      ? { title: "Facebook", desc: t("dmUs"), href: c.facebook, cta: handleFromUrl(c.facebook, "humas.sabayouth").replace(/^@/, ""), Icon: FacebookIcon }
      : null,
    c?.whatsapp
      ? { title: "WhatsApp", desc: t("messageUs"), href: c.whatsapp, cta: "WhatsApp", Icon: MessageCircle }
      : null,
    c?.email
      ? { title: "Email", desc: t("messageUs"), href: `mailto:${c.email}`, cta: c.email, Icon: Mail }
      : null,
  ].filter((x): x is NonNullable<typeof x> => x !== null);

  return (
    <main className="mx-auto w-full max-w-5xl px-4 pt-28 pb-16">
      <h1 className="text-center text-4xl font-bold">{t("title")}</h1>
      <p className="mx-auto mt-3 max-w-xl text-center text-muted-foreground">{t("subtitle")}</p>
      <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map(({ title, desc, href, cta, Icon }) => (
          <Card key={title} className="text-center">
            <CardHeader>
              <div className="mx-auto mb-2 flex size-12 items-center justify-center rounded-xl bg-gradient-to-br from-navy-700 to-navy-950 text-white">
                <Icon className="size-6" />
              </div>
              <CardTitle>{title}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-muted-foreground">{desc}</p>
              <Button asChild variant="outline" className="w-full">
                <a href={href} target="_blank" rel="noreferrer">{cta}</a>
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>
      {settings?.address ? (
        <p className="mt-10 flex items-center justify-center gap-2 text-center text-sm text-muted-foreground">
          <MapPin className="size-4" /> {settings.address}
        </p>
      ) : null}
    </main>
  );
}
