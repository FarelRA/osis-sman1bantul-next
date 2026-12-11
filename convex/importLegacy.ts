import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { uniqueSlug } from "./lib/content";
import {
  contactValidator,
  formSettingsValidator,
  localeValidator,
  localizedStringValidator,
  socialLinkValidator,
  stepDefValidator,
  twibbonFieldValidator,
} from "./lib/validators";

/**
 * Legacy-content import primitives (internal only — driven by
 * scripts/import-legacy.ts with a deployment admin key). The transform
 * (mapping/cleaning old JSON into the new model) lives in the script;
 * these mutations only insert validated bulk payloads.
 */

export const uploadUrl = internalMutation({
  args: {},
  returns: v.string(),
  handler: async (ctx) => {
    return await ctx.storage.generateUploadUrl();
  },
});

export const ensureImportUser = internalMutation({
  args: {},
  returns: v.id("users"),
  handler: async (ctx) => {
    const users = await ctx.db.query("users").take(500);
    const existing = users.find((u) => u.name === "Legacy import");
    if (existing) return existing._id;
    return await ctx.db.insert("users", {
      role: "site_admin",
      preferredLocale: "id",
      name: "Legacy import",
    });
  },
});

export const registerMedia = internalMutation({
  args: {
    storageId: v.id("_storage"),
    name: v.string(),
    mimeType: v.string(),
    size: v.number(),
    uploadedBy: v.id("users"),
  },
  returns: v.id("mediaAssets"),
  handler: async (ctx, args) => {
    return await ctx.db.insert("mediaAssets", {
      ...args,
      createdAt: Date.now(),
    });
  },
});

const CONTENT_TABLES = [
  "postTranslations",
  "posts",
  "eventTranslations",
  "eventRsvps",
  "events",
  "organizationTranslations",
  "organizations",
  "programTranslations",
  "programs",
  "members",
  "divisionTranslations",
  "divisions",
  "twibbonTranslations",
  "twibbons",
  "siteSettings",
] as const;

/** Delete all seed/sample content (and its storage files). Explicit confirm required. */
export const purgeSeedContent = internalMutation({
  args: { confirm: v.literal("PURGE_SEED_CONTENT") },
  returns: v.object({ deleted: v.number(), filesDeleted: v.number() }),
  handler: async (ctx) => {
    const storageIds = new Set<string>();
    const collect = (id: string | undefined) => {
      if (id) storageIds.add(id);
    };
    for (const p of await ctx.db.query("posts").take(5000)) collect(p.coverStorageId);
    for (const e of await ctx.db.query("events").take(5000)) collect(e.imageStorageId);
    for (const o of await ctx.db.query("organizations").take(5000)) {
      collect(o.imageStorageId);
      collect(o.logoStorageId);
    }
    for (const d of await ctx.db.query("divisions").take(5000)) {
      collect(d.imageStorageId);
      collect(d.teamPhotoStorageId);
    }
    for (const m of await ctx.db.query("members").take(5000)) collect(m.photoStorageId);
    for (const tw of await ctx.db.query("twibbons").take(5000)) collect(tw.frameStorageId);
    for (const ma of await ctx.db.query("mediaAssets").take(5000)) collect(ma.storageId);

    // Forms + their registrations graph.
    const forms = await ctx.db.query("forms").take(5000);
    for (const form of forms) {
      const pdfId = form.settings.payment?.eventPdfStorageId;
      collect(pdfId);
      const regs = await ctx.db
        .query("registrations")
        .withIndex("by_form_created", (q) => q.eq("formId", form._id))
        .take(5000);
      for (const reg of regs) {
        collect(reg.documentStorageId);
        collect(reg.paymentProofStorageId);
        const values = await ctx.db
          .query("registrationValues")
          .withIndex("by_registration", (q) => q.eq("registrationId", reg._id))
          .collect();
        for (const row of values) await ctx.db.delete(row._id);
        const events = await ctx.db
          .query("registrationEvents")
          .withIndex("by_registration", (q) => q.eq("registrationId", reg._id))
          .collect();
        for (const row of events) await ctx.db.delete(row._id);
        const ais = await ctx.db
          .query("aiVerifications")
          .withIndex("by_registration", (q) => q.eq("registrationId", reg._id))
          .collect();
        for (const row of ais) await ctx.db.delete(row._id);
        const opEvents = await ctx.db
          .query("operatorEvents")
          .withIndex("by_registration", (q) => q.eq("registrationId", reg._id))
          .collect();
        for (const row of opEvents) await ctx.db.delete(row._id);
        await ctx.db.delete(reg._id);
      }
      const staff = await ctx.db
        .query("formStaff")
        .withIndex("by_form_user", (q) => q.eq("formId", form._id))
        .collect();
      for (const s of staff) await ctx.db.delete(s._id);
      const locs = await ctx.db
        .query("formLocations")
        .withIndex("by_form", (q) => q.eq("formId", form._id))
        .collect();
      for (const l of locs) await ctx.db.delete(l._id);
      const broadcasts = await ctx.db
        .query("broadcasts")
        .withIndex("by_form_created", (q) => q.eq("formId", form._id))
        .collect();
      for (const b of broadcasts) await ctx.db.delete(b._id);
      await ctx.db.delete(form._id);
    }
    const tokens = await ctx.db.query("restoreTokens").take(5000);
    for (const tok of tokens) await ctx.db.delete(tok._id);

    let deleted = 0;
    for (const table of CONTENT_TABLES) {
      const rows = await ctx.db.query(table).take(5000);
      for (const row of rows) {
        await ctx.db.delete(row._id);
        deleted += 1;
      }
    }
    const medias = await ctx.db.query("mediaAssets").take(5000);
    for (const m of medias) await ctx.db.delete(m._id);
    const pageViews = await ctx.db.query("pageViews").take(5000);
    for (const pv of pageViews) await ctx.db.delete(pv._id);

    let filesDeleted = 0;
    for (const sid of storageIds) {
      try {
        await ctx.storage.delete(sid as Id<"_storage">);
        filesDeleted += 1;
      } catch {
        // already gone
      }
    }
    return { deleted: deleted + forms.length, filesDeleted };
  },
});

// --- bulk imports ----------------------------------------------------------------

const localeText = v.object({
  locale: localeValidator,
  slug: v.string(),
  title: v.string(),
  description: v.string(),
  contentMarkdown: v.optional(v.string()),
});

export const importSiteSettings = internalMutation({
  args: {
    rows: v.array(
      v.object({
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
  },
  returns: v.number(),
  handler: async (ctx, { rows }) => {
    for (const row of rows) {
      const existing = await ctx.db
        .query("siteSettings")
        .withIndex("by_locale", (q) => q.eq("locale", row.locale))
        .unique();
      if (existing) await ctx.db.patch(existing._id, row);
      else await ctx.db.insert("siteSettings", row);
    }
    return rows.length;
  },
});

export const importPosts = internalMutation({
  args: {
    items: v.array(
      v.object({
        category: v.string(),
        authorName: v.string(),
        coverStorageId: v.optional(v.id("_storage")),
        publishedAt: v.optional(v.number()),
        tags: v.array(v.string()),
        translations: v.array(
          v.object({
            locale: localeValidator,
            slug: v.string(),
            title: v.string(),
            excerpt: v.string(),
            contentMarkdown: v.string(),
          }),
        ),
      }),
    ),
  },
  returns: v.number(),
  handler: async (ctx, { items }) => {
    for (const item of items) {
      const { translations, ...base } = item;
      const postId = await ctx.db.insert("posts", base);
      for (const tr of translations) {
        const slug = await uniqueSlug(
          async (locale, candidate) =>
            await ctx.db
              .query("postTranslations")
              .withIndex("by_locale_slug", (q) =>
                q.eq("locale", locale).eq("slug", candidate),
              )
              .collect(),
          tr.locale,
          tr.slug,
        );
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
    return items.length;
  },
});

export const importEvents = internalMutation({
  args: {
    items: v.array(
      v.object({
        date: v.number(),
        location: v.optional(v.string()),
        imageStorageId: v.optional(v.id("_storage")),
        status: v.union(v.literal("upcoming"), v.literal("done")),
        published: v.boolean(),
        formSlug: v.optional(v.string()),
        rsvpEnabled: v.boolean(),
        translations: v.array(localeText),
      }),
    ),
  },
  returns: v.number(),
  handler: async (ctx, { items }) => {
    for (const item of items) {
      const { translations, ...base } = item;
      const eventId = await ctx.db.insert("events", base);
      for (const tr of translations) {
        const slug = await uniqueSlug(
          async (locale, candidate) =>
            await ctx.db
              .query("eventTranslations")
              .withIndex("by_locale_slug", (q) =>
                q.eq("locale", locale).eq("slug", candidate),
              )
              .collect(),
          tr.locale,
          tr.slug,
        );
        await ctx.db.insert("eventTranslations", {
          eventId,
          locale: tr.locale,
          slug,
          title: tr.title,
          description: tr.description,
          contentMarkdown: tr.contentMarkdown,
        });
      }
    }
    return items.length;
  },
});

export const importOrganizations = internalMutation({
  args: {
    items: v.array(
      v.object({
        kind: v.union(v.literal("club"), v.literal("community")),
        imageStorageId: v.optional(v.id("_storage")),
        logoStorageId: v.optional(v.id("_storage")),
        socials: v.array(socialLinkValidator),
        published: v.boolean(),
        sortOrder: v.number(),
        translations: v.array(
          v.object({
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
  },
  returns: v.number(),
  handler: async (ctx, { items }) => {
    for (const item of items) {
      const { translations, ...base } = item;
      const organizationId = await ctx.db.insert("organizations", base);
      for (const tr of translations) {
        const slug = await uniqueSlug(
          async (locale, candidate) =>
            await ctx.db
              .query("organizationTranslations")
              .withIndex("by_locale_slug", (q) =>
                q.eq("locale", locale).eq("slug", candidate),
              )
              .collect(),
          tr.locale,
          tr.slug,
        );
        await ctx.db.insert("organizationTranslations", {
          organizationId,
          ...tr,
          slug,
        });
      }
    }
    return items.length;
  },
});

export const importDivisions = internalMutation({
  args: {
    items: v.array(
      v.object({
        kind: v.union(v.literal("core"), v.literal("division")),
        number: v.optional(v.number()),
        imageStorageId: v.optional(v.id("_storage")),
        teamPhotoStorageId: v.optional(v.id("_storage")),
        sortOrder: v.number(),
        translations: v.array(
          v.object({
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
            name: v.string(),
            roleKey: v.union(
              v.literal("chair"),
              v.literal("vice_chair"),
              v.literal("secretary"),
              v.literal("treasurer"),
              v.literal("coordinator"),
              v.literal("member"),
            ),
            customRole: v.optional(v.string()),
            photoStorageId: v.optional(v.id("_storage")),
            instagram: v.optional(v.string()),
            sortOrder: v.number(),
          }),
        ),
        programs: v.array(
          v.object({
            sortOrder: v.number(),
            translations: v.array(
              v.object({
                locale: localeValidator,
                title: v.string(),
                description: v.string(),
              }),
            ),
          }),
        ),
      }),
    ),
  },
  returns: v.number(),
  handler: async (ctx, { items }) => {
    for (const item of items) {
      const { translations, members, programs, ...base } = item;
      const divisionId = await ctx.db.insert("divisions", base);
      for (const tr of translations) {
        const slug = await uniqueSlug(
          async (locale, candidate) =>
            await ctx.db
              .query("divisionTranslations")
              .withIndex("by_locale_slug", (q) =>
                q.eq("locale", locale).eq("slug", candidate),
              )
              .collect(),
          tr.locale,
          tr.slug,
        );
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
      for (const m of members) {
        await ctx.db.insert("members", { divisionId, ...m });
      }
      for (const p of programs) {
        const programId = await ctx.db.insert("programs", {
          divisionId,
          sortOrder: p.sortOrder,
        });
        for (const tr of p.translations) {
          await ctx.db.insert("programTranslations", {
            programId,
            locale: tr.locale,
            title: tr.title,
            description: tr.description,
          });
        }
      }
    }
    return items.length;
  },
});

export const importTwibbons = internalMutation({
  args: {
    items: v.array(
      v.object({
        frameStorageId: v.id("_storage"),
        published: v.boolean(),
        sortOrder: v.number(),
        translations: v.array(
          v.object({
            locale: localeValidator,
            slug: v.string(),
            name: v.string(),
            captionTemplate: v.string(),
            fields: v.array(twibbonFieldValidator),
          }),
        ),
      }),
    ),
  },
  returns: v.number(),
  handler: async (ctx, { items }) => {
    for (const item of items) {
      const { translations, ...base } = item;
      const twibbonId = await ctx.db.insert("twibbons", base);
      for (const tr of translations) {
        const slug = await uniqueSlug(
          async (locale, candidate) =>
            await ctx.db
              .query("twibbonTranslations")
              .withIndex("by_locale_slug", (q) =>
                q.eq("locale", locale).eq("slug", candidate),
              )
              .collect(),
          tr.locale,
          tr.slug,
        );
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
    return items.length;
  },
});

export const importForms = internalMutation({
  args: {
    items: v.array(
      v.object({
        slug: v.string(),
        title: localizedStringValidator,
        description: v.optional(localizedStringValidator),
        status: v.union(
          v.literal("active"),
          v.literal("paused"),
          v.literal("archived"),
        ),
        quota: v.number(),
        context: v.optional(
          v.object({
            kind: v.union(
              v.literal("event"),
              v.literal("organization"),
              v.literal("standalone"),
            ),
            refId: v.optional(v.string()),
          }),
        ),
        steps: v.array(stepDefValidator),
        settings: formSettingsValidator,
        locations: v.array(
          v.object({ name: v.string(), sortOrder: v.number() }),
        ),
      }),
    ),
    createdBy: v.id("users"),
  },
  returns: v.number(),
  handler: async (ctx, { items, createdBy }) => {
    const now = Date.now();
    for (const item of items) {
      const { locations, ...form } = item;
      const formId = await ctx.db.insert("forms", {
        ...form,
        createdBy,
        createdAt: now,
        updatedAt: now,
      });
      for (const loc of locations) {
        await ctx.db.insert("formLocations", { formId, ...loc });
      }
    }
    return items.length;
  },
});
