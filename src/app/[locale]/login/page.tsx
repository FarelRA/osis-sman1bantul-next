import { setRequestLocale } from "next-intl/server";
import { LoginView } from "@/features/auth/LoginView";
import { toLocale } from "@/i18n/routing";

export default async function LoginPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  setRequestLocale(toLocale(rawLocale));
  return <LoginView />;
}
