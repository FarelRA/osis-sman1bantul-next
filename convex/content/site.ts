import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { requireSiteAdmin } from "../lib/authz";
import { resolveLocalized } from "../lib/content";
import { contactValidator, localeValidator } from "../lib/validators";

const settingsValidator = v.object({
  locale: localeValidator,
  name: v.string(),
  tagline: v.union(v.string(), v.null()),
  vision: v.union(v.string(), v.null()),
  mission: v.union(v.string(), v.null()),
  aboutMarkdown: v.union(v.string(), v.null()),
  contact: contactValidator,
  address: v.union(v.string(), v.null()),
  activities: v.array(
    v.object({ title: v.string(), description: v.string() }),
  ),
  resolvedLocale: localeValidator,
});

/** Site settings for a locale with ID fallback (singleton-per-locale table). */
export const getPublic = query({
  args: { locale: localeValidator },
  returns: v.union(settingsValidator, v.null()),
  handler: async (ctx, { locale }) => {
    const rows = await ctx.db.query("siteSettings").collect();
    const resolved = resolveLocalized(rows, locale);
    if (!resolved) return null;
    const r = resolved.row;
    return {
      locale: r.locale,
      name: r.name,
      tagline: r.tagline ?? null,
      vision: r.vision ?? null,
      mission: r.mission ?? null,
      aboutMarkdown: r.aboutMarkdown ?? null,
      contact: r.contact,
      address: r.address ?? null,
      activities: r.activities ?? [],
      resolvedLocale: resolved.resolvedLocale,
    };
  },
});

/**
 * Resolve a detail slug in either locale to its per-locale slugs, so the
 * language switcher can land on the correctly localized URL. Searches
 * the translation tables with a by_locale_slug index; the first table
 * with a hit in either locale wins, siblings fill the other locale.
 */
const SLUG_TABLES = [
  { table: "eventTranslations", entityKey: "eventId" },
  { table: "organizationTranslations", entityKey: "organizationId" },
  { table: "postTranslations", entityKey: "postId" },
  { table: "twibbonTranslations", entityKey: "twibbonId" },
] as const;

export const resolveSlug = query({
  args: {
    slug: v.string(),
    kind: v.optional(
      v.union(
        v.literal("event"),
        v.literal("organization"),
        v.literal("post"),
        v.literal("twibbon"),
      ),
    ),
  },
  returns: v.union(
    v.object({
      id: v.optional(v.string()),
      en: v.optional(v.string()),
    }),
    v.null(),
  ),
  handler: async (ctx, { slug, kind }) => {
    const kindTable: Record<string, string> = {
      event: "eventTranslations",
      organization: "organizationTranslations",
      post: "postTranslations",
      twibbon: "twibbonTranslations",
    };
    const tables = kind
      ? SLUG_TABLES.filter((r) => r.table === kindTable[kind])
      : SLUG_TABLES;
    for (const { table, entityKey } of tables) {
      let hit: { locale: "id" | "en"; slug: string; entityId: string } | null = null;
      for (const locale of ["id", "en"] as const) {
        const row = await ctx.db
          .query(table)
          .withIndex("by_locale_slug", (q) => q.eq("locale", locale).eq("slug", slug))
          .unique();
        if (row) {
          hit = {
            locale,
            slug: row.slug,
            entityId: String((row as Record<string, unknown>)[entityKey]),
          };
          break;
        }
      }
      if (!hit) continue;
      const found: { id?: string; en?: string } = { [hit.locale]: hit.slug };
      const siblings = await ctx.db
        .query(table)
        .withIndex("by_entity_locale", (q) => q.eq(entityKey, hit!.entityId as never))
        .collect();
      for (const s of siblings) {
        if (!found[s.locale]) found[s.locale] = s.slug;
      }
      return found;
    }
    return null;
  },
});

export const listAdmin = query({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("siteSettings"),
      _creationTime: v.number(),
      locale: localeValidator,
      name: v.string(),
      tagline: v.optional(v.string()),
      vision: v.optional(v.string()),
      mission: v.optional(v.string()),
      aboutMarkdown: v.optional(v.string()),
      contact: contactValidator,
      address: v.optional(v.string()),
      activities: v.optional(
        v.array(v.object({ title: v.string(), description: v.string() })),
      ),
    }),
  ),
  handler: async (ctx) => {
    await requireSiteAdmin(ctx);
    return await ctx.db.query("siteSettings").collect();
  },
});

/** Upsert the settings row for one locale. */
export const upsert = mutation({
  args: {
    locale: localeValidator,
    name: v.string(),
    tagline: v.optional(v.string()),
    vision: v.optional(v.string()),
    mission: v.optional(v.string()),
    aboutMarkdown: v.optional(v.string()),
    contact: contactValidator,
    address: v.optional(v.string()),
    activities: v.optional(
      v.array(v.object({ title: v.string(), description: v.string() })),
    ),
  },
  returns: v.id("siteSettings"),
  handler: async (ctx, args) => {
    await requireSiteAdmin(ctx);
    const existing = await ctx.db
      .query("siteSettings")
      .withIndex("by_locale", (q) => q.eq("locale", args.locale))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, args);
      return existing._id;
    }
    return await ctx.db.insert("siteSettings", args);
  },
});
