import { OrganizationDetailPage } from "@/features/content/organizationPages";

export default function CommunityDetailPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  return <OrganizationDetailPage kind="community" params={params} />;
}
