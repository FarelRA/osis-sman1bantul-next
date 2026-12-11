import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { registerCore, sessionIdentity } from "@convex-dev/auth/test";
import { registerPassword } from "@convex-dev/auth/components/password/test";
import { registerPasskey } from "@convex-dev/auth/components/passkey/test";
import { registerUsername } from "@convex-dev/auth/components/username/test";
import {
  registerEmail,
  registerResendStub,
  sentEmails,
} from "@convex-dev/auth/components/email/test";
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import type { Id } from "./_generated/dataModel";

const modules = import.meta.glob("./**/*.ts");
const ADMIN_EMAIL = "admin@example.com";

function setup() {
  process.env.ADMIN_EMAIL = ADMIN_EMAIL;
  process.env.ADMIN_NAME = "Site Admin";
  process.env.RESEND_API_KEY = "test_resend_key";
  process.env.SENDER_EMAIL = "noreply@osis.example.com";
  process.env.SITE_URL = "http://localhost:3000";
  process.env.CONVEX_CLOUD_URL =
    process.env.NEXT_PUBLIC_CONVEX_URL ?? "https://example.convex.cloud";
  const t = convexTest(schema, modules);
  registerCore(t);
  registerEmail(t);
  registerPassword(t);
  registerResendStub(t);
  registerPasskey(t);
  registerUsername(t);
  registerRateLimiter(t);
  return t;
}

async function signInAs(t: ReturnType<typeof setup>, email: string) {
  const client = t.withRequestMetadata({
    ip: "127.0.0.1",
    userAgent: "convex-test",
  });
  const signedUp = await client.mutation(api.auth.signUpWithEmailPassword, {
    email,
    password: "correct horse battery staple",
  });
  if (!signedUp.success) throw new Error("signUp failed");
  const emails = await sentEmails(t);
  const last = emails[emails.length - 1];
  const body = `${last?.html ?? ""}\n${last?.text ?? ""}`;
  const match = body.match(/code=([^"&<\s]+)/);
  if (!match) throw new Error("no code in validation email");
  const result = await client.mutation(
    api.auth.completeSignUpWithEmailPassword,
    {
      emailCode: decodeURIComponent(match[1] as string),
      browserSecret: signedUp.browserSecret,
    },
  );
  if (result.status !== "complete") {
    throw new Error(`sign-up completion failed: ${JSON.stringify(result)}`);
  }
  return client.withIdentity(sessionIdentity(result.tokens));
}

async function insertForm(t: ReturnType<typeof setup>, adminId: Id<"users">, opts: { docAi?: boolean } = {}) {
  const now = Date.now();
  return await t.run(async (ctx) =>
    ctx.db.insert("forms", {
      slug: "op-form",
      title: { id: "Op Form" },
      status: "active",
      quota: 0,
      steps: [
        {
          id: "s1",
          title: { id: "Identitas" },
          fields: [
            { id: "f1", key: "full_name", label: { id: "Nama" }, type: "text", required: true },
            { id: "f2", key: "whatsapp", label: { id: "WA" }, type: "phone", required: true },
          ],
        },
      ],
      settings: {
        uniqueFieldKeys: [],
        identityFieldKeys: { name: "full_name", phone: "whatsapp" },
        stepTimeoutSec: 900,
        ...(opts.docAi
          ? {
              documentVerification: {
                title: { id: "Dokumen" },
                aiVerify: true,
                maxAttempts: 2,
                timeoutSec: 3600,
              },
            }
          : {}),
      },
      createdBy: adminId,
      createdAt: now,
      updatedAt: now,
    }),
  );
}

async function insertRegistration(
  t: ReturnType<typeof setup>,
  formId: Id<"forms">,
  opts: { code: string; status: "awaiting_payment_online" | "awaiting_document"; withProof?: boolean; withDocument?: boolean; stepIndex?: number },
) {
  const now = Date.now();
  const storageId = await t.run(async (ctx) =>
    ctx.storage.store(new Blob(["fake"], { type: "image/jpeg" })),
  );
  const id = await t.run(async (ctx) =>
    ctx.db.insert("registrations", {
      formId,
      code: opts.code,
      claimTokenHash: "x",
      status: opts.status,
      currentStepIndex: opts.stepIndex ?? (opts.status === "awaiting_document" ? 1 : 1),
      data: { full_name: "Peserta Uji", whatsapp: "6281234567890" },
      identity: { name: "Peserta Uji", phone: "6281234567890" },
      paymentMethod: opts.status === "awaiting_payment_online" ? "online" : undefined,
      documentStorageId: opts.withDocument ? storageId : undefined,
      paymentProofStorageId: opts.withProof ? storageId : undefined,
      aiAttempts: { document: 0, payment: 0 },
      createdAt: now,
      updatedAt: now,
    }),
  );
  return id;
}

describe("operator console mutations", () => {
  test("staff lifecycle: invite -> assign -> check-in -> payment gated by allowedActions", async () => {
    const t = setup();
    const asAdmin = await signInAs(t, ADMIN_EMAIL);
    await asAdmin.mutation(api.users.claimRole, {});
    const adminMe = await asAdmin.query(api.users.getMe, {});
    const formId = await insertForm(t, adminMe!._id);
    const regId = await insertRegistration(t, formId, {
      code: "REG-OPERATOR1",
      status: "awaiting_payment_online",
      withProof: true,
    });

    // Operator account via invite flow.
    await asAdmin.mutation(api.users.createInvite, {
      email: "op@example.com",
      role: "operator",
    });
    const asOp = await signInAs(t, "op@example.com");
    expect(await asOp.mutation(api.users.claimRole, {})).toBe("operator");
    const opMe = await asOp.query(api.users.getMe, {});

    // Not staff yet: lookup returns null, actions throw.
    expect(
      await asOp.query(api.operator.operator.lookup, {
        formSlug: "op-form",
        code: "REG-OPERATOR1",
      }),
    ).toBeNull();

    // Assign staff WITHOUT payment action.
    await asAdmin.mutation(api.operator.operator.upsertStaff, {
      formId,
      userId: opMe!._id,
      role: "operator",
      allowedActions: ["check_in", "merch", "location"],
      allowedLocationIds: [],
    });

    const found = await asOp.query(api.operator.operator.lookup, {
      formSlug: "op-form",
      code: "REG-OPERATOR1",
    });
    expect(found?.code).toBe("REG-OPERATOR1");
    // Payment proof URL hidden without payment permission.
    expect(found?.paymentProofUrl).toBeNull();
    expect(found?.hasPaymentProof).toBe(true);

    const checked = await asOp.mutation(api.operator.operator.checkIn, {
      registrationId: regId,
    });
    expect(checked.checkedInAt).not.toBeNull();

    // Payment verify refused without the payment action.
    await expect(
      asOp.mutation(api.operator.operator.verifyPaymentManually, {
        registrationId: regId,
      }),
    ).rejects.toThrow();

    // Grant payment, then verify succeeds and status flips to verified.
    await asAdmin.mutation(api.operator.operator.upsertStaff, {
      formId,
      userId: opMe!._id,
      role: "operator",
      allowedActions: ["check_in", "merch", "location", "payment"],
      allowedLocationIds: [],
    });
    const verified = await asOp.mutation(
      api.operator.operator.verifyPaymentManually,
      { registrationId: regId },
    );
    expect(verified.status).toBe("verified");

    const events = await t.run(async (ctx) =>
      ctx.db
        .query("operatorEvents")
        .withIndex("by_registration", (q) => q.eq("registrationId", regId))
        .collect(),
    );
    expect(events.map((e) => e.type).sort()).toEqual([
      "check_in",
      "payment_verified",
    ]);
  });

  test("broadcast requires lead; locations usable by assigned staff", async () => {
    const t = setup();
    const asAdmin = await signInAs(t, ADMIN_EMAIL);
    await asAdmin.mutation(api.users.claimRole, {});
    const adminMe = await asAdmin.query(api.users.getMe, {});
    const formId = await insertForm(t, adminMe!._id);
    const locId = await t.run(async (ctx) =>
      ctx.db.insert("formLocations", { formId, name: "Gerbang 1", sortOrder: 1 }),
    );
    const regId = await insertRegistration(t, formId, {
      code: "REG-OPERATOR2",
      status: "awaiting_payment_online",
    });
    await asAdmin.mutation(api.users.createInvite, {
      email: "lead@example.com",
      role: "operator",
    });
    const asLead = await signInAs(t, "lead@example.com");
    await asLead.mutation(api.users.claimRole, {});
    const leadMe = await asLead.query(api.users.getMe, {});
    await asAdmin.mutation(api.operator.operator.upsertStaff, {
      formId,
      userId: leadMe!._id,
      role: "lead",
      allowedActions: ["check_in"],
      allowedLocationIds: [],
    });

    await asLead.mutation(api.operator.operator.postBroadcast, {
      formId,
      message: "Gate dibuka",
    });
    const broadcasts = await asLead.query(api.operator.operator.listBroadcasts, { formId });
    expect(broadcasts[0]?.message).toBe("Gate dibuka");

    const moved = await asLead.mutation(api.operator.operator.setLocation, {
      registrationId: regId,
      locationId: locId,
    });
    expect(moved.currentLocationName).toBe("Gerbang 1");
  });
});

describe("applyAiResult", () => {
  test("valid document verdict advances to verified (no payment stage)", async () => {
    const t = setup();
    const asAdmin = await signInAs(t, ADMIN_EMAIL);
    await asAdmin.mutation(api.users.claimRole, {});
    const adminMe = await asAdmin.query(api.users.getMe, {});
    const formId = await insertForm(t, adminMe!._id, { docAi: true });
    const regId = await insertRegistration(t, formId, {
      code: "REG-AI0000001",
      status: "awaiting_document",
      withDocument: true,
      stepIndex: 1,
    });
    await t.mutation(internal.registrations.internal.applyAiResult, {
      registrationId: regId,
      kind: "student_id",
      outcome: {
        status: "scored",
        result: {
          valid: true,
          confidence: 95,
          checks: { name_match: true },
          detected: { name: "Peserta Uji" },
          issues: [],
          model: "test-model",
        },
      },
    });
    const reg = await t.run(async (ctx) => ctx.db.get("registrations", regId));
    expect(reg?.status).toBe("verified");
  });

  test("failed verdicts consume attempts then fail; errors never fail the student", async () => {
    const t = setup();
    const asAdmin = await signInAs(t, ADMIN_EMAIL);
    await asAdmin.mutation(api.users.claimRole, {});
    const adminMe = await asAdmin.query(api.users.getMe, {});
    const formId = await insertForm(t, adminMe!._id, { docAi: true });
    const regId = await insertRegistration(t, formId, {
      code: "REG-AI0000002",
      status: "awaiting_document",
      withDocument: true,
      stepIndex: 1,
    });
    const fail = () =>
      t.mutation(internal.registrations.internal.applyAiResult, {
        registrationId: regId,
        kind: "student_id" as const,
        outcome: {
          status: "scored" as const,
          result: {
            valid: false,
            confidence: 20,
            checks: { name_match: false },
            detected: { name: null },
            issues: ["blurry"],
            model: "test-model",
          },
        },
      });
    await fail();
    let reg = await t.run(async (ctx) => ctx.db.get("registrations", regId));
    expect(reg?.status).toBe("awaiting_document");
    expect(reg?.aiAttempts.document).toBe(1);

    // Provider error: no attempt consumed, stays pending for humans.
    await t.mutation(internal.registrations.internal.applyAiResult, {
      registrationId: regId,
      kind: "student_id",
      outcome: { status: "error", message: "gateway down" },
    });
    reg = await t.run(async (ctx) => ctx.db.get("registrations", regId));
    expect(reg?.status).toBe("awaiting_document");
    expect(reg?.aiAttempts.document).toBe(1);

    await fail();
    reg = await t.run(async (ctx) => ctx.db.get("registrations", regId));
    expect(reg?.status).toBe("failed");
  });
});
