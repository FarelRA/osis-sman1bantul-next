import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import schema from "../schema";
import { applyAssignment, countForQuota } from "./assignment";
import type { Doc, Id } from "../_generated/dataModel";
import type { FormSettings } from "./validators";

const modules = import.meta.glob("../**/*.ts");

type SeedOpts = {
  settings: FormSettings;
  data?: Record<string, string | number | boolean | string[]>;
  others?: Array<{ status: Doc<"registrations">["status"]; assignedClass?: string; assignedGate?: string }>;
};

async function seed(opts: SeedOpts) {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { role: "site_admin", preferredLocale: "id" });
    const formId = await ctx.db.insert("forms", {
      slug: "uji",
      title: { id: "Uji" },
      status: "active",
      quota: 0,
      steps: [],
      settings: opts.settings,
      createdBy: userId,
      createdAt: 0,
      updatedAt: 0,
    });
    const registrationId = await ctx.db.insert("registrations", {
      formId,
      code: "REG-ASSIGN001",
      claimTokenHash: "x",
      status: "verified",
      currentStepIndex: 0,
      data: opts.data ?? {},
      identity: { name: "Tester" },
      aiAttempts: { document: 0, payment: 0 },
      createdAt: 1,
      updatedAt: 1,
    });
    for (const [i, o] of (opts.others ?? []).entries()) {
      await ctx.db.insert("registrations", {
        formId,
        code: `REG-OTHER${String(i).padStart(4, "0")}`,
        claimTokenHash: "x",
        status: o.status,
        currentStepIndex: 0,
        data: o.status === "in_progress" ? { full_name: "Other" } : {},
        identity: { name: "Other" },
        assignedClass: o.assignedClass,
        assignedGate: o.assignedGate,
        aiAttempts: { document: 0, payment: 0 },
        createdAt: 2 + i,
        updatedAt: 2 + i,
      });
    }
    return { formId, registrationId };
  });
  return { t, ...ids };
}

async function apply(t: ReturnType<typeof convexTest>, registrationId: Id<"registrations">, formId: Id<"forms">) {
  return await t.run(async (ctx) => {
    const reg = await ctx.db.get("registrations", registrationId);
    const form = await ctx.db.get("forms", formId);
    if (!reg || !form) throw new Error("seed missing");
    return await applyAssignment(ctx, reg, form);
  });
}

async function regAfter(t: ReturnType<typeof convexTest>, registrationId: Id<"registrations">) {
  return await t.run(async (ctx) => ctx.db.get("registrations", registrationId));
}

const baseSettings: FormSettings = {
  uniqueFieldKeys: [],
  identityFieldKeys: { name: "full_name" },
  stepTimeoutSec: 900,
};

afterEach(() => vi.restoreAllMocks());

describe("applyAssignment", () => {
  it("no assignment settings returns empty and does not patch", async () => {
    const { t, formId, registrationId } = await seed({ settings: baseSettings });
    expect(await apply(t, registrationId, formId)).toEqual({});
    expect((await regAfter(t, registrationId))?.assignedClass).toBeUndefined();
  });

  it("empty classes and gates returns empty", async () => {
    const { t, formId, registrationId } = await seed({
      settings: { ...baseSettings, assignment: { classes: [], gates: [] } },
    });
    expect(await apply(t, registrationId, formId)).toEqual({});
  });

  it("classes only (no gates configured) still assigns a class", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const { t, formId, registrationId } = await seed({
      settings: {
        ...baseSettings,
        assignment: { classes: [{ name: "XII-A", max: 10 }], gates: [] },
      },
    });
    expect(await apply(t, registrationId, formId)).toEqual({ assignedClass: "XII-A" });
    expect((await regAfter(t, registrationId))?.assignedClass).toBe("XII-A");
  });

  it("gates only (no classes configured) still assigns a gate", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const { t, formId, registrationId } = await seed({
      settings: {
        ...baseSettings,
        assignment: { classes: [], gates: [{ name: "Utara", max: 10 }] },
      },
    });
    expect(await apply(t, registrationId, formId)).toEqual({ assignedGate: "Utara" });
    expect((await regAfter(t, registrationId))?.assignedGate).toBe("Utara");
  });

  it("special-needs match wins over random pick regardless of capacity", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.99);
    const { t, formId, registrationId } = await seed({
      settings: {
        ...baseSettings,
        assignment: {
          classes: [
            { name: "XII-A", max: 10 },
            { name: "XII-B", max: 10 },
          ],
          gates: [{ name: "Utara", max: 10 }],
          specialNeeds: { fieldKey: "kebutuhan", value: "kursi roda", className: "XII-Akses", gateName: "Ramp" },
        },
      },
      data: { kebutuhan: "kursi roda" },
      others: [{ status: "verified", assignedClass: "XII-Akses", assignedGate: "Ramp" }],
    });
    expect(await apply(t, registrationId, formId)).toEqual({ assignedClass: "XII-Akses", assignedGate: "Ramp" });
  });

  it("special-needs only matches exact string values", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const { t, formId, registrationId } = await seed({
      settings: {
        ...baseSettings,
        assignment: {
          classes: [{ name: "XII-A", max: 10 }],
          gates: [{ name: "Utara", max: 10 }],
          specialNeeds: { fieldKey: "kebutuhan", value: "kursi roda", className: "XII-Akses", gateName: "Ramp" },
        },
      },
      data: { kebutuhan: "Tidak" },
    });
    expect(await apply(t, registrationId, formId)).toEqual({ assignedClass: "XII-A", assignedGate: "Utara" });
  });

  it("picks among non-full options only, counting verified registrations", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const { t, formId, registrationId } = await seed({
      settings: {
        ...baseSettings,
        assignment: {
          classes: [
            { name: "Penuh", max: 1 },
            { name: "Kosong", max: 10 },
          ],
          gates: [
            { name: "PenuhGate", max: 1 },
            { name: "KosongGate", max: 10 },
          ],
        },
      },
      others: [
        { status: "verified", assignedClass: "Penuh", assignedGate: "PenuhGate" },
        { status: "rejected", assignedClass: "Penuh", assignedGate: "PenuhGate" },
        { status: "in_progress", assignedClass: "Penuh", assignedGate: "PenuhGate" },
      ],
    });
    // rejected/in_progress rows are not verified, so they must not count:
    // Penuh has exactly 1 verified occupant and is full at max 1 either way.
    expect(await apply(t, registrationId, formId)).toEqual({
      assignedClass: "Kosong",
      assignedGate: "KosongGate",
    });
  });

  it("non-verified occupants do not fill capacity", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const { t, formId, registrationId } = await seed({
      settings: {
        ...baseSettings,
        assignment: {
          classes: [
            { name: " Pertama", max: 1 },
            { name: "Kedua", max: 10 },
          ],
          gates: [{ name: "Utara", max: 10 }],
        },
      },
      others: [
        { status: "rejected", assignedClass: " Pertama", assignedGate: "Utara" },
        { status: "expired", assignedClass: " Pertama", assignedGate: "Utara" },
      ],
    });
    const result = await apply(t, registrationId, formId);
    expect(result.assignedClass).toBe(" Pertama");
  });

  it("when every option is full, leaves the assignment empty instead of overflowing", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const { t, formId, registrationId } = await seed({
      settings: {
        ...baseSettings,
        assignment: {
          classes: [
            { name: "A", max: 1 },
            { name: "B", max: 1 },
          ],
          gates: [{ name: "G", max: 1 }],
        },
      },
      others: [
        { status: "verified", assignedClass: "A", assignedGate: "G" },
        { status: "verified", assignedClass: "B", assignedGate: "G" },
      ],
    });
    const result = await apply(t, registrationId, formId);
    expect(result.assignedClass).toBeUndefined();
    expect(result.assignedGate).toBeUndefined();
  });

  it("excludes the registration itself from capacity counts", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const { t, formId, registrationId } = await seed({
      settings: {
        ...baseSettings,
        assignment: {
          classes: [
            { name: "A", max: 1 },
            { name: "B", max: 10 },
          ],
          gates: [{ name: "G", max: 10 }],
        },
      },
    });
    // Seed the target itself as already holding the only A slot.
    await t.run(async (ctx) => {
      await ctx.db.patch("registrations", registrationId, { assignedClass: "A" });
    });
    const result = await apply(t, registrationId, formId);
    expect(result.assignedClass).toBe("A");
  });
});

describe("countForQuota", () => {
  it("counts quota-counting statuses only, per form", async () => {
    const { t, formId } = await seed({
      settings: baseSettings,
      others: [
        { status: "verified" },
        { status: "in_progress" },
        { status: "awaiting_document" },
        { status: "awaiting_payment_online" },
        { status: "awaiting_payment_offline" },
        { status: "rejected" },
        { status: "expired" },
        { status: "failed" },
      ],
    });
    // seed() itself inserts the target as verified: 1 + 5 counting others.
    const count = await t.run(async (ctx) => countForQuota(ctx, formId));
    expect(count).toBe(6);
  });

  it("unknown form counts zero", async () => {
    const t = convexTest(schema, modules);
    const count = await t.run(async (ctx) => {
      const userId = await ctx.db.insert("users", { role: "site_admin", preferredLocale: "id" });
      const formId = await ctx.db.insert("forms", {
        slug: "kosong",
        title: { id: "Kosong" },
        status: "active",
        quota: 0,
        steps: [],
        settings: baseSettings,
        createdBy: userId,
        createdAt: 0,
        updatedAt: 0,
      });
      return await countForQuota(ctx, formId);
    });
    expect(count).toBe(0);
  });
});
