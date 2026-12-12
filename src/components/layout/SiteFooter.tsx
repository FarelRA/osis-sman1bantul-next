import type { Locale } from "@/i18n/routing";
import { serverQuery } from "@/lib/serverFetch";
import { api } from "@/convex/_generated/api";
import { getTranslations } from "next-intl/server";
import { Mail, MessageCircle, Music2 } from "lucide-react";
import { FacebookIcon, InstagramIcon } from "@/components/icons";
import { Link } from "@/i18n/navigation";

export async function SiteFooter({ locale }: { locale: Locale }) {
  const [settings, t, site, nav] = await Promise.all([
    serverQuery(api.content.site.getPublic, { locale }).catch(() => null),
    getTranslations("Site"),
    getTranslations("Common"),
    getTranslations("Nav"),
  ]);
  const quickLinks = [
    { href: "/" as const, label: nav("home") },
    { href: "/sekbid" as const, label: nav("council") },
    { href: "/events" as const, label: nav("events") },
    { href: "/clubs" as const, label: nav("clubs") },
    { href: "/communities" as const, label: nav("communities") },
    { href: "/blog" as const, label: nav("blog") },
    { href: "/about" as const, label: nav("about") },
    { href: "/contact" as const, label: nav("contact") },
  ];
  const contact = settings?.contact;
  const socials = [
    contact?.instagram
      ? { label: "Instagram", href: contact.instagram, Icon: InstagramIcon }
      : null,
    contact?.tiktok
      ? { label: "TikTok", href: contact.tiktok, Icon: Music2 }
      : null,
    contact?.facebook
      ? { label: "Facebook", href: contact.facebook, Icon: FacebookIcon }
      : null,
    contact?.whatsapp
      ? { label: "WhatsApp", href: contact.whatsapp, Icon: MessageCircle }
      : null,
    contact?.email
      ? { label: "Email", href: `mailto:${contact.email}`, Icon: Mail }
      : null,
  ].filter((s): s is NonNullable<typeof s> => s !== null);

  return (
    <footer className="border-t bg-muted/40">
      <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 py-12 md:grid-cols-4">
        <div>
          <p className="font-bold">{site("appName")}</p>
          <p className="mt-2 text-sm text-muted-foreground">{t("footerOrg")}</p>
          {settings?.address ? (
            <p className="mt-1 text-sm text-muted-foreground">
              {settings.address}
            </p>
          ) : null}
        </div>
        <nav aria-label={t("quickLinks")}>
          <p className="mb-3 text-sm font-semibold">{t("quickLinks")}</p>
          <ul className="space-y-2">
            {quickLinks.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="text-sm text-muted-foreground hover:text-foreground">
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        {socials.length > 0 ? (
          <div>
            <p className="mb-3 text-sm font-semibold">Social</p>
            <ul className="space-y-2">
              {socials.map(({ label, href, Icon }) => (
                <li key={label}>
                  <a
                    href={href}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
                  >
                    <Icon className="size-4" /> {label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div />
        )}
        <div className="text-sm text-muted-foreground md:text-right">
          <p>© {new Date().getFullYear()} OSIS SMAN 1 Bantul</p>
          <p className="mt-1">GPL-3.0 · osis-sman1bantul-next</p>
        </div>
      </div>
    </footer>
  );
}

export function SiteFooterFallback() {
  return (
    <footer className="border-t bg-muted/40">
      <div className="mx-auto h-24 w-full max-w-6xl px-4 py-12" />
    </footer>
  );
}
