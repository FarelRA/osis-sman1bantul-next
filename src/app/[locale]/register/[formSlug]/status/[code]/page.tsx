import type { Metadata } from "next";

export const metadata: Metadata = { robots: { index: false, follow: false } };

import { setRequestLocale } from "next-intl/server";
import { toLocale } from "@/i18n/routing";
import { StatusCheck } from "@/features/registration/StatusCheck";

export default async function RegisterStatusPage({
  params,
}: {
  params: Promise<{ locale: string; formSlug: string; code: string }>;
}) {
  const { locale: rawLocale, code } = await params;
  const locale = toLocale(rawLocale);
  setRequestLocale(locale);
  return (
    <main className="flex min-h-svh items-center justify-center px-4 py-10">
      <StatusCheck locale={locale} initialCode={code} />
    </main>
  );
}
