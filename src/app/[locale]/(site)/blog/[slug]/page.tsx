import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { getPathname, Link } from "@/i18n/navigation";
import { buildAlternates } from "@/lib/metadata";
import { api } from "@/convex/_generated/api";
import { serverQuery } from "@/lib/serverFetch";
import { toLocale } from "@/i18n/routing";
import { Markdown } from "@/features/content/Markdown";
import { formatDateLong } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ArrowLeft } from "lucide-react";

type Params = Promise<{ locale: string; slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale: rawLocale, slug } = await params;
  const locale = toLocale(rawLocale);
  const data = await serverQuery(api.content.posts.getPublic, { locale, slug }).catch(() => null);
  if (!data) return {};
  return {
    title: data.post.title,
    description: data.post.excerpt,
    alternates: await buildAlternates(
      Object.fromEntries(
        data.translations.map((tr) => [
          tr.locale,
          getPathname({
            href: { pathname: "/blog/[slug]", params: { slug: tr.slug } },
            locale: tr.locale,
          }),
        ]),
      ),
      data.post.resolvedLocale,
    ),
    openGraph: {
      title: data.post.title,
      description: data.post.excerpt,
      images: data.post.coverUrl ? [data.post.coverUrl] : [],
      type: "article",
      publishedTime: new Date(data.post.publishedAt).toISOString(),
    },
  };
}

export default async function BlogDetailPage({ params }: { params: Params }) {
  const { locale: rawLocale, slug } = await params;
  const locale = toLocale(rawLocale);
  setRequestLocale(locale);
  let t = await getTranslations("Blog");
  const data = await serverQuery(api.content.posts.getPublic, { locale, slug }).catch(() => null);
  if (!data) notFound();
  const { post } = data;
  // Render in place with the resolved locale instead of redirecting:
  // the school-domain proxy 500s on 3xx upstream responses.
  if (post.resolvedLocale !== locale) {
    setRequestLocale(post.resolvedLocale);
    t = await getTranslations("Blog");
  }

  return (
    <main className="mx-auto w-full max-w-3xl px-4 pt-28 pb-16">
      <Button asChild variant="ghost" size="sm" className="mb-6 -ml-2">
        <Link href="/blog"><ArrowLeft className="mr-1 size-4" /> {t("backToBlog")}</Link>
      </Button>
      {post.coverUrl ? (
        <div className="relative mb-8 aspect-[16/8] w-full overflow-hidden rounded-2xl">
          <Image src={post.coverUrl} alt={post.title} fill className="object-cover" sizes="100vw" priority />
        </div>
      ) : null}
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <Badge variant="secondary">{post.category}</Badge>
        <span>{formatDateLong(post.publishedAt, locale)}</span>
        <span>· {post.authorName}</span>
      </div>
      {post.tags.length > 0 ? (
        <div className="mb-6 flex flex-wrap gap-1">
          {post.tags.map((tag) => (
            <Badge key={tag} variant="outline">{tag}</Badge>
          ))}
        </div>
      ) : null}
      <h1 className="text-3xl font-bold sm:text-4xl">{post.title}</h1>
      <div className="mt-8">
        <Markdown>{data.contentMarkdown}</Markdown>
      </div>
    </main>
  );
}
