import type { Metadata } from "next";

export const metadata: Metadata = { robots: { index: false, follow: false } };

import { setRequestLocale } from "next-intl/server";
import { LoginForm } from "@/features/auth/LoginForm";
import { PasskeyLogin } from "@/features/auth/PasskeyLogin";
import { LanguageSwitcher } from "@/components/language-switcher";
import { toLocale } from "@/i18n/routing";

export default async function LoginPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  setRequestLocale(toLocale(rawLocale));

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-5xl flex-col px-4 py-6">
      <div className="flex justify-end">
        <LanguageSwitcher />
      </div>
      <div className="flex flex-1 flex-col items-center justify-center gap-6">
        <LoginForm />
        <PasskeyLogin />
      </div>
    </main>
  );
}
