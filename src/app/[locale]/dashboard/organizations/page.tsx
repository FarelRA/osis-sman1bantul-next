import { setRequestLocale } from "next-intl/server";
import { OrganizationsDashboard } from "@/features/dashboard/OrganizationsDashboard";
import { toLocale } from "@/i18n/routing";

export default async function Page({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  setRequestLocale(toLocale(rawLocale));
  return <OrganizationsDashboard />;
}
