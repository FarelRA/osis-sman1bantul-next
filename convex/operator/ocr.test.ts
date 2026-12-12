import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ generateText: vi.fn() }));

vi.mock("ai", () => ({ generateText: mocks.generateText }));
vi.mock("@ai-sdk/openai-compatible", () => ({
  createOpenAICompatible: vi.fn(() => (modelId: string) => ({ modelId })),
}));

import { setupAuthTest, signInAsRole, TEST_ADMIN_EMAIL } from "@/test/convexAuthHarness";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";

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
  vi.stubEnv("AI_API_KEY", "test-key");
  vi.stubEnv("AI_API_URL", "https://gateway.example/v1");
  vi.stubEnv("AI_MODEL", "test-model");
  stubFetchOk();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function seeded(t: ReturnType<typeof setupAuthTest>) {
  const admin = await signInAsRole(t, TEST_ADMIN_EMAIL, "site_admin");
  const me = await admin.query(api.users.getMe, {});
  if (!me) throw new Error("no admin");
  const formId = await t.run(async (ctx) =>
    ctx.db.insert("forms", {
      slug: "ocr-form",
      title: { id: "OCR Form" },
      status: "active",
      quota: 0,
      steps: [
        {
          id: "s1",
          title: { id: "Identitas" },
          fields: [
            { id: "f1", key: "full_name", label: { id: "Nama" }, type: "text", required: true },
          ],
        },
      ],
      settings: {
        uniqueFieldKeys: [],
        identityFieldKeys: { name: "full_name" },
        stepTimeoutSec: 900,
      },
      createdBy: me._id as Id<"users">,
      createdAt: 1,
      updatedAt: 1,
    }),
  );
  const op = await signInAsRole(t, "ocr-op@example.com", "operator");
  const opMe = await op.query(api.users.getMe, {});
  await admin.mutation(api.operator.operator.upsertStaff, {
    formId,
    userId: opMe!._id,
    role: "operator",
    allowedActions: ["check_in"],
    allowedLocationIds: [],
  });
  const storageId = await t.run(async (ctx) =>
    ctx.storage.store(new Blob(["card"], { type: "image/jpeg" })),
  );
  return { admin, op, formId, storageId };
}

describe("operator OCR action", () => {
  it("extracts code and student number, then deletes the photo blob", async () => {
    const t = setupAuthTest();
    const { op, formId, storageId } = await seeded(t);
    mocks.generateText.mockResolvedValue({
      text: JSON.stringify({
        text: "KARTU PELAJAR\nNama: Budi Santoso\nNISN: 1234567890\nKode: REG-ABCDEF1234",
      }),
    });
    const out = await op.action(api.operator.ocr.extractIdText, { formId, storageId });
    expect(out.code).toBe("REG-ABCDEF1234");
    expect(out.studentNumber).toBe("1234567890");
    expect(out.text).toContain("Budi Santoso");
    expect(await t.run(async (ctx) => ctx.storage.getUrl(storageId))).toBeNull();
  });

  it("refuses non-staff callers", async () => {
    const t = setupAuthTest();
    const { formId, storageId } = await seeded(t);
    const stranger = await signInAsRole(t, "stranger@example.com", "operator");
    await expect(
      stranger.action(api.operator.ocr.extractIdText, { formId, storageId }),
    ).rejects.toThrow(/Not staff/);
  });

  it("AI failure propagates and still deletes the blob", async () => {
    const t = setupAuthTest();
    const { op, formId, storageId } = await seeded(t);
    mocks.generateText.mockRejectedValue(new Error("Forbidden"));
    await expect(
      op.action(api.operator.ocr.extractIdText, { formId, storageId }),
    ).rejects.toThrow(/Forbidden/);
    expect(await t.run(async (ctx) => ctx.storage.getUrl(storageId))).toBeNull();
  });
});
