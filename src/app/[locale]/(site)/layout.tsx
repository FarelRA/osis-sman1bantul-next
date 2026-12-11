import { Suspense, type ReactNode } from "react";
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
  return (
    <div className="flex min-h-svh flex-col">
      <PageViewTracker />
      <SiteHeader />
      <div className="flex-1">{children}</div>
      <Suspense fallback={<SiteFooterFallback />}>
        <SiteFooter locale={locale} />
      </Suspense>
    </div>
  );
}
