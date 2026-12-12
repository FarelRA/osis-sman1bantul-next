import type { Metadata } from "next";

export const metadata: Metadata = { robots: { index: false, follow: false } };

import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { api } from "@/convex/_generated/api";
import { serverQuery } from "@/lib/serverFetch";
import { toLocale } from "@/i18n/routing";
import { Wizard } from "@/features/registration/Wizard";

export default async function RegisterPage({
  params,
}: {
  params: Promise<{ locale: string; formSlug: string }>;
}) {
  const { locale: rawLocale, formSlug } = await params;
  const locale = toLocale(rawLocale);
  setRequestLocale(locale);
  const form = await serverQuery(api.forms.forms.getPublicForm, {
    slug: formSlug,
  }).catch(() => null);
  if (!form) notFound();

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10">
      <Wizard form={form} locale={locale} />
    </main>
  );
}
