import type { ReactNode } from "react";
import { setRequestLocale } from "next-intl/server";
import { AdminShell } from "@/features/dashboard/AdminShell";
import { LoginView } from "@/features/auth/LoginView";
import { isAuthenticatedNextjs } from "@/lib/convexAuth";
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
  // Auth gate rendered in place (no HTTP redirect): the school-domain
  // proxy cannot pass 3xx responses through (500), so protected areas
  // serve the sign-in view directly at the same URL when unauthenticated.
  if (!(await isAuthenticatedNextjs())) {
    return <LoginView />;
  }
  return <AdminShell>{children}</AdminShell>;
}
