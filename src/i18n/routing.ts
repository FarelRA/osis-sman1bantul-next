import { defineRouting } from "next-intl/routing";

export type Locale = (typeof routing.locales)[number];

/** Narrow a raw [locale] segment. The [locale] layout notFound()s on invalid
 * values before pages render, so the fallback here is unreachable in pages. */
export function toLocale(value: string): Locale {
  return value === "en" ? "en" : "id";
}

export function isLocale(value: string): value is Locale {
  return (routing.locales as readonly string[]).includes(value);
}

export const routing = defineRouting({
  locales: ["id", "en"],
  defaultLocale: "id",
  localePrefix: "as-needed",
  localeDetection: true,
  pathnames: {
    "/": "/",
    "/about": { id: "/tentang", en: "/about" },
    "/contact": { id: "/kontak", en: "/contact" },
    "/sekbid": "/sekbid",
    "/events": { id: "/acara", en: "/events" },
    "/events/[slug]": { id: "/acara/[slug]", en: "/events/[slug]" },
    "/clubs": { id: "/ekskul", en: "/clubs" },
    "/clubs/[slug]": { id: "/ekskul/[slug]", en: "/clubs/[slug]" },
    "/communities": { id: "/komunitas", en: "/communities" },
    "/communities/[slug]": {
      id: "/komunitas/[slug]",
      en: "/communities/[slug]",
    },
    "/blog": "/blog",
    "/blog/[slug]": "/blog/[slug]",
    "/twibbon": "/twibbon",
    "/twibbon/[slug]": "/twibbon/[slug]",
    "/login": "/login",
    "/reset-password": "/reset-password",
    "/verify-email": "/verify-email",
    "/register/[formSlug]": "/register/[formSlug]",
    "/register/[formSlug]/status/[code]": "/register/[formSlug]/status/[code]",
    "/restore/[token]": "/restore/[token]",
    "/dashboard": "/dashboard",
    "/dashboard/events": "/dashboard/events",
    "/dashboard/blog": "/dashboard/blog",
    "/dashboard/organizations": "/dashboard/organizations",
    "/dashboard/divisions": "/dashboard/divisions",
    "/dashboard/twibbons": "/dashboard/twibbons",
    "/dashboard/about": "/dashboard/about",
    "/dashboard/media": "/dashboard/media",
    "/dashboard/users": "/dashboard/users",
    "/dashboard/analytics": "/dashboard/analytics",
    "/dashboard/security": "/dashboard/security",
    "/dashboard/forms": "/dashboard/forms",
    "/dashboard/forms/[formId]/registrations":
      "/dashboard/forms/[formId]/registrations",
    "/dashboard/forms/[formId]/operator": "/dashboard/forms/[formId]/operator",
    "/dashboard/forms/[formId]/operator/scan":
      "/dashboard/forms/[formId]/operator/scan",
    "/dashboard/forms/[formId]/operator/accounts":
      "/dashboard/forms/[formId]/operator/accounts",
  },
});
