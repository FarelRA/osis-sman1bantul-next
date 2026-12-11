import { setRequestLocale } from "next-intl/server";
import { DashboardHome } from "@/features/dashboard/DashboardHome";
import { toLocale } from "@/i18n/routing";

export default async function AdminPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  setRequestLocale(toLocale(rawLocale));
  return <DashboardHome />;
}
