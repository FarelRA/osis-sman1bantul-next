import { convexTest } from "convex-test";
import { describe, expect, test, vi, afterEach } from "vitest";
import { register } from "@convex-dev/rate-limiter/test";
import { api } from "./_generated/api";
import schema from "./schema";
import type { Id } from "./_generated/dataModel";

const modules = import.meta.glob("./**/*.ts");

function setup() {
  const t = convexTest(schema, modules);
  register(t);
  return t;
}

async function insertForm(
  t: ReturnType<typeof setup>,
  overrides: {
    slug?: string;
    quota?: number;
    steps?: unknown[];
    settings?: Record<string, unknown>;
  } = {},
): Promise<Id<"forms">> {
  const adminId = await t.run(async (ctx) =>
    ctx.db.insert("users", { role: "site_admin", preferredLocale: "id" }),
  );
  const now = Date.now();
  return await t.run(async (ctx) =>
    ctx.db.insert("forms", {
      slug: overrides.slug ?? "pendaftaran-uji",
      title: { id: "Form Uji" },
      status: "active",
      quota: overrides.quota ?? 0,
      steps: (overrides.steps ?? [
        {
          id: "s1",
          title: { id: "Identitas" },
          fields: [
            { id: "f1", key: "full_name", label: { id: "Nama" }, type: "text", required: true },
            { id: "f2", key: "whatsapp", label: { id: "WhatsApp" }, type: "phone", required: true },
          ],
        },
        {
          id: "s2",
          title: { id: "Detail" },
          fields: [
            { id: "f3", key: "school_origin", label: { id: "Asal Sekolah" }, type: "text", required: true },
          ],
        },
      ]) as never,
      settings: (overrides.settings ?? {
        uniqueFieldKeys: ["whatsapp"],
        identityFieldKeys: { name: "full_name", phone: "whatsapp" },
        stepTimeoutSec: 60,
      }) as never,
      createdBy: adminId,
      createdAt: now,
      updatedAt: now,
    }),
  );
}

describe("registration engine (public flow)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  test("simple form: start -> save steps -> verified -> getMine", async () => {
    const t = setup();
    await insertForm(t);
    const started = await t.mutation(api.registrations.public.startRegistration, {
      formSlug: "pendaftaran-uji",
    });
    expect(started.code).toMatch(/^REG-/);

    // Wrong step rejected.
    await expect(
      t.mutation(api.registrations.public.saveStep, {
        code: started.code,
        claimToken: started.claimToken,
        stepIndex: 1,
        values: { school_origin: "SMAN 1 Bantul" },
      }),
    ).rejects.toThrow();

    const step1 = await t.mutation(api.registrations.public.saveStep, {
      code: started.code,
      claimToken: started.claimToken,
      stepIndex: 0,
      values: { full_name: "Budi Santoso", whatsapp: "081234567890" },
    });
    expect(step1.status).toBe("in_progress");
    expect(step1.currentStepIndex).toBe(1);
    expect(step1.expiresAt).not.toBeNull();

    // Bad claim token yields null getMine.
    expect(
      await t.query(api.registrations.public.getMine, {
        code: started.code,
        claimToken: "wrong-token",
      }),
    ).toBeNull();

    const step2 = await t.mutation(api.registrations.public.saveStep, {
      code: started.code,
      claimToken: started.claimToken,
      stepIndex: 1,
      values: { school_origin: "SMAN 1 Bantul" },
    });
    expect(step2.status).toBe("verified");

    const mine = await t.query(api.registrations.public.getMine, {
      code: started.code,
      claimToken: started.claimToken,
    });
    expect(mine?.status).toBe("verified");
    expect(mine?.data.full_name).toBe("Budi Santoso");
    expect(mine?.identity.phone).toBe("6281234567890");

    const status = await t.mutation(api.registrations.public.checkStatus, {
      code: started.code,
    });
    expect(status?.status).toBe("verified");
  });

  test("uniqueness: same WhatsApp cannot register twice", async () => {
    const t = setup();
    await insertForm(t);
    const first = await t.mutation(api.registrations.public.startRegistration, {
      formSlug: "pendaftaran-uji",
    });
    await t.mutation(api.registrations.public.saveStep, {
      code: first.code,
      claimToken: first.claimToken,
      stepIndex: 0,
      values: { full_name: "Satu", whatsapp: "081234567890" },
    });
    const second = await t.mutation(api.registrations.public.startRegistration, {
      formSlug: "pendaftaran-uji",
    });
    await expect(
      t.mutation(api.registrations.public.saveStep, {
        code: second.code,
        claimToken: second.claimToken,
        stepIndex: 0,
        values: { full_name: "Dua", whatsapp: "+62 812-3456-7890" },
      }),
    ).rejects.toThrow();
  });

  test("quota: second start is refused when full", async () => {
    const t = setup();
    await insertForm(t, { quota: 1 });
    const first = await t.mutation(api.registrations.public.startRegistration, {
      formSlug: "pendaftaran-uji",
    });
    // Saving progress is what consumes the single quota slot; an
    // untouched step-0 visit (previous test in publicExpanded) does not.
    await t.mutation(api.registrations.public.saveStep, {
      code: first.code,
      claimToken: first.claimToken,
      stepIndex: 0,
      values: { full_name: "Satu", whatsapp: "081234567890" },
      autosave: true,
    });
    await expect(
      t.mutation(api.registrations.public.startRegistration, {
        formSlug: "pendaftaran-uji",
      }),
    ).rejects.toThrow();
  });

  test("validation errors carry field errors", async () => {
    const t = setup();
    await insertForm(t);
    const started = await t.mutation(api.registrations.public.startRegistration, {
      formSlug: "pendaftaran-uji",
    });
    await expect(
      t.mutation(api.registrations.public.saveStep, {
        code: started.code,
        claimToken: started.claimToken,
        stepIndex: 0,
        values: { full_name: "", whatsapp: "123" },
      }),
    ).rejects.toThrow();
    // Autosave (partial) tolerates missing required fields.
    const auto = await t.mutation(api.registrations.public.saveStep, {
      code: started.code,
      claimToken: started.claimToken,
      stepIndex: 0,
      values: { full_name: "Draft Name" },
      autosave: true,
    });
    expect(auto.currentStepIndex).toBe(0);
  });

  test("expiry: scheduled job expires stale registration", async () => {
    vi.useFakeTimers();
    const t = setup();
    await insertForm(t);
    const started = await t.mutation(api.registrations.public.startRegistration, {
      formSlug: "pendaftaran-uji",
    });
    await t.mutation(api.registrations.public.saveStep, {
      code: started.code,
      claimToken: started.claimToken,
      stepIndex: 0,
      values: { full_name: "Lama", whatsapp: "081234567890" },
    });
    vi.advanceTimersByTime(61_000);
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    const mine = await t.query(api.registrations.public.getMine, {
      code: started.code,
      claimToken: started.claimToken,
    });
    expect(mine?.status).toBe("expired");
  });

  test("restore token rotates the claim token (old claim stops working)", async () => {
    const t = setup();
    await insertForm(t);
    const started = await t.mutation(api.registrations.public.startRegistration, {
      formSlug: "pendaftaran-uji",
    });
    const minted = await t.mutation(api.registrations.public.mintRestoreToken, {
      code: started.code,
      claimToken: started.claimToken,
    });
    const redeemed = await t.mutation(api.registrations.public.redeemRestoreToken, {
      token: minted.token,
    });
    expect(redeemed.code).toBe(started.code);
    expect(
      await t.query(api.registrations.public.getMine, {
        code: started.code,
        claimToken: started.claimToken,
      }),
    ).toBeNull();
    const mine = await t.query(api.registrations.public.getMine, {
      code: started.code,
      claimToken: redeemed.claimToken,
    });
    expect(mine?.code).toBe(started.code);
    // Grace re-redeem: a token redeemed within 5 minutes can be redeemed
    // again (lost-response recovery); it rotates the claim once more, so
    // the first redeemed claim stops working and the newest one wins.
    const redeemedAgain = await t.mutation(api.registrations.public.redeemRestoreToken, {
      token: minted.token,
    });
    expect(redeemedAgain.code).toBe(started.code);
    expect(redeemedAgain.claimToken).not.toBe(redeemed.claimToken);
    expect(
      await t.query(api.registrations.public.getMine, {
        code: started.code,
        claimToken: redeemed.claimToken,
      }),
    ).toBeNull();
    expect(
      await t.query(api.registrations.public.getMine, {
        code: started.code,
        claimToken: redeemedAgain.claimToken,
      }),
    ).not.toBeNull();
  });

  test("advanced form without AI: document -> payment(offline) stages", async () => {
    const t = setup();
    const deadline = Date.now() + 14 * 24 * 60 * 60 * 1000;
    await insertForm(t, {
      slug: "advanced-uji",
      settings: {
        uniqueFieldKeys: [],
        identityFieldKeys: { name: "full_name", phone: "whatsapp" },
        stepTimeoutSec: 900,
        documentVerification: {
          title: { id: "Verifikasi Dokumen" },
          aiVerify: false,
          maxAttempts: 3,
          timeoutSec: 3600,
        },
        payment: {
          feeIDR: 150000,
          onlineEnabled: true,
          offlineEnabled: true,
          accounts: [{ bankName: "BCA", accountNumber: "123", accountHolder: "OSIS" }],
          offline: { location: "Lobi sekolah", hours: "08.00-15.00", deadline },
          timeoutSec: 7200,
          aiVerify: false,
          maxAttempts: 2,
          completionMessage: { id: "Selesai" },
        },
      },
    });
    const started = await t.mutation(api.registrations.public.startRegistration, {
      formSlug: "advanced-uji",
    });
    await t.mutation(api.registrations.public.saveStep, {
      code: started.code,
      claimToken: started.claimToken,
      stepIndex: 0,
      values: { full_name: "Adv User", whatsapp: "081234567890" },
    });
    const step2 = await t.mutation(api.registrations.public.saveStep, {
      code: started.code,
      claimToken: started.claimToken,
      stepIndex: 1,
      values: { school_origin: "SMPN 1 Bantul" },
    });
    expect(step2.status).toBe("awaiting_document");

    // Upload a fake stored file via t.run storage.
    const storageId = await t.run(async (ctx) =>
      ctx.storage.store(new Blob(["fake-id"], { type: "image/jpeg" })),
    );
    await t.mutation(api.registrations.public.registerUploadIntent, {
      code: started.code,
      claimToken: started.claimToken,
      storageId,
    });
    const afterDoc = await t.mutation(api.registrations.public.attachDocument, {
      code: started.code,
      claimToken: started.claimToken,
      storageId,
    });
    expect(afterDoc.status).toBe("awaiting_payment_online");

    const method = await t.mutation(api.registrations.public.savePaymentMethod, {
      code: started.code,
      claimToken: started.claimToken,
      method: "offline",
    });
    expect(method.status).toBe("awaiting_payment_offline");
    expect(method.expiresAt).toBe(deadline);
  });
});
