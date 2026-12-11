import { v } from "convex/values";
import { action, internalMutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import { env } from "./_generated/server";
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

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Ingest one pageview. Called only from the Next.js /api/track route with the shared secret. */
export const ingestPageView = action({
  args: {
    secret: v.string(),
    path: v.string(),
    referrerHost: v.optional(v.string()),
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
    const expected = env.TRACKING_SECRET;
    if (!expected || !constantTimeEqual(args.secret, expected)) {
      throw new Error("Unauthorized");
    }
    const cleanPath = args.path.split("?")[0]?.slice(0, 300) ?? "/";
    if (
      cleanPath.startsWith("/dashboard") ||
      cleanPath.startsWith("/en/dashboard") ||
      cleanPath.startsWith("/operator") ||
      cleanPath.startsWith("/en/operator") ||
      cleanPath.startsWith("/login") ||
      cleanPath.startsWith("/en/login") ||
      cleanPath.startsWith("/auth") ||
      cleanPath.startsWith("/api")
    ) {
      return null;
    }
    await consume(ctx as never, "pageView", await clientKey(ctx as never));
    await ctx.runMutation(internal.analytics.insertPageView, {
      path: cleanPath,
      referrerHost: args.referrerHost?.slice(0, 120),
      utm: args.utm,
    });
    return null;
  },
});

export const insertPageView = internalMutation({
  args: {
    path: v.string(),
    referrerHost: v.optional(v.string()),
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
    await ctx.db.insert("pageViews", {
      path: args.path,
      referrerHost: args.referrerHost,
      utm: args.utm,
      day: jakartaDay(Date.now()),
    });
    return null;
  },
});

export const getDashboardStats = query({
  args: {},
  returns: v.object({
    viewsToday: v.number(),
    last7Days: v.array(v.object({ day: v.string(), count: v.number() })),
    topPaths: v.array(v.object({ path: v.string(), count: v.number() })),
    registrationsToday: v.number(),
    pendingVerification: v.number(),
    upcomingEvents: v.number(),
    totalForms: v.number(),
  }),
  handler: async (ctx) => {
    await requireSiteAdmin(ctx);
    const now = Date.now();
    const today = jakartaDay(now);
    const last7: string[] = [];
    for (let i = 6; i >= 0; i--) last7.push(jakartaDay(now - i * 86400000));

    const last7Counts = new Map<string, number>();
    const pathCounts = new Map<string, number>();
    for (const day of last7) {
      const rows = await ctx.db
        .query("pageViews")
        .withIndex("by_day", (q) => q.eq("day", day))
        .take(5000);
      last7Counts.set(day, rows.length);
      for (const r of rows) {
        pathCounts.set(r.path, (pathCounts.get(r.path) ?? 0) + 1);
      }
    }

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
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    return {
      viewsToday: last7Counts.get(today) ?? 0,
      last7Days: last7.map((day) => ({ day, count: last7Counts.get(day) ?? 0 })),
      topPaths,
      registrationsToday,
      pendingVerification,
      upcomingEvents,
      totalForms: forms.length,
    };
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
        await ctx.db.patch(reg._id, {
          data: {},
          identity: { name: "Deleted" },
          documentStorageId: undefined,
          paymentProofStorageId: undefined,
          reviewerNote: undefined,
        });
        purged += 1;
      }
    }
    return purged;
  },
});
