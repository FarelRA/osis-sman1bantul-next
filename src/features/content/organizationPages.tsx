import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { api } from "@/convex/_generated/api";
import { serverQuery } from "@/lib/serverFetch";
import { toLocale } from "@/i18n/routing";
import { OrgList } from "@/features/content/OrgList";
import { Markdown } from "@/features/content/Markdown";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import Image from "next/image";
import { ArrowLeft, Check } from "lucide-react";

type Kind = "club" | "community";

export async function OrganizationListPage({
  kind,
  params,
}: {
  kind: Kind;
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale = toLocale(rawLocale);
  setRequestLocale(locale);
  const t = await getTranslations("Organizations");
  const orgs = await serverQuery(api.content.organizations.listPublic, {
    locale,
    kind,
  }).catch(() => []);

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pt-28 pb-16">
      <h1 className="mb-8 text-4xl font-bold">
        {kind === "club" ? t("clubsTitle") : t("communitiesTitle")}
      </h1>
      {orgs.length === 0 ? (
        <p className="text-muted-foreground">{t("empty")}</p>
      ) : (
        <OrgList orgs={orgs} kind={kind} readMoreLabel={t("readMore")} emptyLabel={t("empty")} />
      )}
    </main>
  );
}

export async function OrganizationDetailPage({
  kind,
  params,
}: {
  kind: Kind;
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale: rawLocale, slug } = await params;
  const locale = toLocale(rawLocale);
  setRequestLocale(locale);
  let t = await getTranslations("Organizations");
  const data = await serverQuery(api.content.organizations.getPublic, {
    locale,
    kind,
    slug,
  }).catch(() => null);
  if (!data) notFound();
  const org = data.organization;
  // Render in place with the resolved locale instead of redirecting:
  // the school-domain proxy 500s on 3xx upstream responses.
  if (org.resolvedLocale !== locale) {
    setRequestLocale(org.resolvedLocale);
    t = await getTranslations("Organizations");
  }
  const joinForm = await serverQuery(api.forms.forms.getPublicFormByContext, {
    kind: "organization",
    refId: org.slug,
  }).catch(() => null);

  return (
    <main className="mx-auto w-full max-w-4xl px-4 pt-28 pb-16">
      <Button asChild variant="ghost" size="sm" className="mb-6 -ml-2">
        <Link href={kind === "club" ? "/clubs" : "/communities"}>
          <ArrowLeft className="mr-1 size-4" /> {t("backToList")}
        </Link>
      </Button>
      {(org.logoUrl ?? org.imageUrl) ? (
        <div className="relative mb-8 aspect-[16/8] w-full overflow-hidden rounded-2xl">
          <Image src={(org.logoUrl ?? org.imageUrl) as string} alt={org.name} fill className="object-cover" sizes="100vw" priority />
        </div>
      ) : null}
      <div className="mb-3 flex items-center gap-2">
        <Badge variant="secondary">{kind === "club" ? t("clubsTitle") : t("communitiesTitle")}</Badge>
        {org.tagline ? <span className="text-sm text-muted-foreground">{org.tagline}</span> : null}
      </div>
      <h1 className="text-3xl font-bold sm:text-4xl">{org.name}</h1>
      <p className="mt-3 text-lg text-muted-foreground">{org.description}</p>
      {org.content ? (
        <div className="mt-8">
          <Markdown>{org.content}</Markdown>
        </div>
      ) : null}
      {org.activities.length > 0 ? (
        <section className="mt-10">
          <h2 className="mb-3 text-xl font-semibold">{t("activities")}</h2>
          <ul className="space-y-2">
            {org.activities.map((a) => (
              <li key={a} className="flex items-start gap-2 text-muted-foreground">
                <Check className="mt-0.5 size-4 shrink-0 text-navy-700 dark:text-navy-300" /> {a}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {org.category || org.memberCount !== null ? (
        <p className="mt-8 text-sm text-muted-foreground">
          {org.category ? <span className="font-medium text-foreground">{org.category}</span> : null}
          {org.category && org.memberCount !== null ? " · " : null}
          {org.memberCount !== null ? `${t("membersLabel")}: ${org.memberCount}` : null}
        </p>
      ) : null}
      {org.membersNote ? (
        <p className="mt-4 rounded-lg bg-muted p-4 text-sm">{org.membersNote}</p>
      ) : null}
      {joinForm ? (
        <section className="mt-10 rounded-2xl border bg-muted/40 p-6">
          <h2 className="text-lg font-semibold">{t("joinTitle")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t("joinText")}</p>
          <Button asChild className="mt-4">
            <Link href={{ pathname: "/register/[formSlug]", params: { formSlug: joinForm.slug } }}>
              {t("joinButton")}
            </Link>
          </Button>
        </section>
      ) : null}
      {org.socials.length > 0 ? (
        <div className="mt-6 flex flex-wrap gap-2">
          {org.socials.map((s) => (
            <Button key={s.label} asChild variant="outline" size="sm">
              <a href={s.url} target="_blank" rel="noreferrer">{s.label}</a>
            </Button>
          ))}
        </div>
      ) : null}
    </main>
  );
}
