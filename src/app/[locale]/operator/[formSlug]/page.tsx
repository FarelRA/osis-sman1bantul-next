import { setRequestLocale } from "next-intl/server";
import { toLocale } from "@/i18n/routing";
import { OperatorConsole } from "@/features/operator/OperatorConsole";

export default async function OperatorFormPage({
  params,
}: {
  params: Promise<{ locale: string; formSlug: string }>;
}) {
  const { locale: rawLocale, formSlug } = await params;
  setRequestLocale(toLocale(rawLocale));
  return <OperatorConsole formSlug={formSlug} />;
}
