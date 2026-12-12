import { register } from "@convex-dev/rate-limiter/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const mocks = vi.hoisted(() => ({ generateText: vi.fn() }));

vi.mock("ai", () => ({ generateText: mocks.generateText }));
vi.mock("@ai-sdk/openai-compatible", () => ({
  createOpenAICompatible: vi.fn(() => (modelId: string) => ({ modelId })),
}));

import { generateStructured, parseStructuredJson } from "./verify";
import { setupAuthTest } from "@/test/convexAuthHarness";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";

const verdictSchema = z.object({
  valid: z.boolean(),
  confidence: z.number(),
});

function setAiEnv() {
  vi.stubEnv("AI_API_KEY", "test-key");
  vi.stubEnv("AI_API_URL", "https://gateway.example/v1");
  vi.stubEnv("AI_MODEL", "test-model");
}

function stubFetchOk() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => "image/jpeg; charset=binary" },
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
    })),
  );
}

beforeEach(() => {
  mocks.generateText.mockReset();
  setAiEnv();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("parseStructuredJson", () => {
  it("parses bare JSON and fenced/prose-wrapped JSON", () => {
    expect(parseStructuredJson('{"valid":true,"confidence":90}', verdictSchema)).toEqual({
      valid: true,
      confidence: 90,
    });
    expect(
      parseStructuredJson('Here is the result:\n```JSON\n{"valid":false,"confidence":12}\n```\nThanks', verdictSchema),
    ).toEqual({ valid: false, confidence: 12 });
  });

  it("extracts the outermost object when strings contain braces", () => {
    const schema = z.object({ note: z.string() });
    expect(parseStructuredJson('{"note":"a } b { c"}', schema)).toEqual({ note: "a } b { c" });
  });

  it("throws when there is no JSON object", () => {
    expect(() => parseStructuredJson("no json here", verdictSchema)).toThrow(/no JSON object/);
    expect(() => parseStructuredJson("", verdictSchema)).toThrow(/no JSON object/);
    expect(() => parseStructuredJson("} reversed {", verdictSchema)).toThrow(/no JSON object/);
  });

  it("throws on malformed JSON and on schema mismatch", () => {
    expect(() => parseStructuredJson('{"valid":true,}', verdictSchema)).toThrow();
    expect(() => parseStructuredJson('{"valid":"yes","confidence":1}', verdictSchema)).toThrow();
    expect(() => parseStructuredJson('{"valid":true}', verdictSchema)).toThrow();
  });
});

describe("generateStructured", () => {
  it("requires all three env vars", async () => {
    vi.stubEnv("AI_API_KEY", "");
    await expect(
      generateStructured("p", verdictSchema, new Uint8Array([1]), "image/jpeg"),
    ).rejects.toThrow(/must be configured/);
    setAiEnv();
    vi.stubEnv("AI_API_URL", "");
    await expect(
      generateStructured("p", verdictSchema, new Uint8Array([1]), "image/jpeg"),
    ).rejects.toThrow(/must be configured/);
    setAiEnv();
    vi.stubEnv("AI_MODEL", "");
    await expect(
      generateStructured("p", verdictSchema, new Uint8Array([1]), "image/jpeg"),
    ).rejects.toThrow(/must be configured/);
  });

  it("calls the gateway model with text plus file parts and parses the reply", async () => {
    mocks.generateText.mockResolvedValue({ text: '{"valid":true,"confidence":88}' });
    const out = await generateStructured(
      "check this",
      verdictSchema,
      new Uint8Array([9, 8]),
      "image/webp",
    );
    expect(out).toEqual({ valid: true, confidence: 88 });
    const call = mocks.generateText.mock.calls[0]?.[0] as {
      model: { modelId: string };
      messages: Array<{ role: string; content: unknown[] }>;
    };
    expect(call.model.modelId).toBe("test-model");
    expect(call.messages[0]?.content).toEqual([
      { type: "text", text: "check this" },
      { type: "file", mediaType: "image/webp", data: new Uint8Array([9, 8]) },
    ]);
  });

  it("propagates gateway errors", async () => {
    mocks.generateText.mockRejectedValue(new Error("Forbidden"));
    await expect(
      generateStructured("p", verdictSchema, new Uint8Array([1]), "image/jpeg"),
    ).rejects.toThrow("Forbidden");
  });
});

function setup() {
  const t = setupAuthTest();
  register(t);
  return t;
}

async function seedForAi(
  t: ReturnType<typeof setup>,
  opts: {
    withPayment?: boolean;
    status?: "awaiting_document" | "awaiting_payment_online";
    currentStepIndex?: number;
    withDocument?: boolean;
    withProof?: boolean;
    data?: Record<string, string>;
  } = {},
) {
  return await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { role: "site_admin", preferredLocale: "id" });
    const payment = opts.withPayment === false
      ? undefined
      : {
          feeIDR: 75000,
          onlineEnabled: true,
          offlineEnabled: false,
          accounts: [{ bankName: "BNI", accountNumber: "999", accountHolder: "OSIS" }],
          timeoutSec: 7200,
          aiVerify: true,
          maxAttempts: 2,
          completionMessage: { id: "Selesai" },
        };
    const formId = await ctx.db.insert("forms", {
      slug: "uji-ai",
      title: { id: "Uji AI" },
      status: "active",
      quota: 0,
      steps: [
        {
          id: "s1",
          title: { id: "Data" },
          fields: [{ id: "f1", key: "full_name", label: { id: "Nama" }, type: "text", required: true }],
        },
      ],
      settings: {
        uniqueFieldKeys: [],
        identityFieldKeys: { name: "full_name" },
        stepTimeoutSec: 900,
        documentVerification: {
          title: { id: "ID" },
          aiVerify: true,
          maxAttempts: 3,
          timeoutSec: 3600,
        },
        ...(payment ? { payment } : {}),
      } as never,
      createdBy: userId,
      createdAt: 0,
      updatedAt: 0,
    });
    const docId = opts.withDocument === false
      ? undefined
      : await ctx.storage.store(new Blob(["doc"], { type: "image/jpeg" }));
    const proofId = opts.withProof === false
      ? undefined
      : await ctx.storage.store(new Blob(["proof"], { type: "image/png" }));
    const registrationId = await ctx.db.insert("registrations", {
      formId,
      code: "REG-AI00000001",
      claimTokenHash: "x",
      status: opts.status ?? "awaiting_document",
      currentStepIndex: opts.currentStepIndex ?? 1,
      data: opts.data ?? { full_name: "Budi Santoso", school_origin: "SMPN 1 Bantul" },
      identity: { name: "Budi Santoso" },
      documentStorageId: docId,
      paymentProofStorageId: opts.status === "awaiting_payment_online" ? proofId : undefined,
      paymentMethod: opts.status === "awaiting_payment_online" ? "online" : undefined,
      aiAttempts: { document: 0, payment: 0 },
      createdAt: 0,
      updatedAt: 0,
    });
    return registrationId;
  });
}

async function aiRows(t: ReturnType<typeof setup>, registrationId: Id<"registrations">) {
  return await t.run(async (ctx) =>
    ctx.db.query("aiVerifications").withIndex("by_registration", (q) => q.eq("registrationId", registrationId)).collect(),
  );
}

describe("runStudentIdVerification action", () => {
  it("passing verdict advances to payment with mapped checks and rounded confidence", async () => {
    const t = setup();
    stubFetchOk();
    mocks.generateText.mockResolvedValue({
      text: JSON.stringify({
        valid: true,
        confidence: 96.4,
        name_match: true,
        school_match: true,
        is_physical_card: true,
        detected_name: "Budi Santoso",
        detected_school: "SMPN 1 Bantul",
        issues: [],
      }),
    });
    const registrationId = await seedForAi(t);
    await t.action(internal.ai.verify.runStudentIdVerification, { registrationId });
    const reg = await t.run(async (ctx) => ctx.db.get("registrations", registrationId));
    expect(reg?.status).toBe("awaiting_payment_online");
    const rows = await aiRows(t, registrationId);
    expect(rows[0]).toMatchObject({ status: "passed", confidence: 96, model: "test-model" });
    expect(rows[0]?.checks).toEqual({ name_match: true, school_match: true, is_physical_card: true });
    expect(rows[0]?.detected).toEqual({ name: "Budi Santoso", school: "SMPN 1 Bantul" });
  });

  it("uses the configured identity name even when the name field key is custom", async () => {
    const t = setup();
    stubFetchOk();
    mocks.generateText.mockResolvedValue({
      text: JSON.stringify({
        valid: true,
        confidence: 90,
        name_match: true,
        school_match: true,
        is_physical_card: true,
        detected_name: "Sari Dewi",
        detected_school: null,
        issues: [],
      }),
    });
    const registrationId = await seedForAi(t, {
      data: { nama_lengkap: "Sari Dewi", asal_sekolah: "SMPN 2 Bantul" },
    });
    await t.run(async (ctx) => {
      await ctx.db.patch(registrationId, { identity: { name: "Sari Dewi" } });
    });
    await t.action(internal.ai.verify.runStudentIdVerification, { registrationId });
    const call = mocks.generateText.mock.calls[0]?.[0] as {
      messages: Array<{ content: Array<{ type: string; text?: string }> }>;
    };
    const prompt = call.messages[0]?.content[0]?.text ?? "";
    expect(prompt).toContain('"Sari Dewi"');
    expect(prompt).toContain('"SMPN 2 Bantul"');
    const rows = await aiRows(t, registrationId);
    expect(rows[0]?.status).toBe("passed");
  });

  it("gateway failure records an error row and leaves the registration untouched for humans", async () => {
    const t = setup();
    stubFetchOk();
    mocks.generateText.mockRejectedValue(new Error("Forbidden"));
    const registrationId = await seedForAi(t);
    await t.action(internal.ai.verify.runStudentIdVerification, { registrationId });
    const reg = await t.run(async (ctx) => ctx.db.get("registrations", registrationId));
    expect(reg?.status).toBe("awaiting_document");
    expect(reg?.aiAttempts.document).toBe(0);
    const rows = await aiRows(t, registrationId);
    expect(rows[0]?.status).toBe("error");
    expect(rows[0]?.issues).toEqual(["Forbidden"]);
  });

  it("missing document records an error outcome instead of throwing", async () => {
    const t = setup();
    const registrationId = await seedForAi(t, { withDocument: false });
    await t.action(internal.ai.verify.runStudentIdVerification, { registrationId });
    const rows = await aiRows(t, registrationId);
    expect(rows[0]?.issues[0]).toContain("No document uploaded");
  });

  it("failed storage fetch records an error outcome", async () => {
    const t = setup();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 503,
        headers: { get: () => null },
        arrayBuffer: async () => new ArrayBuffer(0),
      })),
    );
    const registrationId = await seedForAi(t);
    await t.action(internal.ai.verify.runStudentIdVerification, { registrationId });
    const rows = await aiRows(t, registrationId);
    expect(rows[0]?.issues[0]).toContain("File fetch failed (503)");
  });

  it("rate limits repeated verification attempts per registration", async () => {
    const t = setup();
    stubFetchOk();
    mocks.generateText.mockRejectedValue(new Error("down"));
    const registrationId = await seedForAi(t);
    for (let i = 0; i < 3; i++) {
      await t.action(internal.ai.verify.runStudentIdVerification, { registrationId });
    }
    await t.action(internal.ai.verify.runStudentIdVerification, { registrationId });
    const rows = await aiRows(t, registrationId);
    expect(rows).toHaveLength(4);
    expect(rows[3]?.issues[0]).toContain("Rate limited");
  });
});

describe("runPaymentVerification action", () => {
  const paymentVerdict = (valid: boolean) =>
    JSON.stringify({
      valid,
      confidence: 88.6,
      amount_match: valid,
      account_match: valid,
      is_completed_transaction: valid,
      detected_amount: 75000,
      detected_account: "999",
      issues: valid ? [] : ["amount mismatch"],
    });

  it("passing payment verdict verifies with stringified detected amount", async () => {
    const t = setup();
    stubFetchOk();
    mocks.generateText.mockResolvedValue({ text: paymentVerdict(true) });
    const registrationId = await seedForAi(t, { status: "awaiting_payment_online", currentStepIndex: 2 });
    await t.action(internal.ai.verify.runPaymentVerification, { registrationId });
    const reg = await t.run(async (ctx) => ctx.db.get("registrations", registrationId));
    expect(reg?.status).toBe("verified");
    const rows = await aiRows(t, registrationId);
    expect(rows[0]).toMatchObject({ kind: "payment", status: "passed", confidence: 89 });
    expect(rows[0]?.detected.amount).toBe("75000");
  });

  it("failing payment verdict consumes a payment attempt without verifying", async () => {
    const t = setup();
    stubFetchOk();
    mocks.generateText.mockResolvedValue({ text: paymentVerdict(false) });
    const registrationId = await seedForAi(t, { status: "awaiting_payment_online", currentStepIndex: 2 });
    await t.action(internal.ai.verify.runPaymentVerification, { registrationId });
    const reg = await t.run(async (ctx) => ctx.db.get("registrations", registrationId));
    expect(reg?.status).toBe("awaiting_payment_online");
    expect(reg?.aiAttempts.payment).toBe(1);
  });

  it("unconfigured fee records an error outcome", async () => {
    const t = setup();
    const registrationId = await seedForAi(t, {
      withPayment: false,
      status: "awaiting_payment_online",
      currentStepIndex: 2,
    });
    await t.action(internal.ai.verify.runPaymentVerification, { registrationId });
    const rows = await aiRows(t, registrationId);
    expect(rows[0]?.issues[0]).toContain("fee is not configured");
  });
});
