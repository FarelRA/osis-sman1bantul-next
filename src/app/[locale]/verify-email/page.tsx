import type { Metadata } from "next";

export const metadata: Metadata = { robots: { index: false, follow: false } };

import { setRequestLocale } from "next-intl/server";
import { VerificationLink } from "@/features/auth/VerificationLink";
import { toLocale } from "@/i18n/routing";

export default async function VerifyEmailPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  setRequestLocale(toLocale(rawLocale));

  return (
    <main className="flex min-h-svh items-center justify-center px-4">
      <VerificationLink />
    </main>
  );
}
