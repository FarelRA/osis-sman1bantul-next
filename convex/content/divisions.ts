import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import type { DataModel, Id } from "../_generated/dataModel";
import { requireSiteAdmin } from "../lib/authz";
import { resolveLocalized, slugify, storageUrl, uniqueSlug, type Ctx } from "../lib/content";
import { localeValidator } from "../lib/validators";

const roleKeyValidator = v.union(
  v.literal("chair"),
  v.literal("vice_chair"),
  v.literal("secretary"),
  v.literal("treasurer"),
  v.literal("coordinator"),
  v.literal("member"),
);

async function translationsFor(ctx: Ctx, divisionId: Id<"divisions">) {
  return await ctx.db
    .query("divisionTranslations")
    .withIndex("by_entity_locale", (q) => q.eq("divisionId", divisionId))
    .collect();
}

const publicDivision = v.object({
  id: v.id("divisions"),
  kind: v.union(v.literal("core"), v.literal("division")),
  number: v.union(v.number(), v.null()),
  slug: v.string(),
  name: v.string(),
  description: v.string(),
  vision: v.union(v.string(), v.null()),
  mission: v.union(v.string(), v.null()),
  imageUrl: v.union(v.string(), v.null()),
  teamPhotoUrl: v.union(v.string(), v.null()),
  sortOrder: v.number(),
  resolvedLocale: localeValidator,
  members: v.array(
    v.object({
      id: v.id("members"),
      name: v.string(),
      roleKey: roleKeyValidator,
      customRole: v.union(v.string(), v.null()),
      photoUrl: v.union(v.string(), v.null()),
      instagram: v.union(v.string(), v.null()),
    }),
  ),
  programs: v.array(
    v.object({
      title: v.string(),
      description: v.string(),
      role: v.union(v.string(), v.null()),
    }),
  ),
});

/** Council page payload: core groups first, then divisions 1..10. */
export const listPublic = query({
  args: { locale: localeValidator },
  returns: v.array(publicDivision),
  handler: async (ctx, { locale }) => {
    const core = await ctx.db
      .query("divisions")
      .withIndex("by_kind_order", (q) => q.eq("kind", "core"))
      .take(20);
    const divs = await ctx.db
      .query("divisions")
      .withIndex("by_kind_order", (q) => q.eq("kind", "division"))
      .take(50);
    const ordered = [...core, ...divs];
    const out = [];
    for (const d of ordered) {
      const rows = await translationsFor(ctx, d._id);
      const resolved = resolveLocalized(rows, locale);
      if (!resolved) continue;
      const members = await ctx.db
        .query("members")
        .withIndex("by_division", (q) => q.eq("divisionId", d._id))
        .take(100);
      const programBases = await ctx.db
        .query("programs")
        .withIndex("by_division", (q) => q.eq("divisionId", d._id))
        .take(50);
      const programs = [];
      for (const pb of programBases) {
        const trs = await ctx.db
          .query("programTranslations")
          .withIndex("by_entity_locale", (q) => q.eq("programId", pb._id))
          .collect();
        const r = resolveLocalized(trs, locale);
        if (r) {
          programs.push({
            title: r.row.title,
            description: r.row.description,
            role: pb.role ?? null,
          });
        }
      }
      out.push({
        id: d._id,
        kind: d.kind,
        number: d.number ?? null,
        slug: resolved.row.slug,
        name: resolved.row.name,
        description: resolved.row.description,
        vision: resolved.row.vision ?? null,
        mission: resolved.row.mission ?? null,
        imageUrl: await storageUrl(ctx, d.imageStorageId),
        teamPhotoUrl: await storageUrl(ctx, d.teamPhotoStorageId),
        sortOrder: d.sortOrder,
        resolvedLocale: resolved.resolvedLocale,
        members: await Promise.all(
          members.map(async (m) => ({
            id: m._id,
            name: m.name,
            roleKey: m.roleKey,
            customRole: m.customRole ?? null,
            photoUrl: await storageUrl(ctx, m.photoStorageId),
            instagram: m.instagram ?? null,
          })),
        ),
        programs,
      });
    }
    return out;
  },
});

// --- admin ---------------------------------------------------------------------

const adminDivision = v.object({
  _id: v.id("divisions"),
  _creationTime: v.number(),
  kind: v.union(v.literal("core"), v.literal("division")),
  number: v.optional(v.number()),
  imageStorageId: v.optional(v.id("_storage")),
  teamPhotoStorageId: v.optional(v.id("_storage")),
  sortOrder: v.number(),
  translations: v.array(
    v.object({
      _id: v.id("divisionTranslations"),
      _creationTime: v.number(),
      divisionId: v.id("divisions"),
      locale: localeValidator,
      slug: v.string(),
      name: v.string(),
      description: v.string(),
      vision: v.optional(v.string()),
      mission: v.optional(v.string()),
    }),
  ),
  members: v.array(
    v.object({
      _id: v.id("members"),
      _creationTime: v.number(),
      divisionId: v.id("divisions"),
      name: v.string(),
      roleKey: roleKeyValidator,
      customRole: v.optional(v.string()),
      photoStorageId: v.optional(v.id("_storage")),
      instagram: v.optional(v.string()),
      sortOrder: v.number(),
    }),
  ),
  programs: v.array(
    v.object({
      _id: v.id("programs"),
      sortOrder: v.number(),
      role: v.optional(v.string()),
      translations: v.array(
        v.object({
          locale: localeValidator,
          title: v.string(),
          description: v.string(),
        }),
      ),
    }),
  ),
});

export const listAdmin = query({
  args: {},
  returns: v.array(adminDivision),
  handler: async (ctx) => {
    await requireSiteAdmin(ctx);
    const all = await ctx.db.query("divisions").take(100);
    const out = [];
    for (const d of all) {
      const members = await ctx.db
        .query("members")
        .withIndex("by_division", (q) => q.eq("divisionId", d._id))
        .take(100);
      const programBases = await ctx.db
        .query("programs")
        .withIndex("by_division", (q) => q.eq("divisionId", d._id))
        .take(50);
      const programs = [];
      for (const pb of programBases) {
        const trs = await ctx.db
          .query("programTranslations")
          .withIndex("by_entity_locale", (q) => q.eq("programId", pb._id))
          .collect();
        programs.push({
          _id: pb._id,
          sortOrder: pb.sortOrder,
          role: pb.role,
          translations: trs.map((r) => ({
            locale: r.locale,
            title: r.title,
            description: r.description,
          })),
        });
      }
      out.push({
        ...d,
        translations: await translationsFor(ctx, d._id),
        members,
        programs,
      });
    }
    out.sort((a, b) => a.sortOrder - b.sortOrder);
    return out;
  },
});

const translationInput = v.object({
  locale: localeValidator,
  slug: v.optional(v.string()),
  name: v.string(),
  description: v.string(),
  vision: v.optional(v.string()),
  mission: v.optional(v.string()),
});

export const upsertDivision = mutation({
  args: {
    id: v.optional(v.id("divisions")),
    base: v.object({
      kind: v.union(v.literal("core"), v.literal("division")),
      number: v.optional(v.number()),
      imageStorageId: v.optional(v.id("_storage")),
      teamPhotoStorageId: v.optional(v.id("_storage")),
      sortOrder: v.number(),
    }),
    translations: v.array(translationInput),
  },
  returns: v.id("divisions"),
  handler: async (ctx, { id, base, translations }) => {
    await requireSiteAdmin(ctx);
    const divisionId = id ?? (await ctx.db.insert("divisions", base));
    if (id) await ctx.db.patch(id, base);
    const existing = await translationsFor(ctx, divisionId);
    const seen = new Set<string>();
    for (const tr of translations) {
      if (seen.has(tr.locale)) throw new Error("duplicate locale");
      seen.add(tr.locale);
      const current = existing.find((r) => r.locale === tr.locale);
      const slug = await uniqueSlug(
        async (locale, candidate) =>
          await ctx.db
            .query("divisionTranslations")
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
          description: tr.description,
          vision: tr.vision,
          mission: tr.mission,
        });
      } else {
        await ctx.db.insert("divisionTranslations", {
          divisionId,
          locale: tr.locale,
          slug,
          name: tr.name,
          description: tr.description,
          vision: tr.vision,
          mission: tr.mission,
        });
      }
    }
    // Delete translations the editor removed, but never the id row:
    // divisions are always live and id is the fallback locale.
    for (const row of existing) {
      if (!seen.has(row.locale) && row.locale !== "id") {
        await ctx.db.delete(row._id);
      }
    }
    return divisionId;
  },
});

export const removeDivision = mutation({
  args: { id: v.id("divisions") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    await requireSiteAdmin(ctx);
    const members = await ctx.db
      .query("members")
      .withIndex("by_division", (q) => q.eq("divisionId", id))
      .collect();
    for (const m of members) await ctx.db.delete(m._id);
    const progs = await ctx.db
      .query("programs")
      .withIndex("by_division", (q) => q.eq("divisionId", id))
      .collect();
    for (const p of progs) await deleteProgramRow(ctx, p._id);
    const trs = await translationsFor(ctx, id);
    for (const t of trs) await ctx.db.delete(t._id);
    await ctx.db.delete(id);
    return null;
  },
});

async function deleteProgramRow(
  ctx: import("convex/server").GenericMutationCtx<DataModel>,
  programId: Id<"programs">,
) {
  const trs = await ctx.db
    .query("programTranslations")
    .withIndex("by_entity_locale", (q) => q.eq("programId", programId))
    .collect();
  for (const t of trs) await ctx.db.delete(t._id);
  await ctx.db.delete(programId);
}

export const removeProgram = mutation({
  args: { id: v.id("programs") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    await requireSiteAdmin(ctx);
    if ((await ctx.db.get("programs", id)) === null) return null;
    await deleteProgramRow(ctx, id);
    return null;
  },
});

export const upsertMember = mutation({
  args: {
    id: v.optional(v.id("members")),
    divisionId: v.id("divisions"),
    name: v.string(),
    roleKey: roleKeyValidator,
    customRole: v.optional(v.string()),
    photoStorageId: v.optional(v.id("_storage")),
    instagram: v.optional(v.string()),
    sortOrder: v.number(),
  },
  returns: v.id("members"),
  handler: async (ctx, args) => {
    await requireSiteAdmin(ctx);
    const { id, ...fields } = args;
    if (id) {
      await ctx.db.patch(id, fields);
      return id;
    }
    return await ctx.db.insert("members", fields);
  },
});

export const removeMember = mutation({
  args: { id: v.id("members") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    await requireSiteAdmin(ctx);
    await ctx.db.delete(id);
    return null;
  },
});

export const upsertProgram = mutation({
  args: {
    id: v.optional(v.id("programs")),
    divisionId: v.optional(v.id("divisions")),
    sortOrder: v.number(),
    role: v.optional(v.string()),
    translations: v.array(
      v.object({
        locale: localeValidator,
        title: v.string(),
        description: v.string(),
      }),
    ),
  },
  returns: v.id("programs"),
  handler: async (ctx, { id, divisionId, sortOrder, role, translations }) => {
    await requireSiteAdmin(ctx);
    const programId =
      id ?? (await ctx.db.insert("programs", { divisionId, sortOrder, role }));
    if (id) await ctx.db.patch(id, { divisionId, sortOrder, role });
    const existing = await ctx.db
      .query("programTranslations")
      .withIndex("by_entity_locale", (q) => q.eq("programId", programId))
      .collect();
    const seen = new Set<string>();
    for (const tr of translations) {
      if (seen.has(tr.locale)) throw new Error("duplicate locale");
      seen.add(tr.locale);
      const current = existing.find((r) => r.locale === tr.locale);
      if (current) {
        await ctx.db.patch(current._id, {
          title: tr.title,
          description: tr.description,
        });
      } else {
        await ctx.db.insert("programTranslations", {
          programId,
          locale: tr.locale,
          title: tr.title,
          description: tr.description,
        });
      }
    }
    for (const row of existing) {
      if (!seen.has(row.locale) && row.locale !== "id") {
        await ctx.db.delete(row._id);
      }
    }
    return programId;
  },
});
