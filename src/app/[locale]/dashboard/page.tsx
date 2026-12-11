import { setRequestLocale } from "next-intl/server";
import { AdminHome } from "@/features/dashboard/AdminHome";
import { toLocale } from "@/i18n/routing";

export default async function AdminPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  setRequestLocale(toLocale(rawLocale));
  return <AdminHome />;
}
