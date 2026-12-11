import { setRequestLocale } from "next-intl/server";
import { toLocale } from "@/i18n/routing";
import { OperatorHome } from "@/features/operator/OperatorHome";
import { LoginView } from "@/features/auth/LoginView";
import { isAuthenticatedNextjs } from "@/lib/convexAuth";

export default async function OperatorPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  setRequestLocale(toLocale(rawLocale));
  if (!(await isAuthenticatedNextjs())) {
    return <LoginView />;
  }
  return <OperatorHome />;
}
