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
      resolvedLocale: resolved.resolvedLocale,
    };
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
