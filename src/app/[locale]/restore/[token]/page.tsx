import type { Metadata } from "next";

export const metadata: Metadata = { robots: { index: false, follow: false } };

import { setRequestLocale } from "next-intl/server";
import { toLocale } from "@/i18n/routing";
import { Restore } from "@/features/registration/Restore";

export default async function RestorePage({
  params,
}: {
  params: Promise<{ locale: string; token: string }>;
}) {
  const { locale: rawLocale, token } = await params;
  setRequestLocale(toLocale(rawLocale));
  return <Restore token={token} />;
}
