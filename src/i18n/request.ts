import { getRequestConfig } from "next-intl/server";
import type { DateTimeFormatOptions, NumberFormatOptions } from "use-intl";
import { routing } from "./routing";

export const formats: {
  dateTime: Record<string, DateTimeFormatOptions>;
  number: Record<string, NumberFormatOptions>;
  currency: Record<string, NumberFormatOptions>;
} = {
  dateTime: {
    short: {
      day: "numeric",
      month: "short",
      year: "numeric",
    },
    long: {
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    },
  },
  number: {
    compact: {
      notation: "compact",
      maximumFractionDigits: 1,
    },
  },
  currency: {
    idr: {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    },
  },
};

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale: (typeof routing.locales)[number] =
    requested && routing.locales.includes(requested as "id" | "en")
      ? (requested as "id" | "en")
      : routing.defaultLocale;

  return {
    locale,
    messages: (await import(`../../messages/${locale}.json`)).default,
    formats,
    timeZone: "Asia/Jakarta",
    // No `now`: with Cache Components a computed Date here blocks prerendering.
  };
});
