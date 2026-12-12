import { setRequestLocale } from "next-intl/server";
import { toLocale } from "@/i18n/routing";
import { StaffManager } from "@/features/operator/StaffManager";
import type { Id } from "@/convex/_generated/dataModel";

export default async function OperatorAccountsPage({
  params,
}: {
  params: Promise<{ locale: string; formId: string }>;
}) {
  const { locale: rawLocale, formId } = await params;
  const locale = toLocale(rawLocale);
  setRequestLocale(locale);
  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-8">
      <StaffManager formId={formId as Id<"forms">} />
    </main>
  );
}
