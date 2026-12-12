"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { OrganizationCard } from "@/features/content/cards";
import { Input } from "@/components/ui/input";
import { Search } from "lucide-react";

type Org = {
  id: string;
  slug: string;
  name: string;
  description: string;
  tagline: string | null;
  membersNote: string | null;
  category: string | null;
  memberCount: number | null;
  imageUrl: string | null;
  logoUrl: string | null;
};

export function OrgList({
  orgs,
  kind,
  readMoreLabel,
  emptyLabel,
}: {
  orgs: Org[];
  kind: "club" | "community";
  readMoreLabel: string;
  emptyLabel: string;
}) {
  const t = useTranslations("Organizations");
  const common = useTranslations("Common");
  const [q, setQ] = useState("");
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return orgs;
    return orgs.filter((o) =>
      `${o.name} ${o.description} ${o.tagline ?? ""} ${o.membersNote ?? ""} ${o.category ?? ""} ${o.memberCount ?? ""}`.toLowerCase().includes(needle),
    );
  }, [orgs, q]);

  return (
    <div className="space-y-6">
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("searchPlaceholder")}
          aria-label={common("search")}
          className="pl-9"
        />
      </div>
      {q.trim() ? (
        <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
          {filtered.length}
        </p>
      ) : null}
      {filtered.length === 0 ? (
        <p className="text-muted-foreground">{q.trim() ? t("noResults") : emptyLabel}</p>
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((o) => (
            <OrganizationCard
              key={o.id}
              kind={kind}
              slug={o.slug}
              name={o.name}
              description={o.description}
              imageUrl={o.logoUrl ?? o.imageUrl}
              tagline={o.tagline}
              membersNote={o.membersNote}
              category={o.category}
              memberCount={o.memberCount}
              membersLabel={t("membersLabel")}
              readMoreLabel={readMoreLabel}
            />
          ))}
        </div>
      )}
    </div>
  );
}
