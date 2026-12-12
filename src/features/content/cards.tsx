import Image from "next/image";
import { Link } from "@/i18n/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CalendarDays, MapPin } from "lucide-react";
import { formatDateLong } from "@/lib/format";

export function EventCard({
  slug,
  title,
  description,
  date,
  location,
  imageUrl,
  locale,
  readMoreLabel,
}: {
  slug: string;
  title: string;
  description: string;
  date: number;
  location: string | null;
  imageUrl: string | null;
  locale: string;
  readMoreLabel: string;
}) {
  return (
    <Card className="overflow-hidden">
      {imageUrl ? (
        <div className="relative aspect-[16/9] w-full">
          <Image src={imageUrl} alt={title} fill className="object-cover" sizes="(max-width: 768px) 100vw, 400px" />
        </div>
      ) : null}
      <CardHeader>
        <CardTitle className="line-clamp-1">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="line-clamp-2 text-sm text-muted-foreground">{description}</p>
        <div className="flex flex-col gap-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <CalendarDays className="size-3.5" /> {formatDateLong(date, locale)}
          </span>
          {location ? (
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3.5" /> {location}
            </span>
          ) : null}
        </div>
        <Link
          href={{ pathname: "/events/[slug]", params: { slug } }}
          className="text-sm font-medium text-navy-700 hover:underline dark:text-navy-300"
        >
          {readMoreLabel} →
        </Link>
      </CardContent>
    </Card>
  );
}

export function PostCard({
  slug,
  title,
  excerpt,
  category,
  tags,
  publishedAt,
  coverUrl,
  locale,
  readMoreLabel,
}: {
  slug: string;
  title: string;
  excerpt: string;
  category: string;
  tags?: string[];
  publishedAt: number;
  coverUrl: string | null;
  locale: string;
  readMoreLabel: string;
}) {
  return (
    <Card className="overflow-hidden">
      {coverUrl ? (
        <div className="relative aspect-[16/9] w-full">
          <Image src={coverUrl} alt={title} fill className="object-cover" sizes="(max-width: 768px) 100vw, 400px" />
        </div>
      ) : null}
      <CardHeader>
        <div className="mb-1 flex items-center gap-2">
          <Badge variant="secondary">{category}</Badge>
          <span className="text-xs text-muted-foreground">
            {formatDateLong(publishedAt, locale)}
          </span>
        </div>
        <CardTitle className="line-clamp-2">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="line-clamp-3 text-sm text-muted-foreground">{excerpt}</p>
        {tags && tags.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {tags.map((tag) => (
              <Badge key={tag} variant="outline" className="text-[11px]">{tag}</Badge>
            ))}
          </div>
        ) : null}
        <Link
          href={{ pathname: "/blog/[slug]", params: { slug } }}
          className="text-sm font-medium text-navy-700 hover:underline dark:text-navy-300"
        >
          {readMoreLabel} →
        </Link>
      </CardContent>
    </Card>
  );
}

export function OrganizationCard({
  kind,
  slug,
  name,
  description,
  imageUrl,
  tagline,
  membersNote,
  category,
  memberCount,
  membersLabel,
  readMoreLabel,
}: {
  kind: "club" | "community";
  slug: string;
  name: string;
  description: string;
  imageUrl: string | null;
  tagline?: string | null;
  membersNote?: string | null;
  category?: string | null;
  memberCount?: number | null;
  membersLabel?: string;
  readMoreLabel: string;
}) {
  const pathname = kind === "club" ? "/clubs/[slug]" : "/communities/[slug]";
  return (
    <Card className="overflow-hidden">
      {imageUrl ? (
        <div className="relative aspect-[16/9] w-full">
          <Image src={imageUrl} alt={name} fill className="object-cover" sizes="(max-width: 768px) 100vw, 400px" />
        </div>
      ) : null}
      <CardHeader>
        <CardTitle className="line-clamp-1">{name}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {tagline ? <p className="text-xs font-medium text-navy-700 dark:text-navy-300">{tagline}</p> : null}
        <p className="line-clamp-3 text-sm text-muted-foreground">{description}</p>
        {category ? <p className="text-xs font-medium text-navy-700 dark:text-navy-300">{category}</p> : null}
        {memberCount !== null && memberCount !== undefined ? (
          <p className="text-xs text-muted-foreground">
            {membersLabel ? `${membersLabel}: ` : ""}{memberCount}
          </p>
        ) : null}
        {membersNote ? <p className="text-xs text-muted-foreground">{membersNote}</p> : null}
        <Link
          href={{ pathname, params: { slug } }}
          className="text-sm font-medium text-navy-700 hover:underline dark:text-navy-300"
        >
          {readMoreLabel} →
        </Link>
      </CardContent>
    </Card>
  );
}
