import { setRequestLocale } from "next-intl/server";
import { toLocale } from "@/i18n/routing";
import { OperatorScanner } from "@/features/operator/OperatorScanner";
import type { Id } from "@/convex/_generated/dataModel";

export default async function OperatorScanPage({
  params,
}: {
  params: Promise<{ locale: string; formId: string }>;
}) {
  const { locale: rawLocale, formId } = await params;
  const locale = toLocale(rawLocale);
  setRequestLocale(locale);
  return <OperatorScanner formId={formId as Id<"forms">} />;
}
