import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { requireSiteAdmin } from "../lib/authz";
import { resolveLocalized, slugify, storageUrl, uniqueSlug, type Ctx } from "../lib/content";
import {
  localeValidator,
  twibbonFieldValidator,
  type Locale,
} from "../lib/validators";

async function translationsFor(ctx: Ctx, twibbonId: Id<"twibbons">) {
  return await ctx.db
    .query("twibbonTranslations")
    .withIndex("by_entity_locale", (q) => q.eq("twibbonId", twibbonId))
    .collect();
}

export const publicTwibbon = v.object({
  id: v.id("twibbons"),
  slug: v.string(),
  name: v.string(),
  captionTemplate: v.string(),
  fields: v.array(twibbonFieldValidator),
  frameUrl: v.string(),
  resolvedLocale: localeValidator,
});

export const listPublic = query({
  args: { locale: localeValidator },
  returns: v.array(publicTwibbon),
  handler: async (ctx, { locale }) => {
    const rows = await ctx.db
      .query("twibbons")
      .withIndex("by_published_order", (q) => q.eq("published", true))
      .take(100);
    const out = [];
    for (const tw of rows) {
      const trs = await translationsFor(ctx, tw._id);
      const resolved = resolveLocalized(trs, locale);
      if (!resolved) continue;
      const frameUrl = await storageUrl(ctx, tw.frameStorageId);
      if (!frameUrl) continue;
      out.push({
        id: tw._id,
        slug: resolved.row.slug,
        name: resolved.row.name,
        captionTemplate: resolved.row.captionTemplate,
        fields: resolved.row.fields,
        frameUrl,
        resolvedLocale: resolved.resolvedLocale,
      });
    }
    return out;
  },
});

export const getPublic = query({
  args: { locale: localeValidator, slug: v.string() },
  returns: v.union(publicTwibbon, v.null()),
  handler: async (ctx, { locale, slug }) => {
    let row = await ctx.db
      .query("twibbonTranslations")
      .withIndex("by_locale_slug", (q) => q.eq("locale", locale).eq("slug", slug))
      .unique();
    if (row === null) {
      const other: Locale = locale === "id" ? "en" : "id";
      row = await ctx.db
        .query("twibbonTranslations")
        .withIndex("by_locale_slug", (q) => q.eq("locale", other).eq("slug", slug))
        .unique();
    }
    if (row === null) return null;
    const tw = await ctx.db.get("twibbons", row.twibbonId);
    if (!tw || !tw.published) return null;
    const frameUrl = await storageUrl(ctx, tw.frameStorageId);
    if (!frameUrl) return null;
    return {
      id: tw._id,
      slug: row.slug,
      name: row.name,
      captionTemplate: row.captionTemplate,
      fields: row.fields,
      frameUrl,
      resolvedLocale: row.locale,
    };
  },
});

export const listAdmin = query({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("twibbons"),
      _creationTime: v.number(),
      frameStorageId: v.id("_storage"),
      published: v.boolean(),
      sortOrder: v.number(),
      translations: v.array(
        v.object({
          _id: v.id("twibbonTranslations"),
          _creationTime: v.number(),
          twibbonId: v.id("twibbons"),
          locale: localeValidator,
          slug: v.string(),
          name: v.string(),
          captionTemplate: v.string(),
          fields: v.array(twibbonFieldValidator),
        }),
      ),
    }),
  ),
  handler: async (ctx) => {
    await requireSiteAdmin(ctx);
    const rows = await ctx.db.query("twibbons").take(100);
    const out = [];
    for (const tw of rows) {
      out.push({ ...tw, translations: await translationsFor(ctx, tw._id) });
    }
    return out;
  },
});

export const upsert = mutation({
  args: {
    id: v.optional(v.id("twibbons")),
    base: v.object({
      frameStorageId: v.id("_storage"),
      published: v.boolean(),
      sortOrder: v.number(),
    }),
    translations: v.array(
      v.object({
        locale: localeValidator,
        slug: v.optional(v.string()),
        name: v.string(),
        captionTemplate: v.string(),
        fields: v.array(twibbonFieldValidator),
      }),
    ),
  },
  returns: v.id("twibbons"),
  handler: async (ctx, { id, base, translations }) => {
    await requireSiteAdmin(ctx);
    const twibbonId = id ?? (await ctx.db.insert("twibbons", base));
    if (id) await ctx.db.patch(id, base);
    const existing = await translationsFor(ctx, twibbonId);
    const seen = new Set<string>();
    for (const tr of translations) {
      if (seen.has(tr.locale)) throw new Error("duplicate locale");
      seen.add(tr.locale);
      const current = existing.find((r) => r.locale === tr.locale);
      const slug = await uniqueSlug(
        async (locale, candidate) =>
          await ctx.db
            .query("twibbonTranslations")
            .withIndex("by_locale_slug", (q) =>
              q.eq("locale", locale).eq("slug", candidate),
            )
            .collect(),
        tr.locale,
        tr.slug ?? slugify(tr.name),
        current?._id,
      );
      if (current) {
        await ctx.db.patch(current._id, {
          slug,
          name: tr.name,
          captionTemplate: tr.captionTemplate,
          fields: tr.fields,
        });
      } else {
        await ctx.db.insert("twibbonTranslations", {
          twibbonId,
          locale: tr.locale,
          slug,
          name: tr.name,
          captionTemplate: tr.captionTemplate,
          fields: tr.fields,
        });
      }
    }
    for (const row of existing) {
      if (!seen.has(row.locale)) {
        if (row.locale === "id" && base.published) continue;
        await ctx.db.delete(row._id);
      }
    }
    return twibbonId;
  },
});

export const remove = mutation({
  args: { id: v.id("twibbons") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    await requireSiteAdmin(ctx);
    const rows = await translationsFor(ctx, id);
    for (const r of rows) await ctx.db.delete(r._id);
    await ctx.db.delete(id);
    return null;
  },
});
