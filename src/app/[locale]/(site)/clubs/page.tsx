import { OrganizationListPage } from "@/features/content/organizationPages";

export default function ClubsPage({ params }: { params: Promise<{ locale: string }> }) {
  return <OrganizationListPage kind="club" params={params} />;
}
