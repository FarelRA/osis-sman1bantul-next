import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { requireSiteAdmin } from "../lib/authz";
import { resolveLocalized, slugify, storageUrl, uniqueSlug, type Ctx } from "../lib/content";
import {
  localeValidator,
  socialLinkValidator,
  type Locale,
} from "../lib/validators";

const kindValidator = v.union(v.literal("club"), v.literal("community"));

const translationInput = v.object({
  locale: localeValidator,
  slug: v.optional(v.string()),
  name: v.string(),
  tagline: v.optional(v.string()),
  description: v.string(),
  content: v.optional(v.string()),
  membersNote: v.optional(v.string()),
  activities: v.array(v.string()),
});

export const publicOrganization = v.object({
  id: v.id("organizations"),
  kind: kindValidator,
  slug: v.string(),
  name: v.string(),
  tagline: v.union(v.string(), v.null()),
  description: v.string(),
  content: v.union(v.string(), v.null()),
  membersNote: v.union(v.string(), v.null()),
  category: v.union(v.string(), v.null()),
  memberCount: v.union(v.number(), v.null()),
  activities: v.array(v.string()),
  socials: v.array(socialLinkValidator),
  imageUrl: v.union(v.string(), v.null()),
  logoUrl: v.union(v.string(), v.null()),
  resolvedLocale: localeValidator,
  availableLocales: v.array(localeValidator),
});

async function translationsFor(ctx: Ctx, organizationId: Id<"organizations">) {
  return await ctx.db
    .query("organizationTranslations")
    .withIndex("by_entity_locale", (q) => q.eq("organizationId", organizationId))
    .collect();
}

async function toPublic(ctx: Ctx, org: Doc<"organizations">, locale: Locale) {
  const rows = await translationsFor(ctx, org._id);
  const resolved = resolveLocalized(rows, locale);
  if (!resolved) return null;
  return {
    id: org._id,
    kind: org.kind,
    slug: resolved.row.slug,
    name: resolved.row.name,
    tagline: resolved.row.tagline ?? null,
    description: resolved.row.description,
    content: resolved.row.content ?? null,
    membersNote: resolved.row.membersNote ?? null,
    category: org.category ?? null,
    memberCount: org.memberCount ?? null,
    activities: resolved.row.activities,
    socials: org.socials,
    imageUrl: await storageUrl(ctx, org.imageStorageId),
    logoUrl: await storageUrl(ctx, org.logoStorageId),
    resolvedLocale: resolved.resolvedLocale,
    availableLocales: rows.map((r) => r.locale),
  };
}

export const listPublic = query({
  args: { locale: localeValidator, kind: kindValidator },
  returns: v.array(publicOrganization),
  handler: async (ctx, { locale, kind }) => {
    const orgs = await ctx.db
      .query("organizations")
      .withIndex("by_kind_published", (q) => q.eq("kind", kind).eq("published", true))
      .take(200);
    const out = [];
    for (const o of orgs) {
      const pub = await toPublic(ctx, o, locale);
      if (pub) out.push(pub);
    }
    return out;
  },
});

export const getPublic = query({
  args: { locale: localeValidator, kind: kindValidator, slug: v.string() },
  returns:
    v.union(
      v.object({
        organization: publicOrganization,
        translations: v.array(
          v.object({ locale: localeValidator, slug: v.string() }),
        ),
      }),
      v.null(),
    ),
  handler: async (ctx, { locale, kind, slug }) => {
    let row = await ctx.db
      .query("organizationTranslations")
      .withIndex("by_locale_slug", (q) => q.eq("locale", locale).eq("slug", slug))
      .unique();
    if (row === null) {
      const other: Locale = locale === "id" ? "en" : "id";
      row = await ctx.db
        .query("organizationTranslations")
        .withIndex("by_locale_slug", (q) => q.eq("locale", other).eq("slug", slug))
        .unique();
    }
    if (row === null) return null;
    const org = await ctx.db.get("organizations", row.organizationId);
    if (!org || !org.published || org.kind !== kind) return null;
    const pub = await toPublic(ctx, org, row.locale);
    if (!pub) return null;
    const all = await translationsFor(ctx, org._id);
    return {
      organization: pub,
      translations: all.map((r) => ({ locale: r.locale, slug: r.slug })),
    };
  },
});

export const listAdmin = query({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("organizations"),
      _creationTime: v.number(),
      kind: kindValidator,
      imageStorageId: v.optional(v.id("_storage")),
      logoStorageId: v.optional(v.id("_storage")),
      socials: v.array(socialLinkValidator),
      published: v.boolean(),
      sortOrder: v.number(),
      translations: v.array(
        v.object({
          _id: v.id("organizationTranslations"),
          _creationTime: v.number(),
          organizationId: v.id("organizations"),
          locale: localeValidator,
          slug: v.string(),
          name: v.string(),
          tagline: v.optional(v.string()),
          description: v.string(),
          content: v.optional(v.string()),
          membersNote: v.optional(v.string()),
          activities: v.array(v.string()),
        }),
      ),
    }),
  ),
  handler: async (ctx) => {
    await requireSiteAdmin(ctx);
    const orgs = await ctx.db.query("organizations").take(200);
    const out = [];
    for (const o of orgs) {
      out.push({ ...o, translations: await translationsFor(ctx, o._id) });
    }
    return out;
  },
});

export const upsert = mutation({
  args: {
    id: v.optional(v.id("organizations")),
    base: v.object({
      kind: kindValidator,
      imageStorageId: v.optional(v.id("_storage")),
      logoStorageId: v.optional(v.id("_storage")),
      socials: v.array(socialLinkValidator),
      published: v.boolean(),
      sortOrder: v.number(),
      category: v.optional(v.string()),
      memberCount: v.optional(v.number()),
    }),
    translations: v.array(translationInput),
  },
  returns: v.id("organizations"),
  handler: async (ctx, { id, base, translations }) => {
    await requireSiteAdmin(ctx);
    const orgId = id ?? (await ctx.db.insert("organizations", base));
    if (id) await ctx.db.patch(id, base);
    const existing = await translationsFor(ctx, orgId);
    const seen = new Set<string>();
    for (const tr of translations) {
      if (seen.has(tr.locale)) throw new Error("duplicate locale");
      seen.add(tr.locale);
      const current = existing.find((r) => r.locale === tr.locale);
      const slug = await uniqueSlug(
        async (locale, candidate) =>
          await ctx.db
            .query("organizationTranslations")
            .withIndex("by_locale_slug", (q) =>
              q.eq("locale", locale).eq("slug", candidate),
            )
            .collect(),
        tr.locale,
        tr.slug ?? slugify(tr.name),
        current?._id,
      );
      const fields = {
        slug,
        name: tr.name,
        tagline: tr.tagline,
        description: tr.description,
        content: tr.content,
        membersNote: tr.membersNote,
        activities: tr.activities,
      };
      if (current) {
        await ctx.db.patch(current._id, fields);
      } else {
        await ctx.db.insert("organizationTranslations", {
          organizationId: orgId,
          locale: tr.locale,
          ...fields,
        });
      }
    }
    for (const row of existing) {
      if (!seen.has(row.locale)) {
        if (row.locale === "id" && base.published) continue;
        await ctx.db.delete(row._id);
      }
    }
    return orgId;
  },
});

export const remove = mutation({
  args: { id: v.id("organizations") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    await requireSiteAdmin(ctx);
    const rows = await translationsFor(ctx, id);
    for (const r of rows) await ctx.db.delete(r._id);
    await ctx.db.delete(id);
    return null;
  },
});
