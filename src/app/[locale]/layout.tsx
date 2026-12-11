import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { NextIntlClientProvider } from "next-intl";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import { ConvexAuthNextjsServerProvider } from "@/lib/convexAuth";
import { isLocale, routing, toLocale } from "@/i18n/routing";
import { getRequestOrigin } from "@/lib/siteUrl";
import { ThemeProvider } from "@/components/theme-provider";
import { EmailPrefsSync } from "@/features/auth/EmailPrefsSync";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import "../globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale = toLocale(rawLocale);
  const t = await getTranslations({ locale, namespace: "Metadata" });
  const origin = await getRequestOrigin();
  return {
    metadataBase: origin,
    icons: {
      // PNG/WebP first: the school-domain proxy 404s .ico requests, while
      // these pass through. The .ico remains for agents that only fetch
      // /favicon.ico unaided (served correctly on the canonical domain).
      icon: [
        { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
        { url: "/logo.webp", type: "image/webp" },
        { url: "/favicon.ico", sizes: "any" },
      ],
      apple: "/apple-touch-icon.png",
    },
    title: t("title"),
    description: t("description"),
    alternates: {
      canonical: "./",
      languages: {
        id: origin.origin,
        en: new URL("/en", origin.origin).toString(),
        "x-default": origin.origin,
      },
    },
    openGraph: {
      title: t("title"),
      description: t("description"),
      locale: locale === "en" ? "en_US" : "id_ID",
      type: "website",
      images: [
        {
          url: "/logo.webp",
          width: 680,
          height: 680,
          alt: "Logo OSIS SMAN 1 Bantul",
        },
      ],
    },
  };
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  if (!isLocale(rawLocale)) {
    notFound();
  }
  const locale = rawLocale;
  setRequestLocale(locale);
  const messages = await getMessages({ locale });

  return (
    <html lang={locale} dir="ltr" suppressHydrationWarning>
      <body className={`${inter.variable} antialiased`}>
        <ThemeProvider>
          <NextIntlClientProvider locale={locale} messages={messages}>
            <Suspense>
              <ConvexAuthNextjsServerProvider>
                <NuqsAdapter>
                  <TooltipProvider>
                    <EmailPrefsSync />
                    {children}
                  </TooltipProvider>
                </NuqsAdapter>
              </ConvexAuthNextjsServerProvider>
            </Suspense>
          </NextIntlClientProvider>
          <Toaster richColors position="top-center" />
        </ThemeProvider>
      </body>
    </html>
  );
}
