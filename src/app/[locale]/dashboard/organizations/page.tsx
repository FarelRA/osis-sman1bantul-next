import { setRequestLocale } from "next-intl/server";
import { OrganizationsAdmin } from "@/features/dashboard/OrganizationsAdmin";
import { toLocale } from "@/i18n/routing";

export default async function Page({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  setRequestLocale(toLocale(rawLocale));
  return <OrganizationsAdmin />;
}
