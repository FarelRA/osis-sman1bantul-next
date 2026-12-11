import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { requireSiteAdmin } from "../lib/authz";
import { resolveLocalized, slugify, storageUrl, uniqueSlug, type Ctx } from "../lib/content";
import { localeValidator, type Locale } from "../lib/validators";

const translationInput = v.object({
  locale: localeValidator,
  slug: v.optional(v.string()),
  title: v.string(),
  excerpt: v.string(),
  contentMarkdown: v.string(),
});

const baseInput = v.object({
  category: v.string(),
  authorName: v.string(),
  coverStorageId: v.optional(v.id("_storage")),
  publishedAt: v.optional(v.number()),
  tags: v.array(v.string()),
});

const publicPost = v.object({
  id: v.id("posts"),
  slug: v.string(),
  title: v.string(),
  excerpt: v.string(),
  category: v.string(),
  authorName: v.string(),
  tags: v.array(v.string()),
  publishedAt: v.number(),
  coverUrl: v.union(v.string(), v.null()),
  resolvedLocale: localeValidator,
  availableLocales: v.array(localeValidator),
});

async function translationsFor(ctx: Ctx, postId: Id<"posts">) {
  return await ctx.db
    .query("postTranslations")
    .withIndex("by_entity_locale", (q) => q.eq("postId", postId))
    .collect();
}

async function toPublic(
  ctx: Ctx,
  post: Doc<"posts">,
  locale: Locale,
) {
  const rows = await translationsFor(ctx, post._id);
  const resolved = resolveLocalized(rows, locale);
  if (!resolved) return null;
  return {
    id: post._id,
    slug: resolved.row.slug,
    title: resolved.row.title,
    excerpt: resolved.row.excerpt,
    category: post.category,
    authorName: post.authorName,
    tags: post.tags,
    publishedAt: post.publishedAt ?? 0,
    coverUrl: await storageUrl(ctx, post.coverStorageId),
    resolvedLocale: resolved.resolvedLocale,
    availableLocales: rows.map((r) => r.locale),
  };
}

export const listPublic = query({
  args: { locale: localeValidator, search: v.optional(v.string()) },
  returns: v.array(publicPost),
  handler: async (ctx, { locale, search }) => {
    const now = Date.now();
    const posts = await ctx.db
      .query("posts")
      .withIndex("by_published_at")
      .order("desc")
      .take(200);
    const live = posts.filter(
      (p) => p.publishedAt !== undefined && p.publishedAt <= now,
    );
    const out = [];
    for (const p of live) {
      const pub = await toPublic(ctx, p, locale);
      if (!pub) continue;
      if (
        search &&
        !`${pub.title} ${pub.excerpt} ${pub.category}`
          .toLowerCase()
          .includes(search.toLowerCase())
      ) {
        continue;
      }
      out.push(pub);
    }
    return out;
  },
});

export const getPublic = query({
  args: { locale: localeValidator, slug: v.string() },
  returns:
    v.union(
      v.object({
        post: publicPost,
        contentMarkdown: v.string(),
        translations: v.array(
          v.object({ locale: localeValidator, slug: v.string() }),
        ),
      }),
      v.null(),
    ),
  handler: async (ctx, { locale, slug }) => {
    // 1) exact locale slug, 2) other-locale slug (canonical redirect handled by caller)
    const direct = await ctx.db
      .query("postTranslations")
      .withIndex("by_locale_slug", (q) => q.eq("locale", locale).eq("slug", slug))
      .unique();
    let row = direct;
    if (row === null) {
      const otherLocale: Locale = locale === "id" ? "en" : "id";
      row = await ctx.db
        .query("postTranslations")
        .withIndex("by_locale_slug", (q) =>
          q.eq("locale", otherLocale).eq("slug", slug),
        )
        .unique();
    }
    if (row === null) return null;
    const post = await ctx.db.get("posts", row.postId);
    if (!post || post.publishedAt === undefined || post.publishedAt > Date.now()) {
      return null;
    }
    const pub = await toPublic(ctx, post, row.locale);
    if (!pub) return null;
    const all = await translationsFor(ctx, post._id);
    return {
      post: pub,
      contentMarkdown: row.contentMarkdown,
      translations: all.map((r) => ({ locale: r.locale, slug: r.slug })),
    };
  },
});

const adminPost = v.object({
  _id: v.id("posts"),
  _creationTime: v.number(),
  category: v.string(),
  authorName: v.string(),
  coverStorageId: v.optional(v.id("_storage")),
  publishedAt: v.optional(v.number()),
  tags: v.array(v.string()),
  translations: v.array(
    v.object({
      _id: v.id("postTranslations"),
      _creationTime: v.number(),
      postId: v.id("posts"),
      locale: localeValidator,
      slug: v.string(),
      title: v.string(),
      excerpt: v.string(),
      contentMarkdown: v.string(),
    }),
  ),
});

export const listAdmin = query({
  args: {},
  returns: v.array(adminPost),
  handler: async (ctx) => {
    await requireSiteAdmin(ctx);
    const posts = await ctx.db.query("posts").order("desc").take(200);
    const out = [];
    for (const p of posts) {
      out.push({ ...p, translations: await translationsFor(ctx, p._id) });
    }
    return out;
  },
});

export const upsert = mutation({
  args: {
    id: v.optional(v.id("posts")),
    base: baseInput,
    translations: v.array(translationInput),
  },
  returns: v.id("posts"),
  handler: async (ctx, { id, base, translations }) => {
    await requireSiteAdmin(ctx);
    const postId =
      id ??
      (await ctx.db.insert("posts", { ...base, tags: base.tags }));
    if (id) {
      await ctx.db.patch(id, {
        ...base,
        coverStorageId: base.coverStorageId ?? undefined,
      });
    }
    const existing = await translationsFor(ctx, postId);
    const localesSeen = new Set<string>();
    for (const tr of translations) {
      if (localesSeen.has(tr.locale)) throw new Error("duplicate locale");
      localesSeen.add(tr.locale);
      const current = existing.find((r) => r.locale === tr.locale);
      const slug = await uniqueSlug(
        async (locale, candidate) =>
          await ctx.db
            .query("postTranslations")
            .withIndex("by_locale_slug", (q) =>
              q.eq("locale", locale).eq("slug", candidate),
            )
            .collect(),
        tr.locale,
        tr.slug ?? slugify(tr.title),
        current?._id as string | undefined,
      );
      if (current) {
        await ctx.db.patch(current._id, {
          slug,
          title: tr.title,
          excerpt: tr.excerpt,
          contentMarkdown: tr.contentMarkdown,
        });
      } else {
        await ctx.db.insert("postTranslations", {
          postId,
          locale: tr.locale,
          slug,
          title: tr.title,
          excerpt: tr.excerpt,
          contentMarkdown: tr.contentMarkdown,
        });
      }
    }
    // Remove translations the editor deleted (locale rows absent from input),
    // but never delete the default-locale row for a published post.
    for (const row of existing) {
      if (!localesSeen.has(row.locale)) {
        if (row.locale === "id" && base.publishedAt !== undefined) continue;
        await ctx.db.delete(row._id);
      }
    }
    return postId;
  },
});

export const remove = mutation({
  args: { id: v.id("posts") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    await requireSiteAdmin(ctx);
    const rows = await translationsFor(ctx, id);
    for (const r of rows) await ctx.db.delete(r._id);
    await ctx.db.delete(id);
    return null;
  },
});
