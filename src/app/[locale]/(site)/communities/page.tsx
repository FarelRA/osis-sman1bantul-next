import { OrganizationListPage } from "@/features/content/organizationPages";

export default function CommunitiesPage({ params }: { params: Promise<{ locale: string }> }) {
  return <OrganizationListPage kind="community" params={params} />;
}
