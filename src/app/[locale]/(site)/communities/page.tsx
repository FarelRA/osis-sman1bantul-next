import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { OrganizationListPage } from "@/features/content/organizationPages";
import { staticPageMetadata } from "@/lib/metadata";
import { toLocale } from "@/i18n/routing";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale = toLocale(rawLocale);
  const t = await getTranslations({ locale, namespace: "Organizations" });
  return staticPageMetadata({ locale, href: "/communities", title: t("communitiesTitle") });
}

export default function CommunitiesPage({ params }: { params: Promise<{ locale: string }> }) {
  return <OrganizationListPage kind="community" params={params} />;
}
