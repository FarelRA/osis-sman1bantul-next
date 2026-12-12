import type { Metadata } from "next";

export const metadata: Metadata = { robots: { index: false, follow: false } };

import { setRequestLocale } from "next-intl/server";
import { toLocale } from "@/i18n/routing";
import { ResetPassword } from "@/features/auth/ResetPassword";

export default async function ResetPasswordPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  setRequestLocale(toLocale(rawLocale));
  return (
    <main className="flex min-h-svh items-center justify-center px-4">
      <ResetPassword />
    </main>
  );
}
