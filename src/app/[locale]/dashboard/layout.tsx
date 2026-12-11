import type { ReactNode } from "react";
import { setRequestLocale } from "next-intl/server";
import { DashboardShell } from "@/features/dashboard/DashboardShell";
import { toLocale } from "@/i18n/routing";

export default async function AdminLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  setRequestLocale(toLocale(rawLocale));
  return <DashboardShell>{children}</DashboardShell>;
}
