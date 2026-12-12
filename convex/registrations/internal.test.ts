import { register } from "@convex-dev/rate-limiter/test";
import { describe, expect, it } from "vitest";
import { setupAuthTest } from "@/test/convexAuthHarness";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";

function setup() {
  const t = setupAuthTest();
  register(t);
  return t;
}

const advancedSettings = {
  uniqueFieldKeys: [],
  identityFieldKeys: { name: "full_name" },
  stepTimeoutSec: 900,
  documentVerification: {
    title: { id: "ID" },
    aiVerify: true,
    maxAttempts: 2,
    timeoutSec: 3600,
  },
  payment: {
    feeIDR: 75000,
    onlineEnabled: true,
    offlineEnabled: false,
    accounts: [{ bankName: "BNI", accountNumber: "999", accountHolder: "OSIS" }],
    timeoutSec: 7200,
    aiVerify: true,
    maxAttempts: 2,
    completionMessage: { id: "Selesai" },
  },
};

const simpleSettings = {
  uniqueFieldKeys: [],
  identityFieldKeys: { name: "full_name" },
  stepTimeoutSec: 900,
};

async function seed(
  t: ReturnType<typeof setup>,
  opts: {
    settings?: Record<string, unknown>;
    status?: "in_progress" | "awaiting_document" | "awaiting_payment_online" | "verified" | "rejected";
    currentStepIndex?: number;
    aiAttempts?: { document: number; payment: number };
    expiresAt?: number;
    expiryJobId?: string;
  } = {},
) {
  return await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { role: "site_admin", preferredLocale: "id" });
    const formId = await ctx.db.insert("forms", {
      slug: "uji-internal",
      title: { id: "Uji" },
      status: "active",
      quota: 0,
      steps: [
        {
          id: "s1",
          title: { id: "Data" },
          fields: [{ id: "f1", key: "full_name", label: { id: "Nama" }, type: "text", required: true }],
        },
      ],
      settings: (opts.settings ?? advancedSettings) as never,
      createdBy: userId,
      createdAt: 0,
      updatedAt: 0,
    });
    const docId = await ctx.storage.store(new Blob(["doc"], { type: "image/jpeg" }));
    const proofId = await ctx.storage.store(new Blob(["proof"], { type: "image/jpeg" }));
    const registrationId = await ctx.db.insert("registrations", {
      formId,
      code: "REG-INTERNAL1",
      claimTokenHash: "x",
      status: opts.status ?? "awaiting_document",
      currentStepIndex: opts.currentStepIndex ?? 1,
      data: { full_name: "Budi" },
      identity: { name: "Budi" },
      documentStorageId: docId,
      paymentProofStorageId: proofId,
      aiAttempts: opts.aiAttempts ?? { document: 0, payment: 0 },
      expiresAt: opts.expiresAt,
      expiryJobId: opts.expiryJobId,
      createdAt: 0,
      updatedAt: 0,
    });
    return { formId, registrationId, docId, proofId };
  });
}

const scored = (valid: boolean) => ({
  status: "scored" as const,
  result: {
    valid,
    confidence: valid ? 97 : 41,
    checks: {
      name_match: valid,
      amount_match: valid,
      account_match: valid,
      is_physical_card: valid,
      is_completed_transaction: valid,
      school_match: valid,
    },
    detected: { name: "Budi" },
    issues: valid ? [] : ["blurry photo"],
    model: "test-model",
  },
});

async function aiRows(t: ReturnType<typeof setup>, registrationId: Id<"registrations">) {
  return await t.run(async (ctx) =>
    ctx.db.query("aiVerifications").withIndex("by_registration", (q) => q.eq("registrationId", registrationId)).collect(),
  );
}

async function regRow(t: ReturnType<typeof setup>, registrationId: Id<"registrations">) {
  return await t.run(async (ctx) => ctx.db.get("registrations", registrationId));
}

describe("getForAi", () => {
  it("returns registration data, storage ids, fee, and bank accounts", async () => {
    const t = setup();
    const { registrationId, docId, proofId } = await seed(t);
    const got = await t.query(internal.registrations.internal.getForAi, { registrationId });
    expect(got?.status).toBe("awaiting_document");
    expect(got?.data.full_name).toBe("Budi");
    expect(got?.documentStorageId).toBe(docId);
    expect(got?.paymentProofStorageId).toBe(proofId);
    expect(got?.feeIDR).toBe(75000);
    expect(got?.bankAccounts).toEqual([{ bankName: "BNI", accountNumber: "999", accountHolder: "OSIS" }]);
    expect(got?.formSlug).toBe("uji-internal");
  });

  it("null fee and empty accounts for a form without payment", async () => {
    const t = setup();
    const { registrationId } = await seed(t, { settings: simpleSettings });
    const got = await t.query(internal.registrations.internal.getForAi, { registrationId });
    expect(got?.feeIDR).toBeNull();
    expect(got?.bankAccounts).toEqual([]);
  });
});

describe("applyAiResult", () => {
  it("error outcome records an error row and never consumes an attempt or changes status", async () => {
    const t = setup();
    const { registrationId } = await seed(t);
    await t.mutation(internal.registrations.internal.applyAiResult, {
      registrationId,
      kind: "student_id",
      outcome: { status: "error", message: "gateway timeout" },
    });
    const rows = await aiRows(t, registrationId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "error", confidence: 0, model: "error" });
    expect(rows[0]?.issues).toEqual(["gateway timeout"]);
    const reg = await regRow(t, registrationId);
    expect(reg?.status).toBe("awaiting_document");
    expect(reg?.aiAttempts.document).toBe(0);
  });

  it("passed document verdict advances to payment and reschedules expiry with the payment timeout", async () => {
    const t = setup();
    const before = Date.now();
    const { registrationId } = await seed(t, { expiresAt: before + 10_000, expiryJobId: "job-old" });
    await t.mutation(internal.registrations.internal.applyAiResult, {
      registrationId,
      kind: "student_id",
      outcome: scored(true),
    });
    const reg = await regRow(t, registrationId);
    expect(reg?.status).toBe("awaiting_payment_online");
    expect(reg?.currentStepIndex).toBe(2);
    // Fresh payment-stage expiry: about now + 7200s, not the old 10s deadline.
    expect(reg?.expiresAt).toBeGreaterThan(before + 7000_000);
    expect(reg?.expiresAt).toBeLessThanOrEqual(Date.now() + 7200_000);
    expect(reg?.expiryJobId).toBeTruthy();
    expect(reg?.expiryJobId).not.toBe("job-old");
    expect((await aiRows(t, registrationId))[0]?.status).toBe("passed");
  });

  it("passed document verdict on a document-only form verifies the registration", async () => {
    const t = setup();
    const docOnly = {
      ...simpleSettings,
      documentVerification: advancedSettings.documentVerification,
    };
    const { registrationId } = await seed(t, { settings: docOnly });
    await t.mutation(internal.registrations.internal.applyAiResult, {
      registrationId,
      kind: "student_id",
      outcome: scored(true),
    });
    const reg = await regRow(t, registrationId);
    expect(reg?.status).toBe("verified");
    expect(reg?.completedAt).toBeTruthy();
    expect(reg?.expiryJobId).toBeUndefined();
  });

  it("passed payment verdict verifies the registration", async () => {
    const t = setup();
    const { registrationId } = await seed(t, {
      status: "awaiting_payment_online",
      currentStepIndex: 2,
    });
    await t.mutation(internal.registrations.internal.applyAiResult, {
      registrationId,
      kind: "payment",
      outcome: scored(true),
    });
    const reg = await regRow(t, registrationId);
    expect(reg?.status).toBe("verified");
    expect(reg?.completedAt).toBeTruthy();
  });

  it("passed verdict at the wrong stage records the row but does not advance", async () => {
    const t = setup();
    const { registrationId } = await seed(t, { status: "in_progress", currentStepIndex: 0 });
    await t.mutation(internal.registrations.internal.applyAiResult, {
      registrationId,
      kind: "student_id",
      outcome: scored(true),
    });
    const reg = await regRow(t, registrationId);
    expect(reg?.status).toBe("in_progress");
    expect(reg?.currentStepIndex).toBe(0);
    const stale = (await aiRows(t, registrationId))[0];
    expect(stale?.status).toBe("error");
    expect(stale?.issues).toContain("stale verdict ignored");
  });

  it("failed verdict consumes one attempt and keeps the status below the cap", async () => {
    const t = setup();
    const { registrationId } = await seed(t);
    await t.mutation(internal.registrations.internal.applyAiResult, {
      registrationId,
      kind: "student_id",
      outcome: scored(false),
    });
    const reg = await regRow(t, registrationId);
    expect(reg?.status).toBe("awaiting_document");
    expect(reg?.aiAttempts.document).toBe(1);
    expect((await aiRows(t, registrationId))[0]?.status).toBe("failed");
    const events = await t.run(async (ctx) =>
      ctx.db.query("registrationEvents").withIndex("by_registration", (q) => q.eq("registrationId", registrationId)).collect(),
    );
    expect(events.some((e) => e.type === "ai_rejected" && e.detail?.includes("attempt 1/2"))).toBe(true);
  });

  it("failed verdict at the attempt cap fails the registration and clears expiry", async () => {
    const t = setup();
    const { registrationId } = await seed(t, {
      aiAttempts: { document: 1, payment: 0 },
      expiresAt: Date.now() + 60_000,
      expiryJobId: "job-x",
    });
    await t.mutation(internal.registrations.internal.applyAiResult, {
      registrationId,
      kind: "student_id",
      outcome: scored(false),
    });
    const reg = await regRow(t, registrationId);
    expect(reg?.status).toBe("failed");
    expect(reg?.aiAttempts.document).toBe(2);
    expect(reg?.completedAt).toBeTruthy();
    expect(reg?.expiresAt).toBeUndefined();
    expect(reg?.expiryJobId).toBeUndefined();
  });

  it("payment failures use the payment attempt counter and cap", async () => {
    const t = setup();
    const { registrationId } = await seed(t, {
      status: "awaiting_payment_online",
      currentStepIndex: 2,
      aiAttempts: { document: 0, payment: 1 },
    });
    await t.mutation(internal.registrations.internal.applyAiResult, {
      registrationId,
      kind: "payment",
      outcome: scored(false),
    });
    const reg = await regRow(t, registrationId);
    expect(reg?.aiAttempts).toEqual({ document: 0, payment: 2 });
    expect(reg?.status).toBe("failed");
  });

  it("terminal registrations ignore AI outcomes entirely", async () => {
    const t = setup();
    const { registrationId } = await seed(t, { status: "verified", currentStepIndex: 3 });
    await t.mutation(internal.registrations.internal.applyAiResult, {
      registrationId,
      kind: "student_id",
      outcome: scored(false),
    });
    expect(await aiRows(t, registrationId)).toEqual([]);
    expect((await regRow(t, registrationId))?.status).toBe("verified");
  });
});

describe("expiry internals", () => {
  it("expireRegistration expires only past-due live registrations", async () => {
    const t = setup();
    const past = await seed(t, { expiresAt: Date.now() - 1000 });
    await t.mutation(internal.registrations.internal.expireRegistration, {
      registrationId: past.registrationId,
    });
    expect((await regRow(t, past.registrationId))?.status).toBe("expired");

    const future = await seed(t, { expiresAt: Date.now() + 60_000 });
    await t.mutation(internal.registrations.internal.expireRegistration, {
      registrationId: future.registrationId,
    });
    expect((await regRow(t, future.registrationId))?.status).toBe("awaiting_document");

    const terminal = await seed(t, { status: "verified", currentStepIndex: 3, expiresAt: Date.now() - 1000 });
    await t.mutation(internal.registrations.internal.expireRegistration, {
      registrationId: terminal.registrationId,
    });
    expect((await regRow(t, terminal.registrationId))?.status).toBe("verified");
  });

  it("expireStaleSweep expires past-due live registrations only and reports the count", async () => {
    const t = setup();
    const a = await seed(t, { expiresAt: Date.now() - 5000 });
    const b = await seed(t, { expiresAt: Date.now() - 4000 });
    await seed(t, { expiresAt: Date.now() + 60_000 });
    await seed(t, { status: "verified", currentStepIndex: 3, expiresAt: Date.now() - 3000 });
    await seed(t, { expiresAt: undefined });
    const count = await t.mutation(internal.registrations.internal.expireStaleSweep, {});
    expect(count).toBe(2);
    expect((await regRow(t, a.registrationId))?.status).toBe("expired");
    expect((await regRow(t, b.registrationId))?.status).toBe("expired");
    const second = await t.mutation(internal.registrations.internal.expireStaleSweep, {});
    expect(second).toBe(0);
  });
});

describe("stale verdict binding", () => {
  it("a verdict for a replaced blob is ignored instead of advancing the stage", async () => {
    const t = setup();
    const { registrationId, docId } = await seed(t, {
      status: "awaiting_payment_online",
      currentStepIndex: 2,
    });
    await t.mutation(internal.registrations.internal.applyAiResult, {
      registrationId,
      kind: "payment",
      expectedStorageId: docId,
      outcome: scored(true),
    });
    const reg = await regRow(t, registrationId);
    expect(reg?.status).toBe("awaiting_payment_online");
    const rows = await aiRows(t, registrationId);
    expect(rows[0]?.status).toBe("error");
    expect(rows[0]?.issues).toContain("stale verdict ignored");
  });
});

describe("requireApproval after document AI pass", () => {
  it("parks the registration in pending_review instead of verifying", async () => {
    const t = setup();
    const settings = {
      ...advancedSettings,
      requireApproval: true,
      payment: undefined,
    };
    const { registrationId } = await seed(t, { settings });
    await t.mutation(internal.registrations.internal.applyAiResult, {
      registrationId,
      kind: "student_id",
      outcome: scored(true),
    });
    const reg = await regRow(t, registrationId);
    expect(reg?.status).toBe("pending_review");
  });
});

describe("requireApproval on payment AI pass", () => {
  it("parks payment passes in pending_review when approval is required", async () => {
    const t = setup();
    const settings = { ...advancedSettings, requireApproval: true };
    const { registrationId } = await seed(t, {
      settings,
      status: "awaiting_payment_online",
      currentStepIndex: 2,
    });
    await t.mutation(internal.registrations.internal.applyAiResult, {
      registrationId,
      kind: "payment",
      outcome: scored(true),
    });
    const reg = await regRow(t, registrationId);
    expect(reg?.status).toBe("pending_review");
  });
});
