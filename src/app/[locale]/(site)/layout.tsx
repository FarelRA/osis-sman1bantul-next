import { Suspense, type ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { PageViewTracker } from "@/features/analytics/PageViewTracker";
import { SiteFooter, SiteFooterFallback } from "@/components/layout/SiteFooter";
import { toLocale } from "@/i18n/routing";

export default async function SiteLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale = toLocale(rawLocale);
  const t = await getTranslations("Common");
  return (
    <div className="flex min-h-svh flex-col">
      <PageViewTracker />
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-[60] focus:rounded-lg focus:bg-background focus:px-4 focus:py-2 focus:text-sm focus:font-medium"
      >
        {t("skipToContent")}
      </a>
      <SiteHeader />
      <div id="main-content" tabIndex={-1} className="flex-1 outline-none">{children}</div>
      <Suspense fallback={<SiteFooterFallback />}>
        <SiteFooter locale={locale} />
      </Suspense>
    </div>
  );
}
