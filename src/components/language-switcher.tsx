"use client";

import { useLocale } from "next-intl";
import { usePathname, useRouter } from "next/navigation";
import { useMutation, useConvexAuth, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Globe } from "lucide-react";

/**
 * Toggles the locale prefix on the CURRENT path (dynamic segments included).
 * Deliberately uses raw path manipulation instead of next-intl's typed
 * navigation, whose pathname union rejects dynamic hrefs at runtime values.
 * Signed-in users also persist preferredLocale for emails/jobs.
 */
export function LanguageSwitcher() {
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const { isAuthenticated } = useConvexAuth();
  const setPreferredLocale = useMutation(api.users.setPreferredLocale);

  const nextLocale = locale === "id" ? "en" : "id";

  // Detail pages carry a slug segment whose localized form may differ;
  // resolve it so switching lands on the correct localized URL.
  const segmentsNow = pathname.split("/").filter(Boolean);
  const restNow = segmentsNow[0] === "en" ? segmentsNow.slice(1) : segmentsNow;
  const detailFirst = restNow[0];
  const detailSlug =
    detailFirst &&
    ["acara", "events", "ekskul", "clubs", "komunitas", "communities", "blog", "twibbon"].includes(
      detailFirst,
    ) &&
    restNow[1]
      ? restNow[1]
      : null;
  const detailKind =
    detailFirst === "acara" || detailFirst === "events"
      ? "event"
      : detailFirst === "ekskul" ||
          detailFirst === "clubs" ||
          detailFirst === "komunitas" ||
          detailFirst === "communities"
        ? "organization"
        : detailFirst === "blog"
          ? "post"
          : detailFirst === "twibbon"
            ? "twibbon"
            : undefined;
  const resolvedSlugs = useQuery(
    api.content.site.resolveSlug,
    detailSlug ? { slug: detailSlug, kind: detailKind } : "skip",
  );

  const handleSwitch = () => {
    if (isAuthenticated) {
      void setPreferredLocale({ locale: nextLocale }).catch(() => {});
    }
    const segments = pathname.split("/").filter(Boolean);
    const rest = segments[0] === "en" ? segments.slice(1) : segments;
    // Strip a localized public prefix (e.g. /acara) back to its internal
    // pathname is unnecessary: ids/en share segment structure except the
    // translated first segment, which we map explicitly below.
    const translated: Record<string, string> = {
      tentang: "about",
      about: "tentang",
      kontak: "contact",
      contact: "kontak",
      acara: "events",
      events: "acara",
      ekskul: "clubs",
      clubs: "ekskul",
      komunitas: "communities",
      communities: "komunitas",
    };
    const firstSegment = rest[0];
    const mapped = firstSegment ? translated[firstSegment] : undefined;
    if (firstSegment && mapped) {
      rest[0] = mapped;
    }
    if (rest[1] && resolvedSlugs?.[nextLocale]) {
      rest[1] = resolvedSlugs[nextLocale] as string;
    }
    const clean = "/" + rest.join("/");
    const target =
      nextLocale === "en" ? `/en${clean === "/" ? "" : clean}` : clean;
    // Preserve query and hash (search forms, anchors) across the switch.
    const suffix = window.location.search + window.location.hash;
    // next-intl persists choice in NEXT_LOCALE cookie; set it explicitly so
    // the proxy's locale detection doesn't bounce the navigation back.
    document.cookie = `NEXT_LOCALE=${nextLocale}; path=/; max-age=31536000; samesite=lax`;
    router.push(target === "" ? "/" : target + suffix);
  };

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={handleSwitch}
      aria-label={locale === "id" ? "EN: Switch to English" : "ID: Ganti ke Bahasa Indonesia"}
    >
      <Globe className="size-4" />
      {locale === "id" ? "EN" : "ID"}
    </Button>
  );
}
