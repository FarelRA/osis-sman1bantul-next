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

function jakartaHour(ts: number): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    hour12: false,
  }).format(new Date(ts));
  return parts.padStart(2, "0");
}

async function hashIp(ip: string): Promise<string> {
  const data = new TextEncoder().encode(`pageview:${ip}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function requestMeta(ctx: unknown): {
  getRequestMetadata: () => Promise<{
    ip: string | null;
    userAgent: string | null;
  }>;
} {
  return (
    ctx as {
      meta?: {
        getRequestMetadata: () => Promise<{
          ip: string | null;
          userAgent: string | null;
        }>;
      };
    }
  ).meta as never;
}

/**
 * Record one pageview. Public mutation called directly from the browser
 * (PageViewTracker over the app websocket): no shared secret and no proxy
 * hop, because the Convex deployment URL is public anyway, so a secret
 * forwarded through a Next.js route never authenticated anything. Abuse
 * control is the per-IP rate limit (real client IP from request metadata)
 * plus strict validators and server-side sanitization below. IP and
 * user-agent analytics were restored by owner decision (2026-12-15):
 * the raw IP (admin log), its SHA-256 hash (unique-visitor counts),
 * and the user agent are stored with a 180-day prune.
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
    const now = Date.now();
    let ip: string | undefined;
    let userAgent: string | undefined;
    try {
      const meta = requestMeta(ctx);
      const got = await meta.getRequestMetadata();
      ip = got.ip ?? undefined;
      userAgent = got.userAgent?.slice(0, 300) ?? undefined;
    } catch {
      // Internal/test contexts without request metadata store no IP.
    }
    await ctx.db.insert("pageViews", {
      path: cleanPath,
      referrerHost,
      utm: {
        source: utmField(args.utm?.source),
        medium: utmField(args.utm?.medium),
        campaign: utmField(args.utm?.campaign),
      },
      day: jakartaDay(now),
      hour: jakartaHour(now),
      ip,
      ipHash: ip ? await hashIp(ip) : undefined,
      userAgent,
    });
    return null;
  },
});

export const getDashboardStats = query({
  args: { rangeHours: v.optional(v.number()), rangeDays: v.optional(v.number()) },
  returns: v.object({
    viewsToday: v.number(),
    uniqueVisitors: v.number(),
    truncated: v.boolean(),
    series: v.array(v.object({ day: v.string(), count: v.number() })),
    topPaths: v.array(v.object({ path: v.string(), count: v.number() })),
    registrationsToday: v.number(),
    pendingVerification: v.number(),
    upcomingEvents: v.number(),
    totalForms: v.number(),
  }),
  handler: async (ctx, { rangeDays, rangeHours }) => {
    await requireSiteAdmin(ctx);
    const now = Date.now();
    const hours =
      rangeHours !== undefined
        ? Math.min(48, Math.max(1, Math.floor(rangeHours) || 1))
        : null;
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
    const ipHashes = new Set<string>();
    let viewsTruncated = false;
    if (hours !== null) {
      // Sub-day ranges (12h/24h): hourly buckets over today/yesterday.
      const hourCounts = new Map<string, number>();
      const wanted = new Set<string>();
      for (let i = hours - 1; i >= 0; i -= 1) {
        const ts = now - i * 3600000;
        wanted.add(`${jakartaDay(ts)}T${jakartaHour(ts)}`);
      }
      const dayList = [...new Set([...wanted].map((k) => k.split("T")[0] as string))];
      for (const day of dayList) {
        const rows = await ctx.db
          .query("pageViews")
          .withIndex("by_day", (q) => q.eq("day", day))
          .take(5000);
        if (rows.length >= 5000) viewsTruncated = true;
        for (const r of rows) {
          const key = `${r.day}T${r.hour ?? "00"}`;
          if (!wanted.has(key)) continue;
          hourCounts.set(key, (hourCounts.get(key) ?? 0) + 1);
          pathCounts.set(r.path, (pathCounts.get(r.path) ?? 0) + 1);
          if (r.ipHash) ipHashes.add(r.ipHash);
        }
      }
      const series = [...wanted]
        .sort()
        .map((day) => ({ day, count: hourCounts.get(day) ?? 0 }));
      const dayStart = Date.parse(`${today}T00:00:00+07:00`);
      const recentRegs = await ctx.db
        .query("registrations")
        .order("desc")
        .take(5000);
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
      const forms = await ctx.db.query("forms").take(500);
      const topPaths = [...pathCounts.entries()]
        .map(([path, count]) => ({ path, count }))
        .sort((a, b) => b.count - a.count || a.path.localeCompare(b.path))
        .slice(0, 10);
      return {
        viewsToday: [...hourCounts.entries()]
          .filter(([k]) => k.startsWith(`${today}T`))
          .reduce((sum, [, c]) => sum + c, 0),
        uniqueVisitors: ipHashes.size,
        truncated: viewsTruncated,
        series,
        topPaths,
        registrationsToday: recentRegs.filter((r) => r.createdAt >= dayStart).length,
        pendingVerification,
        upcomingEvents: upcoming.filter((e) => e.status === "upcoming").length,
        totalForms: forms.length,
      };
    }
    if (days <= 31) {
      for (const day of rangeDaysList) {
        const rows = await ctx.db
          .query("pageViews")
          .withIndex("by_day", (q) => q.eq("day", day))
          .take(5000);
        if (rows.length >= 5000) viewsTruncated = true;
        for (const r of rows) {
          bucket(day, r.path);
          if (r.ipHash) ipHashes.add(r.ipHash);
        }
      }
    } else {
      const startDay = rangeDaysList[0] as string;
      const rows = await ctx.db
        .query("pageViews")
        .withIndex("by_day", (q) => q.gte("day", startDay).lt("day", jakartaDay(now + 86400000)))
        .take(20000);
      if (rows.length >= 20000) viewsTruncated = true;
      for (const r of rows) {
        bucket(r.day, r.path);
        if (r.ipHash) ipHashes.add(r.ipHash);
      }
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
      uniqueVisitors: ipHashes.size,
      truncated: viewsTruncated,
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
      // Cursor-paginate so anonymized skeletons (status unchanged)
      // cannot pin the first-1000 window forever (round-4 M8).
      let cursor: string | null = null;
      for (let page = 0; page < 10; page += 1) {
        const result = await ctx.db
          .query("registrations")
          .withIndex("by_status_created", (q) => q.eq("status", status))
          .order("asc")
          .paginate({ numItems: 200, cursor });
        const rows = result.page;
        if (rows.length === 0) break;
        cursor = result.continueCursor;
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
        if (result.isDone) break;
      }
    }
    return purged;
  },
});

const recentVisitValidator = v.object({
  path: v.string(),
  referrerHost: v.union(v.string(), v.null()),
  ip: v.union(v.string(), v.null()),
  userAgent: v.union(v.string(), v.null()),
  day: v.string(),
  hour: v.union(v.string(), v.null()),
});

/** Recent visits log for the admin analytics page (newest first). */
export const listRecentVisits = query({
  args: { limit: v.optional(v.number()) },
  returns: v.array(recentVisitValidator),
  handler: async (ctx, { limit }) => {
    await requireSiteAdmin(ctx);
    const take = Math.min(200, Math.max(1, Math.floor(limit ?? 50) || 50));
    const rows = await ctx.db.query("pageViews").order("desc").take(take);
    return rows.map((r) => ({
      path: r.path,
      referrerHost: r.referrerHost ?? null,
      ip: r.ip ?? null,
      userAgent: r.userAgent ?? null,
      day: r.day,
      hour: r.hour ?? null,
    }));
  },
});
