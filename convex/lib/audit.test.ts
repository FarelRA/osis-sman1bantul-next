import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import schema from "../schema";
import { appendRegistrationEvent } from "./audit";
import type { Doc } from "../_generated/dataModel";

const modules = import.meta.glob("../**/*.ts");

async function seedRegistration(regStatus: Doc<"registrations">["status"] = "in_progress") {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { role: "site_admin", preferredLocale: "id" });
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
    const registrationId = await ctx.db.insert("registrations", {
      formId,
      code: "REG-AUDIT0001",
      claimTokenHash: "x",
      status: regStatus,
      currentStepIndex: 0,
      data: {},
      identity: { name: "" },
      aiAttempts: { document: 0, payment: 0 },
      createdAt: 0,
      updatedAt: 0,
    });
    return { userId, formId, registrationId };
  });
  return { t, ...ids };
}

describe("appendRegistrationEvent", () => {
  it("inserts a full event row copying formId from the registration", async () => {
    const { t, registrationId, formId, userId } = await seedRegistration();
    await t.run(async (ctx) => {
      const reg = await ctx.db.get("registrations", registrationId);
      if (!reg) throw new Error("seed missing");
      await appendRegistrationEvent(ctx, reg, {
        type: "status_changed",
        actorKind: "admin",
        actorId: userId,
        fromStatus: "in_progress",
        toStatus: "verified",
        detail: "ok",
      });
    });
    const events = await t.run(async (ctx) =>
      ctx.db.query("registrationEvents").withIndex("by_registration", (q) => q.eq("registrationId", registrationId)).collect(),
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      formId,
      type: "status_changed",
      actorKind: "admin",
      actorId: userId,
      fromStatus: "in_progress",
      toStatus: "verified",
      detail: "ok",
    });
    expect(typeof events[0]?.createdAt).toBe("number");
  });

  it("allows omitted optional fields", async () => {
    const { t, registrationId } = await seedRegistration();
    await t.run(async (ctx) => {
      const reg = await ctx.db.get("registrations", registrationId);
      if (!reg) throw new Error("seed missing");
      await appendRegistrationEvent(ctx, reg, { type: "created", actorKind: "public" });
    });
    const events = await t.run(async (ctx) =>
      ctx.db.query("registrationEvents").withIndex("by_registration", (q) => q.eq("registrationId", registrationId)).collect(),
    );
    expect(events[0]?.actorId).toBeUndefined();
    expect(events[0]?.detail).toBeUndefined();
  });
});
