import { setRequestLocale } from "next-intl/server";
import { toLocale } from "@/i18n/routing";
import { SecuritySettings } from "@/features/auth/SecuritySettings";

export default async function SecurityPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale = toLocale(rawLocale);
  setRequestLocale(locale);
  return <SecuritySettings locale={locale} />;
}
