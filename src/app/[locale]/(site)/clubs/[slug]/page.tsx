import { OrganizationDetailPage } from "@/features/content/organizationPages";

export default function ClubDetailPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  return <OrganizationDetailPage kind="club" params={params} />;
}
