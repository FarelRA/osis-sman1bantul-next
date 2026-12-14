import { convexTest } from "convex-test";
import { register } from "@convex-dev/rate-limiter/test";
import { describe, expect, it } from "vitest";
import schema from "./schema";
import { api, internal } from "./_generated/api";
import { setupAuthTest, signInAsRole, TEST_ADMIN_EMAIL } from "@/test/convexAuthHarness";

const modules = import.meta.glob("./**/*.ts");

function setup() {
  const t = setupAuthTest();
  register(t);
  return t;
}

function jakartaDay(ts: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ts));
}

async function pageViewRows(t: ReturnType<typeof setup>) {
  return await t.run(async (ctx) => ctx.db.query("pageViews").take(100));
}

describe("recordPageView", () => {
  it("stores sanitized path, referrer host, and sliced UTM fields", async () => {
    const t = setup();
    await t.mutation(api.analytics.recordPageView, {
      path: "/acara/puncak?utm_source=abc",
      referrer: "https://www.google.com/search?q=osis",
      utm: { source: "s".repeat(120), medium: "cpc", campaign: "launch" },
    });
    const rows = await pageViewRows(t);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.path).toBe("/acara/puncak");
    expect(rows[0]?.referrerHost).toBe("www.google.com");
    expect(rows[0]?.utm?.source).toHaveLength(80);
    expect(rows[0]?.utm?.medium).toBe("cpc");
    expect(rows[0]?.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("drops unparseable referrers and handles missing referrer/utm", async () => {
    const t = setup();
    await t.mutation(api.analytics.recordPageView, { path: "/blog", referrer: "bukan url" });
    const rows = await pageViewRows(t);
    expect(rows[0]?.referrerHost).toBeUndefined();
    expect(rows[0]?.utm?.source).toBeUndefined();
  });

  it("excludes dashboard, login, auth, and api prefixes including en variants", async () => {
    const t = setup();
    for (const path of [
      "/dashboard",
      "/dashboard/forms",
      "/en/dashboard",
      "/login",
      "/en/login",
      "/auth/signin",
      "/api/track",
    ]) {
      await t.mutation(api.analytics.recordPageView, { path });
    }
    expect(await pageViewRows(t)).toEqual([]);
  });

  it("does not exclude lookalike paths that merely share a prefix", async () => {
    const t = setup();
    await t.mutation(api.analytics.recordPageView, { path: "/loginnn" });
    await t.mutation(api.analytics.recordPageView, { path: "/dashboardx" });
    await t.mutation(api.analytics.recordPageView, { path: "/authentic" });
    const rows = await pageViewRows(t);
    expect(rows.map((r) => r.path).sort()).toEqual(["/authentic", "/dashboardx", "/loginnn"]);
  });

  it("slices paths to 300 chars", async () => {
    const t = setup();
    await t.mutation(api.analytics.recordPageView, { path: `/${"a".repeat(400)}` });
    const rows = await pageViewRows(t);
    expect(rows[0]?.path).toHaveLength(300);
  });
});

describe("getDashboardStats", () => {
  it("requires site_admin", async () => {
    const t = setup();
    await expect(t.query(api.analytics.getDashboardStats, {})).rejects.toThrow(/Sign in required/);
    const formAdmin = await signInAsRole(t, "fa@example.com", "form_admin");
    await expect(formAdmin.query(api.analytics.getDashboardStats, {})).rejects.toThrow(/Requires role/);
  });

  it("aggregates views, top paths, registrations today, pending, events, and forms", async () => {
    const t = setup();
    const admin = await signInAsRole(t, TEST_ADMIN_EMAIL, "site_admin");
    const now = Date.now();
    const today = jakartaDay(now);
    const yesterday = jakartaDay(now - 86400000);
    await t.run(async (ctx) => {
      const userId = (await admin.query(api.users.getMe, {}))?._id;
      if (!userId) throw new Error("no admin");
      const formId = await ctx.db.insert("forms", {
        slug: "uji",
        title: { id: "Uji" },
        status: "active",
        quota: 0,
        steps: [],
        settings: {
          uniqueFieldKeys: [],
          identityFieldKeys: { name: "full_name" },
          stepTimeoutSec: 900,
        },
        createdBy: userId,
        createdAt: 0,
        updatedAt: 0,
      });
      const view = (day: string, path: string) => ctx.db.insert("pageViews", { path, day });
      await view(today, "/acara");
      await view(today, "/acara");
      await view(today, "/blog");
      await view(yesterday, "/blog");
      const reg = (status: string, createdAt: number, code: string) =>
        ctx.db.insert("registrations", {
          formId,
          code,
          claimTokenHash: "x",
          status: status as never,
          currentStepIndex: 0,
          data: {},
          identity: { name: "T" },
          aiAttempts: { document: 0, payment: 0 },
          createdAt,
          updatedAt: createdAt,
        });
      await reg("in_progress", now, "REG-TODAY001");
      await reg("awaiting_document", now - 1000, "REG-PEND0001");
      await reg("awaiting_payment_online", now - 2000, "REG-PEND0002");
      await reg("verified", now - 3 * 86400000, "REG-OLD00001");
      await ctx.db.insert("events", {
        date: now + 1000,
        status: "upcoming",
        published: true,
        rsvpEnabled: false,
      });
      await ctx.db.insert("events", {
        date: now + 2000,
        status: "upcoming",
        published: false,
        rsvpEnabled: false,
      });
    });

    const stats = await admin.query(api.analytics.getDashboardStats, {});
    expect(stats.viewsToday).toBe(3);
    expect(stats.series).toHaveLength(7);
    expect(stats.series[6]).toEqual({ day: today, count: 3 });
    expect(stats.series[5]).toEqual({ day: yesterday, count: 1 });
    expect(stats.topPaths[0]).toEqual({ path: "/acara", count: 2 });
    expect(stats.registrationsToday).toBeGreaterThanOrEqual(2);
    expect(stats.pendingVerification).toBe(2);
    expect(stats.upcomingEvents).toBe(1);
    expect(stats.totalForms).toBe(1);

    // Range beyond a month buckets weekly; clear wipes retained rows.
    const wide = await admin.query(api.analytics.getDashboardStats, { rangeDays: 90 });
    expect(wide.series).toHaveLength(13);
    expect(wide.series.at(-1)?.count).toBe(4);
    const cleared = await admin.mutation(api.analytics.clearPageViews, {});
    expect(cleared.deleted).toBe(4);
    const afterClear = await admin.query(api.analytics.getDashboardStats, {});
    expect(afterClear.viewsToday).toBe(0);
    expect(afterClear.topPaths).toEqual([]);
    await expect(admin.mutation(api.analytics.clearPageViews, {})).resolves.toEqual({ deleted: 0 });
  });
});

describe("retention crons", () => {
  it("prunePageViews deletes only rows older than 180 days", async () => {
    const t = convexTest(schema, modules);
    register(t);
    const now = Date.now();
    const oldDay = jakartaDay(now - 181 * 86400000);
    const edgeDay = jakartaDay(now - 180 * 86400000);
    await t.run(async (ctx) => {
      await ctx.db.insert("pageViews", { path: "/lama", day: jakartaDay(now - 200 * 86400000) });
      await ctx.db.insert("pageViews", { path: "/tua", day: oldDay });
      await ctx.db.insert("pageViews", { path: "/batas", day: edgeDay });
      await ctx.db.insert("pageViews", { path: "/baru", day: jakartaDay(now) });
    });
    const deleted = await t.mutation(internal.analytics.prunePageViews, {});
    expect(deleted).toBe(2);
    const rows = await t.run(async (ctx) => ctx.db.query("pageViews").take(10));
    expect(rows.map((r) => r.path).sort()).toEqual(["/baru", "/batas"]);
  });

  it("purgeTerminalRegistrations anonymizes old rejected/expired/failed only", async () => {
    const t = convexTest(schema, modules);
    register(t);
    const now = Date.now();
    const oldCompleted = now - 100 * 86400000;
    const ids = await t.run(async (ctx) => {
      const userId = await ctx.db.insert("users", { role: "site_admin", preferredLocale: "id" });
      const formId = await ctx.db.insert("forms", {
        slug: "uji",
        title: { id: "Uji" },
        status: "active",
        quota: 0,
        steps: [
          {
            id: "s1",
            title: { id: "S" },
            fields: [{ id: "f1", key: "berkas", label: { id: "Berkas" }, type: "file", required: false }],
          },
        ],
        settings: {
          uniqueFieldKeys: [],
          identityFieldKeys: { name: "full_name" },
          stepTimeoutSec: 900,
        },
        createdBy: userId,
        createdAt: 0,
        updatedAt: 0,
      });
      const fileId = await ctx.storage.store(new Blob(["file"], { type: "image/jpeg" }));
      const docId = await ctx.storage.store(new Blob(["doc"], { type: "image/jpeg" }));
      const mk = (
        code: string,
        status: "rejected" | "expired" | "failed" | "verified",
        completedAt: number | undefined,
      ) =>
        ctx.db.insert("registrations", {
          formId,
          code,
          claimTokenHash: "x",
          status,
          currentStepIndex: 0,
          data: { full_name: "Rahasia", berkas: fileId as never },
          identity: { name: "Rahasia", phone: "0812" },
          documentStorageId: docId,
          reviewerNote: "catatan internal",
          aiAttempts: { document: 0, payment: 0 },
          createdAt: 0,
          updatedAt: 0,
          completedAt,
        });
      const rejectedOld = await mk("REG-PURGE0001", "rejected", oldCompleted);
      const expiredNoDate = await mk("REG-PURGE0002", "expired", undefined);
      const failedRecent = await mk("REG-PURGE0003", "failed", now - 1000);
      const verifiedOld = await mk("REG-PURGE0004", "verified", oldCompleted);
      await ctx.db.insert("registrationValues", {
        registrationId: rejectedOld,
        formId,
        fieldKey: "full_name",
        normalizedValue: "rahasia",
        displayValue: "Rahasia",
      });
      return { rejectedOld, expiredNoDate, failedRecent, verifiedOld, docId };
    });

    const purged = await t.mutation(internal.analytics.purgeTerminalRegistrations, {});
    expect(purged).toBe(1);

    const after = await t.run(async (ctx) => ({
      rejected: await ctx.db.get("registrations", ids.rejectedOld),
      expired: await ctx.db.get("registrations", ids.expiredNoDate),
      failed: await ctx.db.get("registrations", ids.failedRecent),
      verified: await ctx.db.get("registrations", ids.verifiedOld),
      values: await ctx.db.query("registrationValues").take(5),
      docUrl: await ctx.storage.getUrl(ids.docId),
    }));
    expect(after.rejected?.data).toEqual({});
    expect(after.rejected?.identity).toEqual({ name: "Deleted" });
    expect(after.rejected?.reviewerNote).toBeUndefined();
    expect(after.rejected?.documentStorageId).toBeUndefined();
    expect(after.values).toEqual([]);
    expect(after.docUrl).toBeNull();
    expect(after.expired?.identity.name).toBe("Rahasia");
    expect(after.failed?.identity.name).toBe("Rahasia");
    expect(after.verified?.identity.name).toBe("Rahasia");
  });
});

describe("IP analytics restoration", () => {
  it("stores ip hash, raw ip, user agent, and jakarta hour; recent list exposes them", async () => {
    const t = setup();
    const client = t.withRequestMetadata({
      ip: "203.0.113.7",
      userAgent: "TestAgent/1.0",
    });
    await client.mutation(api.analytics.recordPageView, { path: "/acara" });
    await client.mutation(api.analytics.recordPageView, { path: "/blog" });
    const rows = await pageViewRows(t);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.ip).toBe("203.0.113.7");
    expect(rows[0]?.ipHash).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[0]?.userAgent).toBe("TestAgent/1.0");
    expect(rows[0]?.hour).toMatch(/^\d{2}$/);

    const admin = await signInAsRole(t, TEST_ADMIN_EMAIL, "site_admin");
    const recent = await admin.query(api.analytics.listRecentVisits, { limit: 10 });
    expect(recent).toHaveLength(2);
    expect(recent[0]?.ip).toBe("203.0.113.7");

    const hourly = await admin.query(api.analytics.getDashboardStats, { rangeHours: 24 });
    expect(hourly.series).toHaveLength(24);
    expect(hourly.uniqueVisitors).toBe(1);
    const daily = await admin.query(api.analytics.getDashboardStats, { rangeDays: 7 });
    expect(daily.uniqueVisitors).toBe(1);
  });
});
