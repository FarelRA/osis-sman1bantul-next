import type { Metadata } from "next";
import { getPathname } from "@/i18n/navigation";
import { api } from "@/convex/_generated/api";
import { serverQuery } from "@/lib/serverFetch";
import { toLocale } from "@/i18n/routing";
import { buildAlternates, detailMetadata } from "@/lib/metadata";
import { OrganizationDetailPage } from "@/features/content/organizationPages";

type Params = Promise<{ locale: string; slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale: rawLocale, slug } = await params;
  const locale = toLocale(rawLocale);
  const data = await serverQuery(api.content.organizations.getPublic, {
    locale,
    kind: "community",
    slug,
  }).catch(() => null);
  if (!data) return {};
  const org = data.organization;
  return detailMetadata({
    title: org.name,
    description: org.description,
    image: org.logoUrl ?? org.imageUrl,
    alternates: await buildAlternates(
      Object.fromEntries(
        data.translations.map((tr) => [
          tr.locale,
          getPathname({
            href: { pathname: "/communities/[slug]", params: { slug: tr.slug } },
            locale: tr.locale,
          }),
        ]),
      ),
      org.resolvedLocale,
    ),
  });
}

export default function CommunityDetailPage({ params }: { params: Params }) {
  return <OrganizationDetailPage kind="community" params={params} />;
}
