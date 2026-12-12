import { v } from "convex/values";
import { mutation, internalMutation, query } from "./_generated/server";
import { requireSiteAdmin } from "./lib/authz";
import { clientKey, consume } from "./lib/rateLimits";

function jakartaDay(ts: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ts));
}

/**
 * Record one pageview. Public mutation called directly from the browser
 * (PageViewTracker over the app websocket): no shared secret and no proxy
 * hop, because the Convex deployment URL is public anyway, so a secret
 * forwarded through a Next.js route never authenticated anything. Abuse
 * control is the per-IP rate limit (real client IP from request metadata)
 * plus strict validators and server-side sanitization below. Only
 * privacy-light fields are stored: cleaned path, referrer host, UTM tags.
 */
export const recordPageView = mutation({
  args: {
    path: v.string(),
    referrer: v.optional(v.string()),
    utm: v.optional(
      v.object({
        source: v.optional(v.string()),
        medium: v.optional(v.string()),
        campaign: v.optional(v.string()),
      }),
    ),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const cleanPath = args.path.split("?")[0]?.slice(0, 300) ?? "/";
    const excluded = ["/dashboard", "/en/dashboard", "/login", "/en/login", "/auth", "/api"].some(
      (prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`),
    );
    if (excluded) {
      return null;
    }
    let referrerHost: string | undefined;
    if (args.referrer) {
      try {
        referrerHost = new URL(args.referrer).host.slice(0, 120);
      } catch {
        referrerHost = undefined;
      }
    }
    const utmField = (v: string | undefined) => v?.slice(0, 80);
    await consume(ctx as never, "pageView", await clientKey(ctx as never));
    await ctx.db.insert("pageViews", {
      path: cleanPath,
      referrerHost,
      utm: {
        source: utmField(args.utm?.source),
        medium: utmField(args.utm?.medium),
        campaign: utmField(args.utm?.campaign),
      },
      day: jakartaDay(Date.now()),
    });
    return null;
  },
});

export const getDashboardStats = query({
  args: { rangeDays: v.optional(v.number()) },
  returns: v.object({
    viewsToday: v.number(),
    series: v.array(v.object({ day: v.string(), count: v.number() })),
    topPaths: v.array(v.object({ path: v.string(), count: v.number() })),
    registrationsToday: v.number(),
    pendingVerification: v.number(),
    upcomingEvents: v.number(),
    totalForms: v.number(),
  }),
  handler: async (ctx, { rangeDays }) => {
    await requireSiteAdmin(ctx);
    const now = Date.now();
    const days = Math.min(365, Math.max(1, Math.floor(rangeDays ?? 7) || 7));
    const today = jakartaDay(now);
    const rangeDaysList: string[] = [];
    for (let i = days - 1; i >= 0; i--) rangeDaysList.push(jakartaDay(now - i * 86400000));

    const dayCounts = new Map<string, number>();
    const pathCounts = new Map<string, number>();
    const bucket = (day: string, path: string) => {
      dayCounts.set(day, (dayCounts.get(day) ?? 0) + 1);
      pathCounts.set(path, (pathCounts.get(path) ?? 0) + 1);
    };
    if (days <= 31) {
      for (const day of rangeDaysList) {
        const rows = await ctx.db
          .query("pageViews")
          .withIndex("by_day", (q) => q.eq("day", day))
          .take(5000);
        for (const r of rows) bucket(day, r.path);
      }
    } else {
      const startDay = rangeDaysList[0] as string;
      const rows = await ctx.db
        .query("pageViews")
        .withIndex("by_day", (q) => q.gte("day", startDay).lt("day", jakartaDay(now + 86400000)))
        .take(20000);
      for (const r of rows) bucket(r.day, r.path);
    }

    const series =
      days <= 31
        ? rangeDaysList.map((day) => ({ day, count: dayCounts.get(day) ?? 0 }))
        : (() => {
            const weeks: Array<{ day: string; count: number }> = [];
            for (let i = 0; i < rangeDaysList.length; i += 7) {
              const slice = rangeDaysList.slice(i, i + 7);
              weeks.push({
                day: slice[0] as string,
                count: slice.reduce((sum, d) => sum + (dayCounts.get(d) ?? 0), 0),
              });
            }
            return weeks;
          })();

    const dayStart = Date.parse(`${today}T00:00:00+07:00`);
    const recentRegs = await ctx.db
      .query("registrations")
      .order("desc")
      .take(5000);
    const registrationsToday = recentRegs.filter(
      (r) => r.createdAt >= dayStart,
    ).length;

    let pendingVerification = 0;
    for (const s of [
      "awaiting_document",
      "awaiting_payment_online",
      "awaiting_payment_offline",
      "pending_review",
    ] as const) {
      const rows = await ctx.db
        .query("registrations")
        .withIndex("by_status_created", (q) => q.eq("status", s))
        .take(5000);
      pendingVerification += rows.length;
    }

    const upcoming = await ctx.db
      .query("events")
      .withIndex("by_published_date", (q) => q.eq("published", true))
      .take(1000);
    const upcomingEvents = upcoming.filter((e) => e.status === "upcoming").length;
    const forms = await ctx.db.query("forms").take(500);

    const topPaths = [...pathCounts.entries()]
      .map(([path, count]) => ({ path, count }))
      .sort((a, b) => b.count - a.count || a.path.localeCompare(b.path))
      .slice(0, 10);

    return {
      viewsToday: dayCounts.get(today) ?? 0,
      series,
      topPaths,
      registrationsToday,
      pendingVerification,
      upcomingEvents,
      totalForms: forms.length,
    };
  },
});

/** Admin clear: wipe all retained page views (batched). */
export const clearPageViews = mutation({
  args: {},
  returns: v.object({ deleted: v.number() }),
  handler: async (ctx) => {
    await requireSiteAdmin(ctx);
    let deleted = 0;
    for (let batch = 0; batch < 40; batch++) {
      const rows = await ctx.db.query("pageViews").take(500);
      if (rows.length === 0) break;
      for (const r of rows) await ctx.db.delete(r._id);
      deleted += rows.length;
      if (rows.length < 500) break;
    }
    return { deleted };
  },
});

/** Daily cron: prune pageviews older than 180 days (bounded batches). */
export const prunePageViews = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    const cutoff = jakartaDay(Date.now() - 180 * 86400000);
    let deleted = 0;
    for (let batch = 0; batch < 10; batch++) {
      const rows = await ctx.db
        .query("pageViews")
        .withIndex("by_day", (q) => q.lt("day", cutoff))
        .take(500);
      if (rows.length === 0) break;
      for (const r of rows) await ctx.db.delete(r._id);
      deleted += rows.length;
      if (rows.length < 500) break;
    }
    return deleted;
  },
});

/**
 * Daily cron (plan F2): anonymize terminal registrations older than 90
 * days by deleting stored files and field values, keeping an anonymized
 * skeleton row.
 */
export const purgeTerminalRegistrations = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    const cutoff = Date.now() - 90 * 86400000;
    let purged = 0;
    for (const status of ["rejected", "expired", "failed"] as const) {
      const rows = await ctx.db
        .query("registrations")
        .withIndex("by_status_created", (q) => q.eq("status", status))
        .take(1000);
      for (const reg of rows) {
        if (reg.completedAt === undefined || reg.completedAt > cutoff) continue;
        const form = await ctx.db.get("forms", reg.formId);
        if (reg.documentStorageId) await ctx.storage.delete(reg.documentStorageId);
        if (reg.paymentProofStorageId) await ctx.storage.delete(reg.paymentProofStorageId);
        if (form) {
          for (const field of form.steps.flatMap((s) => s.fields)) {
            if (field.type !== "file") continue;
            const v = reg.data[field.key];
            if (typeof v === "string") {
              await ctx.storage.delete(v as never).catch((e) => console.error("Failed to delete purged registration file", e));
            }
          }
        }
        const values = await ctx.db
          .query("registrationValues")
          .withIndex("by_registration", (q) => q.eq("registrationId", reg._id))
          .collect();
        for (const r of values) await ctx.db.delete(r._id);
        const aiRows = await ctx.db
          .query("aiVerifications")
          .withIndex("by_registration", (q) => q.eq("registrationId", reg._id))
          .collect();
        for (const r of aiRows) await ctx.db.delete(r._id);
        const tokens = await ctx.db
          .query("restoreTokens")
          .withIndex("by_registration", (q) => q.eq("registrationId", reg._id))
          .collect();
        for (const r of tokens) await ctx.db.delete(r._id);
        await ctx.db.patch(reg._id, {
          data: {},
          identity: { name: "Deleted" },
          documentStorageId: undefined,
          paymentProofStorageId: undefined,
          reviewerNote: undefined,
          claimTokenHash: "",
        });
        purged += 1;
      }
    }
    return purged;
  },
});
