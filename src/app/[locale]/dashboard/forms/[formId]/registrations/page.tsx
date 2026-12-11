import { setRequestLocale } from "next-intl/server";
import { toLocale } from "@/i18n/routing";
import { RegistrationsDashboard } from "@/features/registrations/RegistrationsDashboard";
import type { Id } from "@/convex/_generated/dataModel";

export default async function RegistrationsPage({
  params,
}: {
  params: Promise<{ locale: string; formId: string }>;
}) {
  const { locale: rawLocale, formId } = await params;
  const locale = toLocale(rawLocale);
  setRequestLocale(locale);
  return (
    <RegistrationsDashboard formId={formId as Id<"forms">} locale={locale} />
  );
}
