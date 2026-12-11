import { setRequestLocale } from "next-intl/server";
import { toLocale } from "@/i18n/routing";
import { OperatorHome } from "@/features/operator/OperatorHome";

export default async function OperatorPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  setRequestLocale(toLocale(rawLocale));
  return <OperatorHome />;
}
