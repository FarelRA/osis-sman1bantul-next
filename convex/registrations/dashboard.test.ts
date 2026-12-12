import { register } from "@convex-dev/rate-limiter/test";
import { describe, expect, it } from "vitest";
import { setupAuthTest, signInAsRole, type AuthTest } from "@/test/convexAuthHarness";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";

function setup() {
  const t = setupAuthTest();
  register(t);
  return t;
}

async function seedForm(t: AuthTest) {
  const admin = await signInAsRole(t, "sa@example.com", "site_admin");
  const me = await admin.query(api.users.getMe, {});
  if (!me) throw new Error("no admin");
  const formId = await t.run(async (ctx) =>
    ctx.db.insert("forms", {
      slug: "uji-dashboard",
      title: { id: "Form Uji" },
      status: "active",
      quota: 0,
      steps: [
        {
          id: "s1",
          title: { id: "Data" },
          fields: [
            { id: "f1", key: "full_name", label: { id: "Nama" }, type: "text", required: true },
            { id: "f2", key: "whatsapp", label: { id: "WA" }, type: "phone", required: false },
            { id: "f3", key: "hobi", label: { id: "Hobi" }, type: "checkbox", required: false, options: [{ value: "a", label: { id: "A" } }, { value: "b", label: { id: "B" } }] },
            { id: "f4", key: "berkas", label: { id: "Berkas" }, type: "file", required: false },
          ],
        },
      ],
      settings: {
        uniqueFieldKeys: [],
        identityFieldKeys: { name: "full_name", phone: "whatsapp" },
        stepTimeoutSec: 900,
      },
      createdBy: me._id,
      createdAt: 0,
      updatedAt: 0,
    }),
  );
  return { admin, formId };
}

async function seedReg(
  t: AuthTest,
  formId: Id<"forms">,
  opts: {
    code: string;
    status?: "in_progress" | "awaiting_document" | "awaiting_payment_online" | "verified" | "rejected";
    name?: string;
    phone?: string;
    createdAt?: number;
    data?: Record<string, string | string[]>;
    assignedClass?: string;
    assignedGate?: string;
    paymentMethod?: "online" | "offline";
  },
) {
  return await t.run(async (ctx) => {
    const regId = await ctx.db.insert("registrations", {
      formId,
      code: opts.code,
      claimTokenHash: "x",
      status: opts.status ?? "in_progress",
      currentStepIndex: 0,
      data: opts.data ?? { full_name: opts.name ?? "Budi", whatsapp: opts.phone ?? "628120000000" },
      identity: { name: opts.name ?? "Budi", phone: opts.phone ?? "628120000000" },
      paymentMethod: opts.paymentMethod,
      assignedClass: opts.assignedClass,
      assignedGate: opts.assignedGate,
      aiAttempts: { document: 0, payment: 0 },
      createdAt: opts.createdAt ?? 1000,
      updatedAt: opts.createdAt ?? 1000,
    });
    const values: Array<[string, string]> = [
      ["full_name", (opts.name ?? "Budi").toLowerCase()],
      ["whatsapp", opts.phone ?? "628120000000"],
    ];
    for (const [fieldKey, normalizedValue] of values) {
      await ctx.db.insert("registrationValues", {
        registrationId: regId,
        formId,
        fieldKey,
        normalizedValue,
        displayValue: normalizedValue,
      });
    }
    return regId;
  });
}

const pageOpts = (numItems: number, cursor: string | null = null) => ({
  paginationOpts: { numItems, cursor },
});

describe("registrations dashboard list", () => {
  it("requires form_admin or site_admin", async () => {
    const t = setup();
    const { formId } = await seedForm(t);
    await expect(
      t.query(api.registrations.dashboard.listRegistrations, { formId, ...pageOpts(10) }),
    ).rejects.toThrow(/Sign in required/);
    const pending = await signInAsRole(t, "p@example.com", "pending");
    await expect(
      pending.query(api.registrations.dashboard.listRegistrations, { formId, ...pageOpts(10) }),
    ).rejects.toThrow(/Requires role/);
  });

  it("paginates newest first without search and filters by status", async () => {
    const t = setup();
    const { admin, formId } = await seedForm(t);
    await seedReg(t, formId, { code: "REG-PAGE000001", createdAt: 1000, name: "Satu" });
    await seedReg(t, formId, { code: "REG-PAGE000002", createdAt: 2000, name: "Dua", status: "verified" });
    await seedReg(t, formId, { code: "REG-PAGE000003", createdAt: 3000, name: "Tiga" });

    const page1 = await admin.query(api.registrations.dashboard.listRegistrations, {
      formId,
      ...pageOpts(2),
    });
    expect(page1.page.map((r) => r.code)).toEqual(["REG-PAGE000003", "REG-PAGE000002"]);
    expect(page1.isDone).toBe(false);
    const page2 = await admin.query(api.registrations.dashboard.listRegistrations, {
      formId,
      ...pageOpts(2, page1.continueCursor),
    });
    expect(page2.page.map((r) => r.code)).toEqual(["REG-PAGE000001"]);
    expect(page2.isDone).toBe(true);

    const verified = await admin.query(api.registrations.dashboard.listRegistrations, {
      formId,
      status: "verified",
      ...pageOpts(10),
    });
    expect(verified.page.map((r) => r.code)).toEqual(["REG-PAGE000002"]);
    expect(verified.page[0]?.name).toBe("Dua");
  });

  it("search paginates from the first matching row (no skipped first page)", async () => {
    const t = setup();
    const { admin, formId } = await seedForm(t);
    await seedReg(t, formId, { code: "REG-SRCH000001", createdAt: 1000, name: "Budi Satu" });
    await seedReg(t, formId, { code: "REG-SRCH000002", createdAt: 2000, name: "Budi Dua" });
    await seedReg(t, formId, { code: "REG-SRCH000003", createdAt: 3000, name: "Budi Tiga" });
    await seedReg(t, formId, { code: "REG-SRCH000004", createdAt: 4000, name: "Ani" });

    const page1 = await admin.query(api.registrations.dashboard.listRegistrations, {
      formId,
      search: "budi",
      ...pageOpts(2),
    });
    expect(page1.page.map((r) => r.code)).toEqual(["REG-SRCH000003", "REG-SRCH000002"]);
    expect(page1.isDone).toBe(false);
    const page2 = await admin.query(api.registrations.dashboard.listRegistrations, {
      formId,
      search: "budi",
      ...pageOpts(2, page1.continueCursor),
    });
    expect(page2.page.map((r) => r.code)).toEqual(["REG-SRCH000001"]);
    expect(page2.isDone).toBe(true);
  });

  it("search matches by normalized phone prefix and respects status filter", async () => {
    const t = setup();
    const { admin, formId } = await seedForm(t);
    await seedReg(t, formId, { code: "REG-PHON000001", name: "Satu", phone: "6281234567890", status: "verified" });
    await seedReg(t, formId, { code: "REG-PHON000002", name: "Dua", phone: "6289876543210", status: "in_progress" });
    const byPhone = await admin.query(api.registrations.dashboard.listRegistrations, {
      formId,
      search: "0812",
      ...pageOpts(10),
    });
    expect(byPhone.page.map((r) => r.code)).toEqual(["REG-PHON000001"]);
    const filteredOut = await admin.query(api.registrations.dashboard.listRegistrations, {
      formId,
      search: "0812",
      status: "in_progress",
      ...pageOpts(10),
    });
    expect(filteredOut.page).toEqual([]);
  });

  it("missing form returns an empty done page", async () => {
    const t = setup();
    const { admin, formId } = await seedForm(t);
    await t.run(async (ctx) => {
      await ctx.db.delete("forms", formId);
    });
    const res = await admin.query(api.registrations.dashboard.listRegistrations, {
      formId,
      ...pageOpts(10),
    });
    expect(res).toEqual({ page: [], isDone: true, continueCursor: "" });
  });
});

describe("registrations dashboard detail and review actions", () => {
  it("detail resolves values, file urls, events, and AI rows", async () => {
    const t = setup();
    const { admin, formId } = await seedForm(t);
    const fileId = await t.run(async (ctx) =>
      ctx.storage.store(new Blob(["f"], { type: "image/jpeg" })),
    );
    const regId = await seedReg(t, formId, {
      code: "REG-DETAIL001",
      status: "awaiting_payment_online",
      paymentMethod: "online",
      data: { full_name: "Budi", hobi: ["a", "b"], berkas: fileId as never },
    });
    await t.run(async (ctx) => {
      await ctx.db.insert("registrationEvents", {
        registrationId: regId,
        formId,
        type: "created",
        actorKind: "public",
        createdAt: 1000,
      });
      await ctx.db.insert("aiVerifications", {
        registrationId: regId,
        kind: "student_id",
        status: "passed",
        confidence: 91,
        checks: { name_match: true },
        detected: { name: "Budi" },
        issues: [],
        model: "test-model",
        createdAt: 2000,
      });
    });
    const detail = await admin.query(api.registrations.dashboard.getRegistrationDetail, {
      registrationId: regId,
    });
    expect(detail?.registration.code).toBe("REG-DETAIL001");
    expect(detail?.registration.paymentMethod).toBe("online");
    expect(detail?.formTitle).toEqual({ id: "Form Uji" });
    const hobi = detail?.values.find((v) => v.key === "hobi");
    expect(hobi?.display).toBe("a, b");
    const berkas = detail?.values.find((v) => v.key === "berkas");
    expect(typeof berkas?.fileUrl).toBe("string");
    expect(detail?.events).toHaveLength(1);
    expect(detail?.aiVerifications[0]?.confidence).toBe(91);
  });

  it("detail returns null for missing registration or form", async () => {
    const t = setup();
    const { admin, formId } = await seedForm(t);
    const regId = await seedReg(t, formId, { code: "REG-DETAIL002" });
    await t.run(async (ctx) => {
      await ctx.db.delete("forms", formId);
    });
    expect(
      await admin.query(api.registrations.dashboard.getRegistrationDetail, { registrationId: regId }),
    ).toBeNull();
  });

  it("approve verifies a pending registration and is a no-op on terminal ones", async () => {
    const t = setup();
    const { admin, formId } = await seedForm(t);
    const regId = await seedReg(t, formId, { code: "REG-APPR000001", status: "awaiting_payment_online" });
    expect(
      await admin.mutation(api.registrations.dashboard.approveRegistration, { registrationId: regId }),
    ).toBe("verified");
    const eventsAfterApprove = await t.run(async (ctx) =>
      ctx.db.query("registrationEvents").withIndex("by_registration", (q) => q.eq("registrationId", regId)).collect(),
    );
    expect(eventsAfterApprove.some((e) => e.type === "approved")).toBe(true);
    expect(
      await admin.mutation(api.registrations.dashboard.approveRegistration, { registrationId: regId }),
    ).toBe("verified");
    const eventsAfterSecond = await t.run(async (ctx) =>
      ctx.db.query("registrationEvents").withIndex("by_registration", (q) => q.eq("registrationId", regId)).collect(),
    );
    expect(eventsAfterSecond).toHaveLength(eventsAfterApprove.length);
  });

  it("approve and reject throw for a missing registration", async () => {
    const t = setup();
    const { admin, formId } = await seedForm(t);
    const regId = await seedReg(t, formId, { code: "REG-MISS000001" });
    await t.run(async (ctx) => {
      await ctx.db.delete("registrations", regId);
    });
    await expect(
      admin.mutation(api.registrations.dashboard.approveRegistration, { registrationId: regId }),
    ).rejects.toThrow(/Registration not found/);
    await expect(
      admin.mutation(api.registrations.dashboard.rejectRegistration, { registrationId: regId }),
    ).rejects.toThrow(/Registration not found/);
  });

  it("reject stores the note; verified can be rejected; rejected is terminal for reject", async () => {
    const t = setup();
    const { admin, formId } = await seedForm(t);
    const pendingId = await seedReg(t, formId, { code: "REG-REJ0000001", status: "awaiting_document" });
    expect(
      await admin.mutation(api.registrations.dashboard.rejectRegistration, {
        registrationId: pendingId,
        note: "Dokumen buram",
      }),
    ).toBe("rejected");
    let row = await t.run(async (ctx) => ctx.db.get("registrations", pendingId));
    expect(row?.reviewerNote).toBe("Dokumen buram");
    expect(row?.completedAt).toBeTruthy();

    const verifiedId = await seedReg(t, formId, { code: "REG-REJ0000002", status: "verified" });
    expect(
      await admin.mutation(api.registrations.dashboard.rejectRegistration, { registrationId: verifiedId }),
    ).toBe("rejected");

    expect(
      await admin.mutation(api.registrations.dashboard.rejectRegistration, {
        registrationId: pendingId,
        note: "diubah",
      }),
    ).toBe("rejected");
    row = await t.run(async (ctx) => ctx.db.get("registrations", pendingId));
    expect(row?.reviewerNote).toBe("Dokumen buram");
  });

  it("setAssignment sets and clears class and gate with an audit event", async () => {
    const t = setup();
    const { admin, formId } = await seedForm(t);
    const regId = await seedReg(t, formId, { code: "REG-ASSIGN001", status: "verified" });
    await admin.mutation(api.registrations.dashboard.setAssignment, {
      registrationId: regId,
      assignedClass: "XII-A",
      assignedGate: "Utara",
    });
    let row = await t.run(async (ctx) => ctx.db.get("registrations", regId));
    expect(row?.assignedClass).toBe("XII-A");
    expect(row?.assignedGate).toBe("Utara");
    await admin.mutation(api.registrations.dashboard.setAssignment, {
      registrationId: regId,
      assignedClass: null,
      assignedGate: null,
    });
    row = await t.run(async (ctx) => ctx.db.get("registrations", regId));
    expect(row?.assignedClass).toBeUndefined();
    expect(row?.assignedGate).toBeUndefined();
  });

  it("deleteRegistration is site_admin only and cascades everything", async () => {
    const t = setup();
    const { admin, formId } = await seedForm(t);
    const regId = await seedReg(t, formId, { code: "REG-DEL0000001" });
    await t.run(async (ctx) => {
      await ctx.db.insert("registrationEvents", {
        registrationId: regId,
        formId,
        type: "created",
        actorKind: "public",
        createdAt: 1,
      });
      await ctx.db.insert("aiVerifications", {
        registrationId: regId,
        kind: "payment",
        status: "error",
        confidence: 0,
        checks: {},
        detected: {},
        issues: ["x"],
        model: "error",
        createdAt: 2,
      });
      await ctx.db.insert("restoreTokens", {
        tokenHash: "h1",
        registrationId: regId,
        expiresAt: Date.now() + 1000,
      });
    });
    const formAdmin = await signInAsRole(t, "fa@example.com", "form_admin");
    await expect(
      formAdmin.mutation(api.registrations.dashboard.deleteRegistration, { registrationId: regId }),
    ).rejects.toThrow(/Requires role: site_admin/);

    await admin.mutation(api.registrations.dashboard.deleteRegistration, { registrationId: regId });
    const leftovers = await t.run(async (ctx) => ({
      reg: await ctx.db.get("registrations", regId),
      values: await ctx.db.query("registrationValues").take(5),
      events: await ctx.db.query("registrationEvents").take(5),
      ai: await ctx.db.query("aiVerifications").take(5),
      tokens: await ctx.db.query("restoreTokens").take(5),
    }));
    expect(leftovers.reg).toBeNull();
    expect(leftovers.values).toEqual([]);
    expect(leftovers.events).toEqual([]);
    expect(leftovers.ai).toEqual([]);
    expect(leftovers.tokens).toEqual([]);
    await expect(
      admin.mutation(api.registrations.dashboard.deleteRegistration, { registrationId: regId }),
    ).resolves.toBeNull();
  });

  it("deleteRegistration also deletes document, payment proof, and file field blobs", async () => {
    const t = setup();
    const { admin, formId } = await seedForm(t);
    const blobs = await t.run(async (ctx) => ({
      document: await ctx.storage.store(new Blob(["d"], { type: "image/jpeg" })),
      payment: await ctx.storage.store(new Blob(["p"], { type: "image/jpeg" })),
      field: await ctx.storage.store(new Blob(["f"], { type: "image/jpeg" })),
    }));
    const regId = await seedReg(t, formId, {
      code: "REG-DELBLOB001",
      status: "awaiting_payment_online",
      paymentMethod: "online",
      data: { full_name: "Budi", berkas: blobs.field as never },
    });
    await t.run(async (ctx) => {
      await ctx.db.patch(regId, {
        documentStorageId: blobs.document,
        paymentProofStorageId: blobs.payment,
      });
    });
    await admin.mutation(api.registrations.dashboard.deleteRegistration, { registrationId: regId });
    for (const sid of [blobs.document, blobs.payment, blobs.field]) {
      expect(await t.run(async (ctx) => ctx.storage.getUrl(sid))).toBeNull();
    }
  });

  it("exportRows returns headers and ascending rows with array joining, filters by status", async () => {
    const t = setup();
    const { admin, formId } = await seedForm(t);
    await seedReg(t, formId, {
      code: "REG-EXP0000002",
      createdAt: 2000,
      status: "verified",
      data: { full_name: "Dua", hobi: ["a", "b"] },
    });
    await seedReg(t, formId, {
      code: "REG-EXP0000001",
      createdAt: 1000,
      status: "in_progress",
      data: { full_name: "Satu" },
    });
    const all = await admin.query(api.registrations.dashboard.exportRows, { formId });
    expect(all.headers.slice(0, 6)).toEqual([
      "code",
      "status",
      "created_at",
      "payment_method",
      "assigned_class",
      "assigned_gate",
    ]);
    expect(all.headers).toContain("full_name");
    expect(all.rows.map((r) => r[0])).toEqual(["REG-EXP0000001", "REG-EXP0000002"]);
    const hobiIdx = all.headers.indexOf("hobi");
    expect(all.rows[1]?.[hobiIdx]).toBe("a; b");
    expect(all.rows[0]?.[hobiIdx]).toBe("");

    const verifiedOnly = await admin.query(api.registrations.dashboard.exportRows, {
      formId,
      status: "verified",
    });
    expect(verifiedOnly.rows.map((r) => r[0])).toEqual(["REG-EXP0000002"]);
  });

  it("exportRows on a missing form returns empty headers and rows", async () => {
    const t = setup();
    const { admin, formId } = await seedForm(t);
    await t.run(async (ctx) => {
      await ctx.db.delete("forms", formId);
    });
    expect(await admin.query(api.registrations.dashboard.exportRows, { formId })).toEqual({
      headers: [],
      rows: [],
    });
  });
});

describe("inbox parity pack", () => {
  it("mintShareLink tokens redeem through the public restore flow, capped at five", async () => {
    const t = setup();
    const { admin, formId } = await seedForm(t);
    const regId = await seedReg(t, formId, { code: "REG-SHARE00001" });
    const minted = await admin.mutation(api.registrations.dashboard.mintShareLink, {
      registrationId: regId,
    });
    expect(minted.token.length).toBeGreaterThan(10);
    const redeemed = await t.mutation(api.registrations.public.redeemRestoreToken, {
      token: minted.token,
    });
    expect(redeemed.slug).toBe("uji-dashboard");

    for (let i = 0; i < 5; i++) {
      await admin.mutation(api.registrations.dashboard.mintShareLink, { registrationId: regId });
    }
    await expect(
      admin.mutation(api.registrations.dashboard.mintShareLink, { registrationId: regId }),
    ).rejects.toThrow(/Too many restore links/);
  });

  it("editRegistrationValues updates data and identity, rejects unknown and file fields", async () => {
    const t = setup();
    const { admin, formId } = await seedForm(t);
    const regId = await seedReg(t, formId, { code: "REG-EDIT000001", name: "Budi" });
    await admin.mutation(api.registrations.dashboard.editRegistrationValues, {
      registrationId: regId,
      values: { full_name: "Budi Diperbaiki" },
    });
    const detail = await admin.query(api.registrations.dashboard.getRegistrationDetail, {
      registrationId: regId,
    });
    expect(detail?.registration.identity.name).toBe("Budi Diperbaiki");
    expect(detail?.values.find((v) => v.key === "full_name")?.value).toBe("Budi Diperbaiki");

    await expect(
      admin.mutation(api.registrations.dashboard.editRegistrationValues, {
        registrationId: regId,
        values: { tidak_ada: "x" },
      }),
    ).rejects.toThrow(/Unknown field/);
    await expect(
      admin.mutation(api.registrations.dashboard.editRegistrationValues, {
        registrationId: regId,
        values: { berkas: "some-id" },
      }),
    ).rejects.toThrow(/File field cannot be edited/);
    await expect(
      admin.mutation(api.registrations.dashboard.editRegistrationValues, {
        registrationId: regId,
        values: { full_name: "" },
      }),
    ).rejects.toThrow(/validation failed/);
  });

  it("addRegistration creates validated rows, verified on request", async () => {
    const t = setup();
    const { admin, formId } = await seedForm(t);
    await expect(
      admin.mutation(api.registrations.dashboard.addRegistration, {
        formId,
        values: { whatsapp: "081200000000" },
      }),
    ).rejects.toThrow(/validation failed/);

    const created = await admin.mutation(api.registrations.dashboard.addRegistration, {
      formId,
      values: { full_name: "Manual Input", whatsapp: "081200000001" },
      verified: true,
    });
    expect(created.code).toMatch(/^REG-/);
    const detail = await admin.query(api.registrations.dashboard.getRegistrationDetail, {
      registrationId: created.registrationId,
    });
    expect(detail?.registration.status).toBe("verified");
    expect(detail?.registration.identity.name).toBe("Manual Input");
  });

  it("getInboxStats counts statuses and duplicate identities", async () => {
    const t = setup();
    const { admin, formId } = await seedForm(t);
    await seedReg(t, formId, { code: "REG-STAT000001", phone: "628120000000" });
    await seedReg(t, formId, { code: "REG-STAT000002", phone: "628120000000" });
    await seedReg(t, formId, { code: "REG-STAT000003", phone: "628129999999", status: "rejected" });
    const stats = await admin.query(api.registrations.dashboard.getInboxStats, { formId });
    expect(stats.total).toBe(3);
    expect(stats.byStatus.in_progress).toBe(2);
    expect(stats.byStatus.rejected).toBe(1);
    expect(stats.duplicates).toBe(2);
  });

  it("listRegistrations sorts by name and finds rows by exact code", async () => {
    const t = setup();
    const { admin, formId } = await seedForm(t);
    await seedReg(t, formId, { code: "REG-SORT000001", name: "Zulaikha", phone: "628111111111" });
    await seedReg(t, formId, { code: "REG-SORT000002", name: "Andi", phone: "628122222222" });

    const byName = await admin.query(api.registrations.dashboard.listRegistrations, {
      formId,
      sort: "name",
      ...pageOpts(10),
    });
    expect(byName.page.map((r) => r.name)).toEqual(["Andi", "Zulaikha"]);

    const byCode = await admin.query(api.registrations.dashboard.listRegistrations, {
      formId,
      search: "REG-SORT000001",
      ...pageOpts(10),
    });
    expect(byCode.page.map((r) => r.code)).toEqual(["REG-SORT000001"]);
  });
});

describe("inbox sort modes and add validation", () => {
  it("oldest, status, and class sorts order the scan path", async () => {
    const t = setup();
    const { admin, formId } = await seedForm(t);
    await seedReg(t, formId, { code: "REG-SORT000001", name: "Zulaikha", createdAt: 3000, assignedClass: "XII-B", assignedGate: "Utara" });
    await seedReg(t, formId, { code: "REG-SORT000002", name: "Andi", createdAt: 1000, assignedClass: "XII-A", assignedGate: "Selatan" });
    await seedReg(t, formId, { code: "REG-SORT000003", name: "Budi", createdAt: 2000, status: "verified", assignedClass: "XII-A", assignedGate: "Utara" });

    const oldest = await admin.query(api.registrations.dashboard.listRegistrations, {
      formId,
      sort: "oldest",
      ...pageOpts(10),
    });
    expect(oldest.page.map((r) => r.code)).toEqual(["REG-SORT000002", "REG-SORT000003", "REG-SORT000001"]);

    const byStatus = await admin.query(api.registrations.dashboard.listRegistrations, {
      formId,
      sort: "status",
      ...pageOpts(10),
    });
    expect(byStatus.page[0]?.status).toBe("in_progress");
    expect(byStatus.page.at(-1)?.status).toBe("verified");

    const byClass = await admin.query(api.registrations.dashboard.listRegistrations, {
      formId,
      sort: "class",
      ...pageOpts(10),
    });
    expect(byClass.page.map((r) => r.code)).toEqual(["REG-SORT000002", "REG-SORT000003", "REG-SORT000001"]);
  });

  it("addRegistration rejects file fields and unknown fields", async () => {
    const t = setup();
    const { admin, formId } = await seedForm(t);
    await expect(
      admin.mutation(api.registrations.dashboard.addRegistration, {
        formId,
        values: { full_name: "X", berkas: "some-id" },
      }),
    ).rejects.toThrow(/File field cannot be set/);
    await expect(
      admin.mutation(api.registrations.dashboard.addRegistration, {
        formId,
        values: { full_name: "X", aneh: "y" },
      }),
    ).rejects.toThrow(/Unknown field/);
  });

  it("mintShareLink on a missing registration throws", async () => {
    const t = setup();
    const { admin, formId } = await seedForm(t);
    const regId = await seedReg(t, formId, { code: "REG-SHARE00002" });
    await t.run(async (ctx) => {
      await ctx.db.delete(regId);
    });
    await expect(
      admin.mutation(api.registrations.dashboard.mintShareLink, { registrationId: regId }),
    ).rejects.toThrow(/not found/);
  });
});
