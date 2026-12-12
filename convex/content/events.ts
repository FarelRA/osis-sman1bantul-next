import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { requireSiteAdmin } from "../lib/authz";
import { clientKey, consume } from "../lib/rateLimits";
import { resolveLocalized, slugify, storageUrl, uniqueSlug, type Ctx } from "../lib/content";
import { localeValidator, type Locale } from "../lib/validators";

const translationInput = v.object({
  locale: localeValidator,
  slug: v.optional(v.string()),
  title: v.string(),
  description: v.string(),
  contentMarkdown: v.optional(v.string()),
});

export const publicEvent = v.object({
  id: v.id("events"),
  slug: v.string(),
  title: v.string(),
  description: v.string(),
  date: v.number(),
  location: v.union(v.string(), v.null()),
  status: v.union(v.literal("upcoming"), v.literal("done")),
  imageUrl: v.union(v.string(), v.null()),
  formSlug: v.union(v.string(), v.null()),
  rsvpEnabled: v.boolean(),
  resolvedLocale: localeValidator,
  availableLocales: v.array(localeValidator),
});

async function translationsFor(ctx: Ctx, eventId: Id<"events">) {
  return await ctx.db
    .query("eventTranslations")
    .withIndex("by_entity_locale", (q) => q.eq("eventId", eventId))
    .collect();
}

async function toPublic(ctx: Ctx, event: Doc<"events">, locale: Locale) {
  const rows = await translationsFor(ctx, event._id);
  const resolved = resolveLocalized(rows, locale);
  if (!resolved) return null;
  return {
    id: event._id,
    slug: resolved.row.slug,
    title: resolved.row.title,
    description: resolved.row.description,
    date: event.date,
    location: event.location ?? null,
    status: event.status,
    imageUrl: await storageUrl(ctx, event.imageStorageId),
    formSlug: event.formSlug ?? null,
    rsvpEnabled: event.rsvpEnabled,
    resolvedLocale: resolved.resolvedLocale,
    availableLocales: rows.map((r) => r.locale),
  };
}

export const listPublic = query({
  args: { locale: localeValidator, upcomingOnly: v.optional(v.boolean()) },
  returns: v.array(publicEvent),
  handler: async (ctx, { locale, upcomingOnly }) => {
    const events = await ctx.db
      .query("events")
      .withIndex("by_published_date", (q) => q.eq("published", true))
      .order("desc")
      .take(200);
    const out = [];
    for (const e of events) {
      if (upcomingOnly && e.status !== "upcoming") continue;
      const pub = await toPublic(ctx, e, locale);
      if (pub) out.push(pub);
    }
    // Upcoming first by date asc, then past by date desc (stable two-group sort).
    const upcoming = out.filter((e) => e.status === "upcoming").sort((a, b) => a.date - b.date);
    const past = out.filter((e) => e.status !== "upcoming").sort((a, b) => b.date - a.date);
    return [...upcoming, ...past];
  },
});

export const getPublic = query({
  args: { locale: localeValidator, slug: v.string() },
  returns:
    v.union(
      v.object({
        event: publicEvent,
        contentMarkdown: v.union(v.string(), v.null()),
        translations: v.array(
          v.object({ locale: localeValidator, slug: v.string() }),
        ),
      }),
      v.null(),
    ),
  handler: async (ctx, { locale, slug }) => {
    let row = await ctx.db
      .query("eventTranslations")
      .withIndex("by_locale_slug", (q) => q.eq("locale", locale).eq("slug", slug))
      .unique();
    if (row === null) {
      const other: Locale = locale === "id" ? "en" : "id";
      row = await ctx.db
        .query("eventTranslations")
        .withIndex("by_locale_slug", (q) => q.eq("locale", other).eq("slug", slug))
        .unique();
    }
    if (row === null) return null;
    const event = await ctx.db.get("events", row.eventId);
    if (!event || !event.published) return null;
    const pub = await toPublic(ctx, event, row.locale);
    if (!pub) return null;
    const all = await translationsFor(ctx, event._id);
    return {
      event: pub,
      contentMarkdown: row.contentMarkdown ?? null,
      translations: all.map((r) => ({ locale: r.locale, slug: r.slug })),
    };
  },
});

const adminEvent = v.object({
  _id: v.id("events"),
  _creationTime: v.number(),
  date: v.number(),
  location: v.optional(v.string()),
  imageStorageId: v.optional(v.id("_storage")),
  status: v.union(v.literal("upcoming"), v.literal("done")),
  published: v.boolean(),
  formSlug: v.optional(v.string()),
  rsvpEnabled: v.boolean(),
  translations: v.array(
    v.object({
      _id: v.id("eventTranslations"),
      _creationTime: v.number(),
      eventId: v.id("events"),
      locale: localeValidator,
      slug: v.string(),
      title: v.string(),
      description: v.string(),
      contentMarkdown: v.optional(v.string()),
    }),
  ),
});

export const listAdmin = query({
  args: {},
  returns: v.array(adminEvent),
  handler: async (ctx) => {
    await requireSiteAdmin(ctx);
    const events = await ctx.db.query("events").order("desc").take(200);
    const out = [];
    for (const e of events) {
      out.push({ ...e, translations: await translationsFor(ctx, e._id) });
    }
    return out;
  },
});

export const upsert = mutation({
  args: {
    id: v.optional(v.id("events")),
    base: v.object({
      date: v.number(),
      location: v.optional(v.string()),
      imageStorageId: v.optional(v.id("_storage")),
      status: v.union(v.literal("upcoming"), v.literal("done")),
      published: v.boolean(),
      formSlug: v.optional(v.string()),
      rsvpEnabled: v.boolean(),
    }),
    translations: v.array(translationInput),
  },
  returns: v.id("events"),
  handler: async (ctx, { id, base, translations }) => {
    await requireSiteAdmin(ctx);
    const eventId = id ?? (await ctx.db.insert("events", base));
    if (id) await ctx.db.patch(id, base);
    const existing = await translationsFor(ctx, eventId);
    const seen = new Set<string>();
    for (const tr of translations) {
      if (seen.has(tr.locale)) throw new Error("duplicate locale");
      seen.add(tr.locale);
      const current = existing.find((r) => r.locale === tr.locale);
      const slug = await uniqueSlug(
        async (locale, candidate) =>
          await ctx.db
            .query("eventTranslations")
            .withIndex("by_locale_slug", (q) =>
              q.eq("locale", locale).eq("slug", candidate),
            )
            .collect(),
        tr.locale,
        tr.slug ?? slugify(tr.title),
        current?._id,
      );
      if (current) {
        await ctx.db.patch(current._id, {
          slug,
          title: tr.title,
          description: tr.description,
          contentMarkdown: tr.contentMarkdown,
        });
      } else {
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
    for (const row of existing) {
      if (!seen.has(row.locale)) {
        if (row.locale === "id" && base.published) continue;
        await ctx.db.delete(row._id);
      }
    }
    return eventId;
  },
});

export const remove = mutation({
  args: { id: v.id("events") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    await requireSiteAdmin(ctx);
    const rows = await translationsFor(ctx, id);
    for (const r of rows) await ctx.db.delete(r._id);
    const rsvps = await ctx.db
      .query("eventRsvps")
      .withIndex("by_event", (q) => q.eq("eventId", id))
      .collect();
    for (const r of rsvps) await ctx.db.delete(r._id);
    await ctx.db.delete(id);
    return null;
  },
});

// --- RSVP (generalised bns4) ---------------------------------------------------

export const submitRsvp = mutation({
  args: {
    eventId: v.id("events"),
    name: v.string(),
    attendance: v.union(v.literal("yes"), v.literal("maybe"), v.literal("no")),
    guests: v.number(),
    phone: v.optional(v.string()),
    message: v.optional(v.string()),
    generation: v.optional(v.string()),
  },
  returns: v.id("eventRsvps"),
  handler: async (ctx, args) => {
    const event = await ctx.db.get("events", args.eventId);
    if (!event || !event.published || !event.rsvpEnabled) {
      throw new Error("RSVP is not open for this event");
    }
    if (args.name.trim().length < 2) throw new Error("Name is required");
    if (args.attendance !== "no" && !args.phone?.trim()) {
      throw new Error("Phone is required for attendees");
    }
    await consume(ctx, "rsvpSubmit", await clientKey(ctx));
    const guests = Math.min(10, Math.max(1, Math.floor(args.guests) || 1));
    return await ctx.db.insert("eventRsvps", {
      eventId: args.eventId,
      name: args.name.trim().slice(0, 100),
      attendance: args.attendance,
      guests,
      phone: args.phone?.trim().slice(0, 30) || undefined,
      message: args.message?.trim().slice(0, 500) || undefined,
      generation: args.generation?.trim().slice(0, 20) || undefined,
      createdAt: Date.now(),
    });
  },
});

/** Admin RSVP inbox for one event (site admins only), newest first. */
export const listRsvpsAdmin = query({
  args: { eventId: v.id("events"), search: v.optional(v.string()) },
  returns: v.array(
    v.object({
      _id: v.id("eventRsvps"),
      _creationTime: v.number(),
      eventId: v.id("events"),
      name: v.string(),
      attendance: v.union(v.literal("yes"), v.literal("maybe"), v.literal("no")),
      guests: v.number(),
      phone: v.optional(v.string()),
      message: v.optional(v.string()),
      generation: v.optional(v.string()),
      checkedInAt: v.optional(v.number()),
      checkedOutAt: v.optional(v.number()),
      createdAt: v.number(),
    }),
  ),
  handler: async (ctx, { eventId, search }) => {
    await requireSiteAdmin(ctx);
    const rows = await ctx.db
      .query("eventRsvps")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .order("desc")
      .take(2000);
    const needle = (search ?? "").trim().toLowerCase();
    if (!needle) return rows.slice(0, 500);
    return rows
      .filter((r) =>
        `${r.name} ${r.phone ?? ""} ${r.generation ?? ""} ${r._id}`
          .toLowerCase()
          .includes(needle),
      )
      .slice(0, 500);
  },
});


const rsvpFields = {
  name: v.optional(v.string()),
  attendance: v.optional(
    v.union(v.literal("yes"), v.literal("maybe"), v.literal("no")),
  ),
  guests: v.optional(v.number()),
  phone: v.optional(v.string()),
  message: v.optional(v.string()),
  generation: v.optional(v.string()),
};

/** Admin walk-in RSVP (site admins only). */
export const createRsvpAdmin = mutation({
  args: {
    eventId: v.id("events"),
    name: v.string(),
    attendance: v.union(v.literal("yes"), v.literal("maybe"), v.literal("no")),
    guests: v.number(),
    phone: v.optional(v.string()),
    message: v.optional(v.string()),
    generation: v.optional(v.string()),
  },
  returns: v.id("eventRsvps"),
  handler: async (ctx, args) => {
    await requireSiteAdmin(ctx);
    const event = await ctx.db.get("events", args.eventId);
    if (!event) throw new Error("Event not found");
    if (args.name.trim().length < 2) throw new Error("Name is required");
    const guests = Math.min(10, Math.max(1, Math.floor(args.guests) || 1));
    return await ctx.db.insert("eventRsvps", {
      eventId: args.eventId,
      name: args.name.trim(),
      attendance: args.attendance,
      guests,
      phone: args.phone?.trim() || undefined,
      message: args.message?.trim() || undefined,
      generation: args.generation?.trim() || undefined,
      createdAt: Date.now(),
    });
  },
});

/** Admin edit of any RSVP field, including attendance stamps. */
export const updateRsvpAdmin = mutation({
  args: {
    id: v.id("eventRsvps"),
    ...rsvpFields,
    checkedInAt: v.optional(v.union(v.number(), v.null())),
    checkedOutAt: v.optional(v.union(v.number(), v.null())),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSiteAdmin(ctx);
    const row = await ctx.db.get("eventRsvps", args.id);
    if (!row) throw new Error("RSVP not found");
    const patch: Record<string, unknown> = {};
    if (args.name !== undefined) {
      if (args.name.trim().length < 2) throw new Error("Name is required");
      patch.name = args.name.trim();
    }
    if (args.attendance !== undefined) patch.attendance = args.attendance;
    if (args.guests !== undefined) {
      patch.guests = Math.min(10, Math.max(1, Math.floor(args.guests) || 1));
    }
    if (args.phone !== undefined) patch.phone = args.phone.trim() || undefined;
    if (args.message !== undefined) patch.message = args.message.trim() || undefined;
    if (args.generation !== undefined) {
      patch.generation = args.generation.trim() || undefined;
    }
    // Stamps patch only when explicitly sent: an edit form snapshot
    // must never revert a door check-in made while it was open.
    if (args.checkedInAt !== undefined) patch.checkedInAt = args.checkedInAt ?? undefined;
    if (args.checkedOutAt !== undefined) patch.checkedOutAt = args.checkedOutAt ?? undefined;
    await ctx.db.patch(args.id, patch);
    return null;
  },
});

/** Delete an RSVP (spam cleanup, site admins only). */
export const deleteRsvpAdmin = mutation({
  args: { id: v.id("eventRsvps") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    await requireSiteAdmin(ctx);
    await ctx.db.delete(id);
    return null;
  },
});

/** Door check-in/out toggle for an RSVP. */
export const setRsvpAttendance = mutation({
  args: {
    id: v.id("eventRsvps"),
    checkedIn: v.optional(v.boolean()),
    checkedOut: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (ctx, { id, checkedIn, checkedOut }) => {
    await requireSiteAdmin(ctx);
    const row = await ctx.db.get("eventRsvps", id);
    if (!row) throw new Error("RSVP not found");
    const patch: { checkedInAt?: number; checkedOutAt?: number } = {};
    if (checkedIn !== undefined) {
      patch.checkedInAt = checkedIn ? Date.now() : undefined;
      if (!checkedIn) patch.checkedOutAt = undefined;
    }
    if (checkedOut !== undefined) {
      patch.checkedOutAt = checkedOut ? Date.now() : undefined;
    }
    await ctx.db.patch(id, patch);
    return null;
  },
});

/** Public arrival counters for the RSVP form (counts only, no PII). */
export const getRsvpCounts = query({
  args: { eventId: v.id("events") },
  returns: v.object({ total: v.number(), attendingGuests: v.number() }),
  handler: async (ctx, { eventId }) => {
    const rows = await ctx.db
      .query("eventRsvps")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(2000);
    return {
      total: rows.length,
      attendingGuests: rows
        .filter((r) => r.attendance !== "no")
        .reduce((sum, r) => sum + r.guests, 0),
    };
  },
});

/** Door lookup for a scanned RSVP ticket (site admins only). */
export const getRsvpByTicket = query({
  args: { ticketId: v.string() },
  returns: v.union(
    v.object({
      _id: v.id("eventRsvps"),
      eventId: v.id("events"),
      name: v.string(),
      attendance: v.union(v.literal("yes"), v.literal("maybe"), v.literal("no")),
      guests: v.number(),
      phone: v.optional(v.string()),
      generation: v.optional(v.string()),
      checkedInAt: v.optional(v.number()),
      checkedOutAt: v.optional(v.number()),
    }),
    v.null(),
  ),
  handler: async (ctx, { ticketId }) => {
    await requireSiteAdmin(ctx);
    const trimmed = ticketId.trim();
    if (!/^[a-z0-9]{20,}$/i.test(trimmed)) return null;
    const row = await ctx.db.get("eventRsvps", trimmed as Id<"eventRsvps">).catch(() => null);
    if (!row) return null;
    return {
      _id: row._id,
      eventId: row.eventId,
      name: row.name,
      attendance: row.attendance,
      guests: row.guests,
      phone: row.phone,
      generation: row.generation,
      checkedInAt: row.checkedInAt,
      checkedOutAt: row.checkedOutAt,
    };
  },
});
