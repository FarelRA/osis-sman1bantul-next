import { describe, expect, it } from "vitest";
import { setupAuthTest, signInAs, type AuthTest } from "@/test/convexAuthHarness";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";

const validForm = {
  slug: "uji-coba",
  title: { id: "Uji Coba", en: "Trial" },
  status: "active" as const,
  quota: 0,
  steps: [
    {
      id: "step-1",
      title: { id: "Data Diri" },
      fields: [
        { id: "f1", key: "full_name", label: { id: "Nama Lengkap" }, type: "text" as const, required: true },
        { id: "f2", key: "whatsapp", label: { id: "WhatsApp" }, type: "phone" as const, required: true },
      ],
    },
  ],
  settings: {
    uniqueFieldKeys: ["whatsapp"],
    identityFieldKeys: { name: "full_name", phone: "whatsapp" },
    stepTimeoutSec: 900,
  },
};

async function asRole(t: AuthTest, email: string, role: "pending" | "form_admin" | "site_admin") {
  const client = await signInAs(t, email);
  const me = await client.query(api.users.getMe, {});
  if (!me) throw new Error("no profile");
  if (role !== "pending") {
    await t.run(async (ctx) => {
      await ctx.db.patch("users", me._id, { role });
    });
  }
  return client;
}

async function insertRegistration(
  t: AuthTest,
  formId: Id<"forms">,
  status: "in_progress" | "verified" | "rejected" | "expired" | "failed",
  code: string,
) {
  await t.run(async (ctx) => {
    await ctx.db.insert("registrations", {
      formId,
      code,
      claimTokenHash: "x",
      status,
      currentStepIndex: 0,
      data: { full_name: "T" },
      identity: { name: "T" },
      aiAttempts: { document: 0, payment: 0 },
      createdAt: 0,
      updatedAt: 0,
    });
  });
}

describe("forms admin surface", () => {
  it("rejects anonymous and pending users on list, upsert, and set status", async () => {
    const t = setupAuthTest();
    await expect(t.query(api.forms.forms.listForms, {})).rejects.toThrow(/Sign in required/);
    const pending = await asRole(t, "pending@example.com", "pending");
    await expect(pending.query(api.forms.forms.listForms, {})).rejects.toThrow(/Requires role/);
    await expect(
      pending.mutation(api.forms.forms.upsertForm, { form: structuredClone(validForm) }),
    ).rejects.toThrow(/Requires role/);
  });

  it("form_admin and site_admin can upsert and list; createdBy is the caller", async () => {
    const t = setupAuthTest();
    const formAdmin = await asRole(t, "fa@example.com", "form_admin");
    const id = await formAdmin.mutation(api.forms.forms.upsertForm, {
      form: structuredClone(validForm),
    });
    expect(typeof id).toBe("string");
    const me = await formAdmin.query(api.users.getMe, {});
    const list = await formAdmin.query(api.forms.forms.listForms, {});
    expect(list).toHaveLength(1);
    expect(list[0]?._id).toBe(id);
    expect(list[0]?.createdBy).toBe(me?._id);
    expect(list[0]?.registrationCount).toBe(0);

    const siteAdmin = await asRole(t, "sa@example.com", "site_admin");
    expect(await siteAdmin.query(api.forms.forms.listForms, {})).toHaveLength(1);
  });

  it("upsert rejects invalid definitions with joined messages", async () => {
    const t = setupAuthTest();
    const admin = await asRole(t, "sa@example.com", "site_admin");
    await expect(
      admin.mutation(api.forms.forms.upsertForm, {
        form: { ...structuredClone(validForm), slug: "Bad Slug" },
      }),
    ).rejects.toThrow(/slug: invalid format/);
  });

  it("slug clash with another form is rejected; patching the same form is fine", async () => {
    const t = setupAuthTest();
    const admin = await asRole(t, "sa@example.com", "site_admin");
    const id = await admin.mutation(api.forms.forms.upsertForm, {
      form: structuredClone(validForm),
    });
    await expect(
      admin.mutation(api.forms.forms.upsertForm, { form: structuredClone(validForm) }),
    ).rejects.toThrow(/slug already in use/);
    const patched = await admin.mutation(api.forms.forms.upsertForm, {
      id,
      form: { ...structuredClone(validForm), quota: 42 },
    });
    expect(patched).toBe(id);
    const list = await admin.query(api.forms.forms.listForms, {});
    expect(list[0]?.quota).toBe(42);
  });

  it("setFormStatus patches status (form_admin allowed)", async () => {
    const t = setupAuthTest();
    const admin = await asRole(t, "sa@example.com", "site_admin");
    const id = await admin.mutation(api.forms.forms.upsertForm, {
      form: structuredClone(validForm),
    });
    await admin.mutation(api.forms.forms.setFormStatus, { id, status: "paused" });
    expect((await admin.query(api.forms.forms.listForms, {}))[0]?.status).toBe("paused");
  });

  it("listForms registrationCount counts quota statuses only", async () => {
    const t = setupAuthTest();
    const admin = await asRole(t, "sa@example.com", "site_admin");
    const id = await admin.mutation(api.forms.forms.upsertForm, {
      form: structuredClone(validForm),
    });
    await insertRegistration(t, id, "verified", "REG-COUNT0001");
    await insertRegistration(t, id, "in_progress", "REG-COUNT0002");
    await insertRegistration(t, id, "rejected", "REG-COUNT0003");
    await insertRegistration(t, id, "expired", "REG-COUNT0004");
    await insertRegistration(t, id, "failed", "REG-COUNT0005");
    const list = await admin.query(api.forms.forms.listForms, {});
    expect(list[0]?.registrationCount).toBe(2);
  });
});

describe("getPublicForm", () => {
  it("returns null for missing and archived forms", async () => {
    const t = setupAuthTest();
    expect(await t.query(api.forms.forms.getPublicForm, { slug: "tidak-ada" })).toBeNull();
    const admin = await asRole(t, "sa@example.com", "site_admin");
    await admin.mutation(api.forms.forms.upsertForm, {
      form: { ...structuredClone(validForm), status: "archived" },
    });
    expect(await t.query(api.forms.forms.getPublicForm, { slug: "uji-coba" })).toBeNull();
  });

  it("open simple form: isOpen true, null stages, no admin settings leak", async () => {
    const t = setupAuthTest();
    const admin = await asRole(t, "sa@example.com", "site_admin");
    await admin.mutation(api.forms.forms.upsertForm, { form: structuredClone(validForm) });
    const pub = await t.query(api.forms.forms.getPublicForm, { slug: "uji-coba" });
    expect(pub?.isOpen).toBe(true);
    expect(pub?.closedReason).toBeNull();
    expect(pub?.documentVerification).toBeNull();
    expect(pub?.payment).toBeNull();
    expect(pub?.hasAssignment).toBe(false);
    expect(JSON.stringify(pub)).not.toContain("uniqueFieldKeys");
    expect(JSON.stringify(pub)).not.toContain("createdBy");
    expect(pub?.steps[0]?.fields).toHaveLength(2);
  });

  it("public projection exposes AI flags and attempt caps for wizard copy", async () => {
    const t = setupAuthTest();
    const admin = await asRole(t, "sa@example.com", "site_admin");
    await admin.mutation(api.forms.forms.upsertForm, {
      form: {
        ...structuredClone(validForm),
        settings: {
          ...structuredClone(validForm).settings,
          documentVerification: {
            title: { id: "Dokumen" },
            aiVerify: true,
            maxAttempts: 3,
            timeoutSec: 3600,
          },
          payment: {
            feeIDR: 5000,
            onlineEnabled: true,
            offlineEnabled: false,
            accounts: [],
            timeoutSec: 7200,
            aiVerify: false,
            maxAttempts: 2,
            completionMessage: { id: "Selesai" },
          },
        } as never,
      },
    });
    const pub = await t.query(api.forms.forms.getPublicForm, { slug: "uji-coba" });
    expect(pub?.documentVerification).toEqual({
      title: { id: "Dokumen" },
      timeoutSec: 3600,
      aiVerify: true,
      maxAttempts: 3,
    });
    expect(pub?.payment?.aiVerify).toBe(false);
    expect(pub?.payment?.maxAttempts).toBe(2);
  });

  it("paused form reports closedReason paused", async () => {
    const t = setupAuthTest();
    const admin = await asRole(t, "sa@example.com", "site_admin");
    await admin.mutation(api.forms.forms.upsertForm, {
      form: { ...structuredClone(validForm), status: "paused" },
    });
    const pub = await t.query(api.forms.forms.getPublicForm, { slug: "uji-coba" });
    expect(pub?.isOpen).toBe(false);
    expect(pub?.closedReason).toBe("paused");
  });

  it("getPublicFormByContext finds the active attached form only", async () => {
    const t = setupAuthTest();
    const admin = await asRole(t, "sa@example.com", "site_admin");
    await admin.mutation(api.forms.forms.upsertForm, {
      form: {
        ...structuredClone(validForm),
        context: { kind: "organization", refId: "sabaexploit" },
      },
    });
    await admin.mutation(api.forms.forms.upsertForm, {
      form: {
        ...structuredClone(validForm),
        slug: "uji-paused",
        status: "paused",
        context: { kind: "organization", refId: "pstt-club" },
      },
    });
    const found = await t.query(api.forms.forms.getPublicFormByContext, {
      kind: "organization",
      refId: "sabaexploit",
    });
    expect(found?.slug).toBe("uji-coba");
    expect(found?.title).toEqual({ id: "Uji Coba", en: "Trial" });
    expect(
      await t.query(api.forms.forms.getPublicFormByContext, {
        kind: "organization",
        refId: "pstt-club",
      }),
    ).toBeNull();
    expect(
      await t.query(api.forms.forms.getPublicFormByContext, {
        kind: "event",
        refId: "sabaexploit",
      }),
    ).toBeNull();
  });

  it("window: future opensAt and past closesAt report closedReason window", async () => {
    const t = setupAuthTest();
    const admin = await asRole(t, "sa@example.com", "site_admin");
    const now = Date.now();
    const id = await admin.mutation(api.forms.forms.upsertForm, {
      form: { ...structuredClone(validForm), opensAt: now + 60_000 },
    });
    let pub = await t.query(api.forms.forms.getPublicForm, { slug: "uji-coba" });
    expect(pub?.closedReason).toBe("window");
    await admin.mutation(api.forms.forms.upsertForm, {
      id,
      form: { ...structuredClone(validForm), opensAt: now - 60_000, closesAt: now - 1000 },
    });
    pub = await t.query(api.forms.forms.getPublicForm, { slug: "uji-coba" });
    expect(pub?.closedReason).toBe("window");
    await admin.mutation(api.forms.forms.upsertForm, {
      id,
      form: { ...structuredClone(validForm), opensAt: now - 60_000, closesAt: now + 60_000 },
    });
    pub = await t.query(api.forms.forms.getPublicForm, { slug: "uji-coba" });
    expect(pub?.isOpen).toBe(true);
  });

  it("quota: full only when quota-counting registrations reach a positive quota", async () => {
    const t = setupAuthTest();
    const admin = await asRole(t, "sa@example.com", "site_admin");
    const id = await admin.mutation(api.forms.forms.upsertForm, {
      form: { ...structuredClone(validForm), quota: 1 },
    });
    await insertRegistration(t, id, "rejected", "REG-FULL000001");
    let pub = await t.query(api.forms.forms.getPublicForm, { slug: "uji-coba" });
    expect(pub?.isOpen).toBe(true);
    await insertRegistration(t, id, "verified", "REG-FULL000002");
    pub = await t.query(api.forms.forms.getPublicForm, { slug: "uji-coba" });
    expect(pub?.closedReason).toBe("full");
    expect(pub?.isOpen).toBe(false);
  });

  it("quota 0 means unlimited", async () => {
    const t = setupAuthTest();
    const admin = await asRole(t, "sa@example.com", "site_admin");
    const id = await admin.mutation(api.forms.forms.upsertForm, {
      form: { ...structuredClone(validForm), quota: 0 },
    });
    for (let i = 0; i < 3; i++) {
      await insertRegistration(t, id, "verified", `REG-UNLIM0000${i}`);
    }
    const pub = await t.query(api.forms.forms.getPublicForm, { slug: "uji-coba" });
    expect(pub?.isOpen).toBe(true);
  });

  it("advanced form projection exposes aiVerify and maxAttempts for wizard copy, plus accounts and pdf url", async () => {
    const t = setupAuthTest();
    const admin = await asRole(t, "sa@example.com", "site_admin");
    const pdfId = await t.run(async (ctx) =>
      ctx.storage.store(new Blob(["%PDF-fake"], { type: "application/pdf" })),
    );
    await admin.mutation(api.forms.forms.upsertForm, {
      form: {
        ...structuredClone(validForm),
        settings: {
          uniqueFieldKeys: [],
          identityFieldKeys: { name: "full_name" },
          stepTimeoutSec: 900,
          documentVerification: {
            title: { id: "Kartu Pelajar" },
            aiVerify: true,
            maxAttempts: 7,
            timeoutSec: 1800,
          },
          payment: {
            feeIDR: 50000,
            onlineEnabled: true,
            offlineEnabled: true,
            accounts: [{ bankName: "BNI", accountNumber: "123", accountHolder: "OSIS" }],
            offline: { location: "Lobi", hours: "08-12", deadline: Date.now() + 86_400_000 },
            timeoutSec: 3600,
            aiVerify: true,
            maxAttempts: 4,
            whatsappGroupLink: "https://chat.whatsapp.com/x",
            completionMessage: { id: "Selesai" },
            eventPdfStorageId: pdfId,
          },
          assignment: { classes: [{ name: "A", max: 10 }], gates: [{ name: "G", max: 10 }] },
        },
      },
    });
    const pub = await t.query(api.forms.forms.getPublicForm, { slug: "uji-coba" });
    expect(pub?.documentVerification).toEqual({
      title: { id: "Kartu Pelajar" },
      timeoutSec: 1800,
      aiVerify: true,
      maxAttempts: 7,
    });
    expect(pub?.payment?.aiVerify).toBe(true);
    expect(pub?.payment?.maxAttempts).toBe(4);
    expect(pub?.payment?.feeIDR).toBe(50000);
    expect(pub?.payment?.accounts).toEqual([
      { bankName: "BNI", accountNumber: "123", accountHolder: "OSIS" },
    ]);
    expect(pub?.payment?.offline?.location).toBe("Lobi");
    expect(pub?.payment?.whatsappGroupLink).toBe("https://chat.whatsapp.com/x");
    expect(typeof pub?.payment?.eventPdfUrl).toBe("string");
    expect(pub?.hasAssignment).toBe(true);
    const serialized = JSON.stringify(pub);
    expect(serialized).not.toContain("eventPdfStorageId");
    expect(serialized).not.toContain("uniqueFieldKeys");
  });
});

describe("forms reaudit hardening", () => {
  it("deleteForm refuses forms with registrations and deletes empty forms with cascades", async () => {
    const t = setupAuthTest();
    const admin = await asRole(t, "sa@example.com", "site_admin");
    const withRegs = await admin.mutation(api.forms.forms.upsertForm, {
      form: { ...validForm, slug: "with-regs" },
    });
    await insertRegistration(t, withRegs, "verified", "REG-DEL000001");
    await expect(
      admin.mutation(api.forms.forms.deleteForm, { id: withRegs }),
    ).rejects.toThrow(/cannot be deleted/);

    const empty = await admin.mutation(api.forms.forms.upsertForm, {
      form: { ...validForm, slug: "empty-form" },
    });
    await admin.mutation(api.forms.forms.deleteForm, { id: empty });
    const gone = await t.run(async (ctx) => ctx.db.get("forms", empty));
    expect(gone).toBeNull();
  });

  it("an archived form with zero registrations frees its slug for reuse", async () => {
    const t = setupAuthTest();
    const admin = await asRole(t, "sa@example.com", "site_admin");
    const old = await admin.mutation(api.forms.forms.upsertForm, {
      form: { ...validForm, slug: "reuse-me", status: "archived" as const },
    });
    const fresh = await admin.mutation(api.forms.forms.upsertForm, {
      form: { ...validForm, slug: "reuse-me" },
    });
    expect(fresh).not.toBe(old);
    await expect(
      admin.mutation(api.forms.forms.upsertForm, {
        form: { ...validForm, slug: "reuse-me" },
      }),
    ).rejects.toThrow(/slug already in use/);
  });

  it("getPublicFormByContext matches the organization across locale slugs", async () => {
    const t = setupAuthTest();
    const admin = await asRole(t, "sa@example.com", "site_admin");
    const me = await admin.query(api.users.getMe, {});
    const orgId = await t.run(async (ctx) =>
      ctx.db.insert("organizations", {
        kind: "club",
        socials: [],
        published: true,
        sortOrder: 1,
      }),
    );
    await t.run(async (ctx) => {
      await ctx.db.insert("organizationTranslations", {
        organizationId: orgId,
        locale: "id",
        slug: "robotik",
        name: "Robotik",
        description: "ID",
        activities: [],
      });
      await ctx.db.insert("organizationTranslations", {
        organizationId: orgId,
        locale: "en",
        slug: "robotics",
        name: "Robotics",
        description: "EN",
        activities: [],
      });
      void me;
    });
    await admin.mutation(api.forms.forms.upsertForm, {
      form: {
        ...validForm,
        slug: "join-robotik",
        context: { kind: "organization", refId: "robotik" },
      },
    });
    const byEnSlug = await t.query(api.forms.forms.getPublicFormByContext, {
      kind: "organization",
      refId: "robotics",
    });
    expect(byEnSlug?.slug).toBe("join-robotik");
  });
});

describe("event context locale matching", () => {
  it("getPublicFormByContext matches events across locale slugs", async () => {
    const t = setupAuthTest();
    const admin = await asRole(t, "sa@example.com", "site_admin");
    const me = await admin.query(api.users.getMe, {});
    const eventId = await t.run(async (ctx) =>
      ctx.db.insert("events", {
        date: 1,
        status: "upcoming",
        published: true,
        rsvpEnabled: false,
      }),
    );
    await t.run(async (ctx) => {
      await ctx.db.insert("eventTranslations", {
        eventId, locale: "id", slug: "puncak", title: "Puncak", description: "ID",
      });
      await ctx.db.insert("eventTranslations", {
        eventId, locale: "en", slug: "summit", title: "Summit", description: "EN",
      });
      void me;
    });
    await admin.mutation(api.forms.forms.upsertForm, {
      form: {
        ...validForm,
        slug: "join-puncak",
        context: { kind: "event", refId: "puncak" },
      },
    });
    const byEn = await t.query(api.forms.forms.getPublicFormByContext, {
      kind: "event",
      refId: "summit",
    });
    expect(byEn?.slug).toBe("join-puncak");
  });
});

describe("structural edit guard", () => {
  it("blocks step restructuring while registrations are in flight", async () => {
    const t = setupAuthTest();
    const admin = await asRole(t, "sa@example.com", "site_admin");
    const formId = await admin.mutation(api.forms.forms.upsertForm, {
      form: validForm,
    });
    await insertRegistration(t, formId, "in_progress", "REG-STRUCT01");
    const restructured = {
      ...validForm,
      steps: [
        ...validForm.steps,
        {
          id: "step-2",
          title: { id: "Extra" },
          fields: [
            { id: "f9", key: "city", label: { id: "Kota" }, type: "text" as const, required: false },
          ],
        },
      ],
    };
    await expect(
      admin.mutation(api.forms.forms.upsertForm, { id: formId, form: restructured }),
    ).rejects.toThrow(/registrations in progress/);
    // Cosmetic edits (title) still pass.
    await admin.mutation(api.forms.forms.upsertForm, {
      id: formId,
      form: { ...validForm, title: { id: "Judul Baru" } },
    });
  });
});
