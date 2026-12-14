import type { Metadata } from "next";

export const metadata: Metadata = { robots: { index: false, follow: false } };

import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { api } from "@/convex/_generated/api";
import { serverQuery } from "@/lib/serverFetch";
import { toLocale } from "@/i18n/routing";
import { cookies } from "next/headers";
import { fetchQuery } from "convex/nextjs";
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

  // Server-side claim cookie seed (owner decision 2026-12-15): resolve
  // the signed cookie to a claim so the wizard resumes without relying
  // on localStorage. Mismatch or absence falls back to a fresh start.
  const cookieValue = (await cookies()).get("osis-claim")?.value;
  let seedClaim: { code: string; claimToken: string } | null = null;
  if (cookieValue) {
    const resolved = await fetchQuery(
      api.registrations.public.resolveClaimByCookie,
      { cookieValue },
    ).catch(() => null);
    if (resolved && resolved.slug === form.slug) {
      seedClaim = { code: resolved.code, claimToken: resolved.claimToken };
    }
  }

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10">
      <Wizard form={form} locale={locale} seedClaim={seedClaim} />
    </main>
  );
}
