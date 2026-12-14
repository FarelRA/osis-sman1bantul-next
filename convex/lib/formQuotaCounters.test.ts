import { describe, expect, it } from "vitest";
import { convexTest } from "convex-test";
import schema from "../schema";
const modules = import.meta.glob("../**/*.ts");
import {
  adjustCountedQuota,
  getCountedQuota,
  quotaDelta,
  reconcileFormQuota,
} from "./formQuotaCounters";
import { countsTowardQuota } from "./registrationMachine";

function setup() {
  return convexTest(schema, modules);
}

async function seedForm(t: ReturnType<typeof setup>) {
  const userId = await t.run(async (ctx) =>
    ctx.db.insert("users", { role: "site_admin", preferredLocale: "id" }),
  );
  return await t.run(async (ctx) =>
    ctx.db.insert("forms", {
      slug: "quota-uji",
      title: { id: "Uji" },
      status: "active",
      quota: 10,
      steps: [],
      settings: {
        uniqueFieldKeys: [],
        identityFieldKeys: { name: "full_name" },
        stepTimeoutSec: 900,
      },
      createdBy: userId,
      createdAt: 1,
      updatedAt: 1,
    }),
  );
}

async function seedReg(
  t: ReturnType<typeof setup>,
  formId: Awaited<ReturnType<typeof seedForm>>,
  status: "in_progress" | "verified" | "rejected" | "pending_review",
  step0Submitted?: boolean,
) {
  return await t.run(async (ctx) =>
    ctx.db.insert("registrations", {
      formId,
      code: `REG-${Math.random().toString(36).slice(2, 12).toUpperCase()}`,
      claimTokenHash: "x",
      step0Submitted,
      status,
      currentStepIndex: status === "in_progress" ? 0 : 2,
      data: { full_name: "Uji" },
      identity: { name: "Uji" },
      aiAttempts: { document: 0, payment: 0 },
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }),
  );
}

describe("quotaDelta", () => {
  it("computes counting transitions", () => {
    const draft = {
      status: "in_progress" as const,
      currentStepIndex: 0,
      data: {},
      step0Submitted: false,
    };
    const submitted = { ...draft, step0Submitted: true };
    const rejected = { ...submitted, status: "rejected" as const };
    expect(quotaDelta(draft, submitted)).toBe(1);
    expect(quotaDelta(submitted, rejected)).toBe(-1);
    expect(quotaDelta(submitted, submitted)).toBe(0);
    expect(countsTowardQuota(submitted)).toBe(true);
  });
});

describe("quota counters", () => {
  it("adjusts, floors at zero, and reconciles from registrations", async () => {
    const t = setup();
    const formId = await seedForm(t);
    await t.run(async (ctx) => {
      await adjustCountedQuota(ctx, formId, 3);
      await adjustCountedQuota(ctx, formId, -1);
      await adjustCountedQuota(ctx, formId, -99);
    });
    expect(await t.run(async (ctx) => getCountedQuota(ctx, formId))).toBe(0);

    await seedReg(t, formId, "verified");
    await seedReg(t, formId, "pending_review");
    await seedReg(t, formId, "rejected");
    await seedReg(t, formId, "in_progress", false);
    const total = await t.run(async (ctx) => reconcileFormQuota(ctx, formId));
    expect(total).toBe(2);
    expect(await t.run(async (ctx) => getCountedQuota(ctx, formId))).toBe(2);
  });
});
