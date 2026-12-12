"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { PostCard } from "@/features/content/cards";
import { Input } from "@/components/ui/input";
import { Search } from "lucide-react";

type Post = {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  category: string;
  tags: string[];
  publishedAt: number;
  coverUrl: string | null;
};

export function BlogList({ posts, locale }: { posts: Post[]; locale: string }) {
  const t = useTranslations("Blog");
  const common = useTranslations("Common");
  const [q, setQ] = useState("");
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return posts;
    return posts.filter((p) =>
      `${p.title} ${p.excerpt} ${p.category} ${p.tags.join(" ")}`.toLowerCase().includes(needle),
    );
  }, [posts, q]);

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
        <p className="text-muted-foreground">{q.trim() ? t("noResults") : t("noPosts")}</p>
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((p) => (
            <PostCard
              key={p.id}
              slug={p.slug}
              title={p.title}
              excerpt={p.excerpt}
              category={p.category}
              tags={p.tags}
              publishedAt={p.publishedAt}
              coverUrl={p.coverUrl}
              locale={locale}
              readMoreLabel={t("readMore")}
            />
          ))}
        </div>
      )}
    </div>
  );
}
