import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getPathname } from "@/i18n/navigation";
import { getRequestOrigin } from "@/lib/siteUrl";
import { routing, type Locale } from "@/i18n/routing";

type Href = Parameters<typeof getPathname>[0]["href"];

/** Canonical + hreflang alternates from per-locale pathnames. */
export async function buildAlternates(
  pathsByLocale: Partial<Record<Locale, string>>,
  canonicalLocale: Locale,
): Promise<Metadata["alternates"]> {
  const origin = await getRequestOrigin();
  const languages = Object.fromEntries(
    Object.entries(pathsByLocale).map(([l, p]) => [
      l,
      new URL(p, origin.origin).toString(),
    ]),
  );
  languages["x-default"] = (languages["id"] ?? languages[canonicalLocale]) as string;
  return { canonical: languages[canonicalLocale], languages };
}

/** Metadata for static/list pages: page title, site description, own canonical. */
export async function staticPageMetadata({
  locale,
  href,
  title,
}: {
  locale: Locale;
  href: Href;
  title: string;
}): Promise<Metadata> {
  const meta = await getTranslations({ locale, namespace: "Metadata" });
  const description = meta("description");
  const alternates = await buildAlternates(
    Object.fromEntries(
      routing.locales.map((l) => [l, getPathname({ href, locale: l })]),
    ) as Partial<Record<Locale, string>>,
    locale,
  );
  return {
    title,
    description,
    alternates,
    openGraph: {
      title,
      description,
      type: "website",
      images: [
        { url: "/osis-square.webp", width: 680, height: 680, alt: "Logo OSIS SMAN 1 Bantul" },
      ],
    },
  };
}

/** Metadata for entity detail pages with per-locale slugs. */
export async function detailMetadata({
  title,
  description,
  image,
  type = "website",
  publishedTime,
  alternates,
}: {
  title: string;
  description: string;
  image?: string | null;
  type?: "website" | "article";
  publishedTime?: string;
  alternates: Metadata["alternates"];
}): Promise<Metadata> {
  return {
    title,
    description,
    alternates,
    openGraph: {
      title,
      description,
      images: image ? [image] : [],
      type,
      ...(publishedTime ? { publishedTime } : {}),
    },
  };
}
