import { setRequestLocale } from "next-intl/server";
import { toLocale } from "@/i18n/routing";
import { OperatorConsole } from "@/features/operator/OperatorConsole";
import { LoginView } from "@/features/auth/LoginView";
import { isAuthenticatedNextjs } from "@/lib/convexAuth";

export default async function OperatorFormPage({
  params,
}: {
  params: Promise<{ locale: string; formSlug: string }>;
}) {
  const { locale: rawLocale, formSlug } = await params;
  setRequestLocale(toLocale(rawLocale));
  if (!(await isAuthenticatedNextjs())) {
    return <LoginView />;
  }
  return <OperatorConsole formSlug={formSlug} />;
}
