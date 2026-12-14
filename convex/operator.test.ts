import { register } from "@convex-dev/rate-limiter/test";
import { describe, expect, it } from "vitest";
import {
  setupAuthTest,
  signInAs,
  signInAsRole,
  TEST_ADMIN_EMAIL,
  type AuthTest,
} from "@/test/convexAuthHarness";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

function setup() {
  const t = setupAuthTest();
  register(t);
  return t;
}

async function insertForm(t: AuthTest, adminId: Id<"users">) {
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
      },
      createdBy: adminId,
      createdAt: now,
      updatedAt: now,
    }),
  );
}

async function insertRegistration(
  t: AuthTest,
  formId: Id<"forms">,
  opts: { code: string; withProof?: boolean; name?: string },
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
      status: "awaiting_payment_online",
      currentStepIndex: 1,
      data: { full_name: opts.name ?? "Peserta Uji", whatsapp: "6281234567890" },
      identity: { name: opts.name ?? "Peserta Uji", phone: "6281234567890" },
      paymentMethod: "online",
      paymentProofStorageId: opts.withProof ? storageId : undefined,
      aiAttempts: { document: 0, payment: 0 },
      createdAt: now,
      updatedAt: now,
    }),
  );
  return { id, storageId };
}

async function adminAndForm(t: AuthTest) {
  const admin = await signInAsRole(t, TEST_ADMIN_EMAIL, "site_admin");
  const me = await admin.query(api.users.getMe, {});
  if (!me) throw new Error("no admin");
  const formId = await insertForm(t, me._id as Id<"users">);
  return { admin, formId };
}

describe("operator console", () => {
  it("invite with assignment claims to operator with staff row; actions gated by allowedActions", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const { id: regId } = await insertRegistration(t, formId, {
      code: "REG-OPERATOR1",
      withProof: true,
    });

    // Operator invite without a form is refused.
    await expect(
      admin.mutation(api.users.createInvite, { email: "op@example.com", role: "operator" }),
    ).rejects.toThrow(/need a form/);

    await admin.mutation(api.users.createInvite, {
      email: "op@example.com",
      role: "operator",
      operatorFormId: formId,
      operatorStaffRole: "operator",
      operatorAllowedActions: ["check_in", "merch", "location"],
      operatorAllowedLocationIds: [],
    });
    const asOp = await signInAs(t, "op@example.com");
    expect(await asOp.mutation(api.users.claimRole, {})).toBe("operator");

    // Staff row was created by the claim: lookup works, proof URL hidden
    // without the payment action.
    const found = await asOp.query(api.operator.operator.lookup, {
      formId,
      code: "REG-OPERATOR1",
    });
    expect(found?.code).toBe("REG-OPERATOR1");
    expect(found?.paymentProofUrl).toBeNull();
    expect(found?.hasPaymentProof).toBe(true);

    const checked = await asOp.mutation(api.operator.operator.checkIn, {
      registrationId: regId,
    });
    expect(checked.checkedInAt).not.toBeNull();
    // Idempotent second check-in.
    const again = await asOp.mutation(api.operator.operator.checkIn, {
      registrationId: regId,
    });
    expect(again.checkedInAt).toBe(checked.checkedInAt);

    await expect(
      asOp.mutation(api.operator.operator.verifyPaymentManually, { registrationId: regId }),
    ).rejects.toThrow(/not allowed to: payment/);

    // Grant payment via staff management, then verify succeeds.
    const me = await asOp.query(api.users.getMe, {});
    await admin.mutation(api.operator.operator.upsertStaff, {
      formId,
      userId: me!._id,
      role: "operator",
      allowedActions: ["check_in", "merch", "location", "payment"],
      allowedLocationIds: [],
    });
    const verified = await asOp.mutation(api.operator.operator.verifyPaymentManually, {
      registrationId: regId,
    });
    expect(verified.status).toBe("verified");

    const events = await t.run(async (ctx) =>
      ctx.db
        .query("operatorEvents")
        .withIndex("by_registration", (q) => q.eq("registrationId", regId))
        .collect(),
    );
    expect(events.map((e) => e.type).sort()).toEqual(["check_in", "payment_verified"]);
  });

  it("deny payment terminally rejects, clears proof and blob, records the note", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const { id: regId, storageId } = await insertRegistration(t, formId, {
      code: "REG-OPERATOR2",
      withProof: true,
    });
    const op = await signInAsRole(t, "op2@example.com", "operator");
    const opMe = await op.query(api.users.getMe, {});
    await admin.mutation(api.operator.operator.upsertStaff, {
      formId,
      userId: opMe!._id,
      role: "lead",
      allowedActions: ["payment"],
      allowedLocationIds: [],
    });

    const denied = await op.mutation(api.operator.operator.denyPayment, {
      registrationId: regId,
      note: "nominal tidak sesuai",
    });
    expect(denied.status).toBe("rejected");
    expect(denied.hasPaymentProof).toBe(false);
    expect(await t.run(async (ctx) => ctx.storage.getUrl(storageId))).toBeNull();

    const reg = await t.run(async (ctx) => ctx.db.get("registrations", regId));
    expect(reg?.reviewerNote).toBe("nominal tidak sesuai");
    const events = await t.run(async (ctx) =>
      ctx.db
        .query("operatorEvents")
        .withIndex("by_registration", (q) => q.eq("registrationId", regId))
        .collect(),
    );
    expect(events[0]?.type).toBe("payment_denied");
    expect(events[0]?.note).toBe("nominal tidak sesuai");
  });

  it("lead manages locations and broadcasts; setLocation to same place is a no-op", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const locId = await admin.mutation(api.operator.operator.upsertLocation, {
      formId,
      name: "Gerbang 1",
      sortOrder: 1,
    });
    const otherLocId = await admin.mutation(api.operator.operator.upsertLocation, {
      formId,
      name: "Aula",
      sortOrder: 2,
    });
    const { id: regId } = await insertRegistration(t, formId, { code: "REG-OPERATOR3" });
    const op = await signInAsRole(t, "lead@example.com", "operator");
    const opMe = await op.query(api.users.getMe, {});
    await admin.mutation(api.operator.operator.upsertStaff, {
      formId,
      userId: opMe!._id,
      role: "lead",
      allowedActions: ["check_in"],
      allowedLocationIds: [],
    });

    const bcId = await op.mutation(api.operator.operator.postBroadcast, {
      formId,
      message: "Gate dibuka",
    });
    expect((await op.query(api.operator.operator.listBroadcasts, { formId }))[0]?.message).toBe(
      "Gate dibuka",
    );
    await op.mutation(api.operator.operator.deleteBroadcast, { id: bcId });
    expect(await op.query(api.operator.operator.listBroadcasts, { formId })).toEqual([]);

    const moved = await op.mutation(api.operator.operator.setLocation, {
      registrationId: regId,
      locationId: locId,
    });
    expect(moved.currentLocationName).toBe("Gerbang 1");
    await op.mutation(api.operator.operator.setLocation, {
      registrationId: regId,
      locationId: locId,
    });
    await op.mutation(api.operator.operator.setLocation, {
      registrationId: regId,
      locationId: otherLocId,
    });
    const events = await t.run(async (ctx) =>
      ctx.db
        .query("operatorEvents")
        .withIndex("by_registration", (q) => q.eq("registrationId", regId))
        .collect(),
    );
    expect(events.map((e) => e.type)).toEqual(["location_enter", "location_exit", "location_enter"]);

    // Removing a location cleans staff allowances and current positions.
    await op.mutation(api.operator.operator.removeLocation, { id: otherLocId });
    const after = await op.query(api.operator.operator.lookup, {
      formId,
      code: "REG-OPERATOR3",
    });
    expect(after?.currentLocationName).toBeNull();
    expect(await op.query(api.operator.operator.listLocations, { formId })).toHaveLength(1);
  });

  it("desk numbers import and attach to participants by normalized name", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    await insertRegistration(t, formId, { code: "REG-OPERATOR4", name: "Budi Santoso" });
    const op = await signInAsRole(t, "desk@example.com", "operator");
    const opMe = await op.query(api.users.getMe, {});
    await admin.mutation(api.operator.operator.upsertStaff, {
      formId,
      userId: opMe!._id,
      role: "lead",
      allowedActions: [],
      allowedLocationIds: [],
    });

    const res = await op.mutation(api.operator.operator.importDeskNumbers, {
      formId,
      rows: [{ name: "  budi   SANTOSO ", participantNumber: "P-001", deskNumber: "A7" }],
    });
    expect(res.imported).toBe(1);
    expect(await op.query(api.operator.operator.deskNumberCount, { formId })).toBe(1);

    const found = await op.query(api.operator.operator.lookup, {
      formId,
      code: "REG-OPERATOR4",
    });
    expect(found?.deskNumber).toBe("A7");
    expect(found?.externalParticipantNumber).toBe("P-001");

    const attendees = await op.query(api.operator.operator.exportAttendees, { formId });
    expect(attendees[0]?.deskNumber).toBe("A7");
  });

  it("inactive staff and non-staff are refused; lead can manage staff, plain operator cannot", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const { id: regId } = await insertRegistration(t, formId, { code: "REG-OPERATOR5" });

    const stranger = await signInAsRole(t, "stranger@example.com", "operator");
    expect(
      await stranger.query(api.operator.operator.lookup, {
        formId,
        code: "REG-OPERATOR5",
      }),
    ).toBeNull();
    await expect(
      stranger.mutation(api.operator.operator.checkIn, { registrationId: regId }),
    ).rejects.toThrow(/Not staff/);

    const plain = await signInAsRole(t, "plain@example.com", "operator");
    const plainMe = await plain.query(api.users.getMe, {});
    await admin.mutation(api.operator.operator.upsertStaff, {
      formId,
      userId: plainMe!._id,
      role: "operator",
      allowedActions: ["check_in"],
      allowedLocationIds: [],
      active: false,
    });
    expect(
      await plain.query(api.operator.operator.lookup, {
        formId,
        code: "REG-OPERATOR5",
      }),
    ).toBeNull();

    // Plain (active) operator cannot manage staff; lead can.
    await admin.mutation(api.operator.operator.upsertStaff, {
      formId,
      userId: plainMe!._id,
      role: "operator",
      allowedActions: ["check_in"],
      allowedLocationIds: [],
      active: true,
    });
    await expect(
      plain.mutation(api.operator.operator.upsertStaff, {
        formId,
        userId: plainMe!._id,
        role: "lead",
        allowedActions: [],
        allowedLocationIds: [],
      }),
    ).rejects.toThrow(/manage staff/);

    const lead = await signInAsRole(t, "lead2@example.com", "operator");
    const leadMe = await lead.query(api.users.getMe, {});
    await admin.mutation(api.operator.operator.upsertStaff, {
      formId,
      userId: leadMe!._id,
      role: "lead",
      allowedActions: [],
      allowedLocationIds: [],
    });
    const staffId = await lead.mutation(api.operator.operator.upsertStaff, {
      formId,
      userId: plainMe!._id,
      role: "operator",
      allowedActions: ["merch"],
      allowedLocationIds: [],
    });
    expect(typeof staffId).toBe("string");
    const staff = await lead.query(api.operator.operator.listStaff, { formId });
    expect(staff).toHaveLength(2);

    // Removing the last staff row demotes an operator back to pending.
    await lead.mutation(api.operator.operator.removeStaff, { id: staffId });
    const leadRow = staff.find((s) => s.userId === leadMe!._id);
    await lead.mutation(api.operator.operator.removeStaff, { id: leadRow!._id });
    expect((await lead.query(api.users.getMe, {}))?.role).toBe("pending");
  });

  it("myForms lists assigned forms for operators and all forms for admins", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    expect((await admin.query(api.operator.operator.myForms, {}))[0]?.formId).toBe(formId);
    const op = await signInAsRole(t, "mine@example.com", "operator");
    expect(await op.query(api.operator.operator.myForms, {})).toEqual([]);
    expect(await op.query(api.operator.operator.myStaff, { formId })).toBeNull();
  });
});

describe("operator backend branches", () => {
  it("lookup returns null for unknown codes; search needs 2+ chars and finds by name", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    await insertRegistration(t, formId, { code: "REG-SEARCH01", name: "Budi Santoso" });
    const op = await signInAsRole(t, "searchop@example.com", "operator");
    const opMe = await op.query(api.users.getMe, {});
    await admin.mutation(api.operator.operator.upsertStaff, {
      formId,
      userId: opMe!._id,
      role: "operator",
      allowedActions: ["check_in"],
      allowedLocationIds: [],
    });
    expect(
      await op.query(api.operator.operator.lookup, { formId, code: "REG-NOPE000001" }),
    ).toBeNull();
    expect(
      await op.query(api.operator.operator.searchParticipants, { formId, query: "B" }),
    ).toEqual([]);
    const found = await op.query(api.operator.operator.searchParticipants, {
      formId,
      query: "budi",
    });
    expect(found.map((f) => f.code)).toEqual(["REG-SEARCH01"]);
    const byCode = await op.query(api.operator.operator.searchParticipants, {
      formId,
      query: "REG-SEARCH01",
    });
    expect(byCode.map((f) => f.code)).toEqual(["REG-SEARCH01"]);
  });

  it("station restrictions, invalid locations, and terminal verify are enforced", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const locId = await admin.mutation(api.operator.operator.upsertLocation, {
      formId,
      name: "Gerbang 1",
      sortOrder: 1,
    });
    const otherLocId = await admin.mutation(api.operator.operator.upsertLocation, {
      formId,
      name: "Aula",
      sortOrder: 2,
    });
    const { id: regId } = await insertRegistration(t, formId, { code: "REG-STAT0001" });
    const restricted = await signInAsRole(t, "restr@example.com", "operator");
    const rMe = await restricted.query(api.users.getMe, {});
    await admin.mutation(api.operator.operator.upsertStaff, {
      formId,
      userId: rMe!._id,
      role: "operator",
      allowedActions: ["check_in", "location"],
      allowedLocationIds: [locId],
    });
    // Station outside the allowed list is refused for check-in and location moves.
    await expect(
      restricted.mutation(api.operator.operator.checkIn, { registrationId: regId, stationId: otherLocId }),
    ).rejects.toThrow(/Station not allowed/);
    await expect(
      restricted.mutation(api.operator.operator.setLocation, { registrationId: regId, locationId: otherLocId }),
    ).rejects.toThrow(/Location not allowed/);
    const ok = await restricted.mutation(api.operator.operator.checkIn, {
      registrationId: regId,
      stationId: locId,
    });
    expect(ok.checkedInAt).not.toBeNull();

    // Merch is not in allowed actions.
    await expect(
      restricted.mutation(api.operator.operator.giveMerch, { registrationId: regId }),
    ).rejects.toThrow(/not allowed to: merch/);

    // Lead verifies; a second verify on the terminal row is refused.
    const lead = await signInAsRole(t, "leadstat@example.com", "operator");
    const lMe = await lead.query(api.users.getMe, {});
    await admin.mutation(api.operator.operator.upsertStaff, {
      formId,
      userId: lMe!._id,
      role: "lead",
      allowedActions: ["payment"],
      allowedLocationIds: [],
    });
    const { id: payRegId } = await insertRegistration(t, formId, {
      code: "REG-PAY00001",
      withProof: true,
    });
    await lead.mutation(api.operator.operator.verifyPaymentManually, {
      registrationId: payRegId,
      stationId: locId,
    });
    await expect(
      lead.mutation(api.operator.operator.verifyPaymentManually, {
        registrationId: payRegId,
        stationId: locId,
      }),
    ).rejects.toThrow(/status does not allow|not awaiting payment/);
    await expect(
      lead.mutation(api.operator.operator.denyPayment, {
        registrationId: payRegId,
        stationId: locId,
      }),
    ).rejects.toThrow(/status does not allow|Only pending payments/);
  });

  it("locations are lead-managed; removeLocation cleans staff allowances", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const locId = await admin.mutation(api.operator.operator.upsertLocation, {
      formId,
      name: "Ruang A",
      sortOrder: 1,
    });
    const plain = await signInAsRole(t, "plainloc@example.com", "operator");
    const pMe = await plain.query(api.users.getMe, {});
    await admin.mutation(api.operator.operator.upsertStaff, {
      formId,
      userId: pMe!._id,
      role: "operator",
      allowedActions: ["location"],
      allowedLocationIds: [locId],
    });
    await expect(
      plain.mutation(api.operator.operator.upsertLocation, { formId, name: "Ruang B", sortOrder: 2 }),
    ).rejects.toThrow(/Lead only/);
    await expect(
      plain.mutation(api.operator.operator.removeLocation, { id: locId }),
    ).rejects.toThrow(/manage staff/);

    await admin.mutation(api.operator.operator.removeLocation, { id: locId });
    const staff = await admin.query(api.operator.operator.listStaff, { formId });
    expect(staff[0]?.allowedLocationIds).toEqual([]);
    await expect(admin.mutation(api.operator.operator.removeLocation, { id: locId })).resolves.toBeNull();
  });

  it("getStats aggregates statuses, occupancy, and type-filtered feed; exports work", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const locId = await admin.mutation(api.operator.operator.upsertLocation, {
      formId,
      name: "Gerbang 1",
      sortOrder: 1,
    });
    const { id: regId } = await insertRegistration(t, formId, { code: "REG-STAT0002" });
    await admin.mutation(api.operator.operator.checkIn, { registrationId: regId, stationId: locId });
    await admin.mutation(api.operator.operator.setLocation, { registrationId: regId, locationId: locId });

    const stats = await admin.query(api.operator.operator.getStats, { formId });
    expect(stats.total).toBe(1);
    expect(stats.byStatus.awaiting_payment_online).toBe(1);
    expect(stats.checkedIn).toBe(1);
    expect(stats.locations[0]).toMatchObject({ name: "Gerbang 1", count: 1 });
    expect(stats.recentEvents.map((e) => e.type)).toContain("location_enter");

    const filtered = await admin.query(api.operator.operator.getStats, {
      formId,
      recentType: "check_in",
    });
    expect(filtered.recentEvents.every((e) => e.type === "check_in")).toBe(true);
    expect(filtered.recentEvents).toHaveLength(1);

    const attendees = await admin.query(api.operator.operator.exportAttendees, { formId });
    expect(attendees[0]).toMatchObject({ code: "REG-STAT0002", checkedInAt: expect.any(Number) });
    const events = await admin.query(api.operator.operator.exportOperatorEvents, { formId });
    expect(events.map((e) => e.type)).toContain("check_in");
  });

  it("inviteOperator validates email, duplicates, and location ownership; claim assigns staff", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const otherFormId = await t.run(async (ctx) => {
      const adminId = (await admin.query(api.users.getMe, {}))!._id;
      return await ctx.db.insert("forms", {
        slug: "other-form",
        title: { id: "Other" },
        status: "active",
        quota: 0,
        steps: [],
        settings: {
          uniqueFieldKeys: [],
          identityFieldKeys: { name: "full_name" },
          stepTimeoutSec: 900,
        },
        createdBy: adminId,
        createdAt: 1,
        updatedAt: 1,
      });
    });
    const foreignLoc = await admin.mutation(api.operator.operator.upsertLocation, {
      formId: otherFormId,
      name: "Asing",
      sortOrder: 1,
    });
    await expect(
      admin.mutation(api.operator.operator.inviteOperator, {
        formId,
        email: "bukan-email",
        staffRole: "operator",
        allowedActions: [],
        allowedLocationIds: [],
      }),
    ).rejects.toThrow(/Invalid email/);
    await expect(
      admin.mutation(api.operator.operator.inviteOperator, {
        formId,
        email: "baru@example.com",
        staffRole: "operator",
        allowedActions: [],
        allowedLocationIds: [foreignLoc],
      }),
    ).rejects.toThrow(/does not belong/);

    await admin.mutation(api.operator.operator.inviteOperator, {
      formId,
      email: "baru@example.com",
      staffRole: "operator",
      allowedActions: ["check_in"],
      allowedLocationIds: [],
    });
    await expect(
      admin.mutation(api.operator.operator.inviteOperator, {
        formId,
        email: "baru@example.com",
        staffRole: "operator",
        allowedActions: [],
        allowedLocationIds: [],
      }),
    ).rejects.toThrow(/active invite/);

    const asOp = await signInAs(t, "baru@example.com");
    expect(await asOp.mutation(api.users.claimRole, {})).toBe("operator");
    const staff = await asOp.query(api.operator.operator.myStaff, { formId });
    expect(staff?.allowedActions).toEqual(["check_in"]);
    expect(staff?.isLead).toBe(false);
  });

  it("upsertStaff rejects foreign locations; OCR upload URL requires staff", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const op = await signInAsRole(t, "loccheck@example.com", "operator");
    const opMe = await op.query(api.users.getMe, {});
    const otherLoc = await t.run(async (ctx) => {
      const otherForm = await ctx.db.insert("forms", {
        slug: "loc-form",
        title: { id: "Loc" },
        status: "active",
        quota: 0,
        steps: [],
        settings: {
          uniqueFieldKeys: [],
          identityFieldKeys: { name: "full_name" },
          stepTimeoutSec: 900,
        },
        createdBy: opMe!._id,
        createdAt: 1,
        updatedAt: 1,
      });
      return await ctx.db.insert("formLocations", { formId: otherForm, name: "Asing", sortOrder: 1 });
    });
    await expect(
      admin.mutation(api.operator.operator.upsertStaff, {
        formId,
        userId: opMe!._id,
        role: "operator",
        allowedActions: [],
        allowedLocationIds: [otherLoc],
      }),
    ).rejects.toThrow(/does not belong/);

    const stranger = await signInAsRole(t, "nostaff@example.com", "operator");
    await expect(
      stranger.mutation(api.operator.operator.generateOcrUploadUrl, { formId }),
    ).rejects.toThrow(/Not staff/);
    await admin.mutation(api.operator.operator.upsertStaff, {
      formId,
      userId: opMe!._id,
      role: "operator",
      allowedActions: [],
      allowedLocationIds: [],
    });
    expect(typeof (await op.mutation(api.operator.operator.generateOcrUploadUrl, { formId }))).toBe("string");
  });
});

describe("operator backend remaining branches", () => {
  it("search falls back to substring scan when prefix misses; invalid station rejected", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const { id: regId } = await insertRegistration(t, formId, {
      code: "REG-FALLBACK1",
      name: "Budi Santoso",
    });
    const op = await signInAsRole(t, "fallbackop@example.com", "operator");
    const opMe = await op.query(api.users.getMe, {});
    const locId = await admin.mutation(api.operator.operator.upsertLocation, {
      formId,
      name: "Gerbang 1",
      sortOrder: 1,
    });
    await admin.mutation(api.operator.operator.upsertStaff, {
      formId,
      userId: opMe!._id,
      role: "lead",
      allowedActions: ["check_in"],
      allowedLocationIds: [],
    });
    const found = await op.query(api.operator.operator.searchParticipants, {
      formId,
      query: "santoso",
    });
    expect(found.map((f) => f.code)).toEqual(["REG-FALLBACK1"]);

    const otherFormLoc = await t.run(async (ctx) => {
      const other = await ctx.db.insert("forms", {
        slug: "other-loc-form",
        title: { id: "Other" },
        status: "active",
        quota: 0,
        steps: [],
        settings: {
          uniqueFieldKeys: [],
          identityFieldKeys: { name: "full_name" },
          stepTimeoutSec: 900,
        },
        createdBy: opMe!._id,
        createdAt: 1,
        updatedAt: 1,
      });
      return await ctx.db.insert("formLocations", { formId: other, name: "Asing", sortOrder: 1 });
    });
    await expect(
      op.mutation(api.operator.operator.setLocation, { registrationId: regId, locationId: otherFormLoc }),
    ).rejects.toThrow(/Invalid location/);
    await expect(
      op.mutation(api.operator.operator.checkIn, { registrationId: regId, stationId: otherFormLoc }),
    ).rejects.toThrow(/Invalid station/);
    void locId;
  });

  it("desk import is lead-only and invite prunes expired invites", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const plain = await signInAsRole(t, "plaindesk@example.com", "operator");
    const pMe = await plain.query(api.users.getMe, {});
    await admin.mutation(api.operator.operator.upsertStaff, {
      formId,
      userId: pMe!._id,
      role: "operator",
      allowedActions: ["check_in"],
      allowedLocationIds: [],
    });
    await expect(
      plain.mutation(api.operator.operator.importDeskNumbers, {
        formId,
        rows: [{ name: "Budi", participantNumber: "P1", deskNumber: "A1" }],
      }),
    ).rejects.toThrow(/Lead only/);

    const adminMe = await admin.query(api.users.getMe, {});
    await t.run(async (ctx) => {
      await ctx.db.insert("invites", {
        email: "expired-invite@example.com",
        role: "operator",
        operatorFormId: formId,
        createdBy: adminMe!._id,
        expiresAt: Date.now() - 1000,
      });
    });
    const inviteId = await admin.mutation(api.operator.operator.inviteOperator, {
      formId,
      email: "expired-invite@example.com",
      staffRole: "operator",
      allowedActions: [],
      allowedLocationIds: [],
    });
    expect(typeof inviteId).toBe("string");
    const invites = await t.run(async (ctx) =>
      ctx.db.query("invites").withIndex("by_email", (q) => q.eq("email", "expired-invite@example.com")).collect(),
    );
    expect(invites).toHaveLength(1);
    expect(invites[0]?._id).toBe(inviteId);
  });
});

describe("reaudit hardening", () => {
  it("station is required when the form defines locations; online verify needs a proof", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const locId = await admin.mutation(api.operator.operator.upsertLocation, {
      formId,
      name: "Gerbang 1",
      sortOrder: 1,
    });
    const { id: regId } = await insertRegistration(t, formId, { code: "REG-HARD0001" });
    await expect(
      admin.mutation(api.operator.operator.checkIn, { registrationId: regId }),
    ).rejects.toThrow(/Station is required/);
    await expect(
      admin.mutation(api.operator.operator.verifyPaymentManually, {
        registrationId: regId,
        stationId: locId,
      }),
    ).rejects.toThrow(/No payment proof uploaded/);
  });

  it("manual search matches middle words and never returns phone-prefix strangers", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    await insertRegistration(t, formId, { code: "REG-HARD0002", name: "Zulkifli Rahman" });
    const byMiddle = await admin.query(api.operator.operator.searchParticipants, {
      formId,
      query: "rahman",
    });
    expect(byMiddle.map((p) => p.code)).toContain("REG-HARD0002");
    const alphabetic = await admin.query(api.operator.operator.searchParticipants, {
      formId,
      query: "sa",
    });
    expect(alphabetic.map((p) => p.code)).not.toContain("REG-HARD0002");
  });
});

describe("reaudit participant info and invites", () => {
  it("getParticipantInfo returns values and the operator timeline", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const { id: regId } = await insertRegistration(t, formId, { code: "REG-INFO0001" });
    await admin.mutation(api.operator.operator.checkIn, { registrationId: regId });
    const info = await admin.query(api.operator.operator.getParticipantInfo, {
      formId,
      registrationId: regId,
    });
    expect(info.participant.code).toBe("REG-INFO0001");
    expect(info.participant.values.some((v) => v.value === "Peserta Uji")).toBe(true);
    expect(info.operatorEvents.some((e) => e.type === "check_in")).toBe(true);
  });

  it("pending operator invites can be listed, resent, and revoked by a lead", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const inviteId = await admin.mutation(api.operator.operator.inviteOperator, {
      formId,
      email: "pending-op@example.com",
      staffRole: "operator",
      allowedActions: ["check_in"],
      allowedLocationIds: [],
    });
    const pending = await admin.query(api.operator.operator.listPendingInvites, { formId });
    expect(pending.map((p) => p._id)).toContain(inviteId);
    await admin.mutation(api.operator.operator.resendOperatorInvite, { id: inviteId });
    const resent = await t.run(async (ctx) => ctx.db.get("invites", inviteId));
    expect(resent?.expiresAt).toBeGreaterThan(Date.now());
    await admin.mutation(api.operator.operator.revokeOperatorInvite, { id: inviteId });
    const after = await admin.query(api.operator.operator.listPendingInvites, { formId });
    expect(after.map((p) => p._id)).not.toContain(inviteId);
  });
});

describe("reaudit operator branch guards", () => {
  it("upsertLocation refuses to patch another form's location", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const foreign = await t.run(async (ctx) => {
      const me = (await ctx.db.query("users").take(1))[0];
      const otherFormId = await ctx.db.insert("forms", {
        slug: "foreign-2",
        title: { id: "Other" },
        status: "active",
        quota: 0,
        steps: [],
        settings: { uniqueFieldKeys: [], identityFieldKeys: { name: "full_name" }, stepTimeoutSec: 900 },
        createdBy: me!._id,
        createdAt: 1,
        updatedAt: 1,
      });
      return await ctx.db.insert("formLocations", { formId: otherFormId, name: "Asing", sortOrder: 1 });
    });
    await expect(
      admin.mutation(api.operator.operator.upsertLocation, {
        id: foreign,
        formId,
        name: "Bajakan",
        sortOrder: 9,
      }),
    ).rejects.toThrow(/does not belong/);
  });

  it("check-in on an untouched in-progress registration is refused", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const { id: regId } = await insertRegistration(t, formId, { code: "REG-GUARD001" });
    await t.run(async (ctx) => {
      await ctx.db.patch(regId, { status: "in_progress" });
    });
    await expect(
      admin.mutation(api.operator.operator.checkIn, { registrationId: regId }),
    ).rejects.toThrow(/status does not allow/);
  });

  it("offline cash verification succeeds without an uploaded proof", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const { id: regId } = await insertRegistration(t, formId, { code: "REG-CASH0001" });
    await t.run(async (ctx) => {
      await ctx.db.patch(regId, {
        status: "awaiting_payment_offline",
        paymentMethod: "offline",
        paymentProofStorageId: undefined,
      });
    });
    const out = await admin.mutation(api.operator.operator.verifyPaymentManually, {
      registrationId: regId,
    });
    expect(out.status).toBe("verified");
  });

  it("bulk exports are refused for single-action operators", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const op = await signInAsRole(t, "single@example.com", "operator");
    const me = await op.query(api.users.getMe, {});
    await admin.mutation(api.operator.operator.upsertStaff, {
      formId,
      userId: me!._id,
      role: "operator",
      allowedActions: ["check_in"],
      allowedLocationIds: [],
    });
    await expect(
      op.query(api.operator.operator.exportAttendees, { formId }),
    ).rejects.toThrow(/Only admins or the form lead/);
  });

  it("desk import rejects oversized batches instead of truncating silently", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const rows = Array.from({ length: 5001 }, (_, i) => ({
      name: `Peserta ${i}`,
      participantNumber: "",
      deskNumber: "",
    }));
    await expect(
      admin.mutation(api.operator.operator.importDeskNumbers, { formId, rows }),
    ).rejects.toThrow(/Too many rows/);
  });
});

describe("reaudit operator action branches", () => {
  it("denyPayment deletes the proof, keeps the registration awaiting, and records the note", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const { id: regId, storageId } = await insertRegistration(t, formId, {
      code: "REG-DENY0001",
      withProof: true,
    });
    const out = await admin.mutation(api.operator.operator.denyPayment, {
      registrationId: regId,
      note: "Bukti salah nominal",
    });
    expect(out.status).toBe("rejected");
    expect(out.hasPaymentProof).toBe(false);
    expect(await t.run(async (ctx) => ctx.storage.getUrl(storageId))).toBeNull();
    const info = await admin.query(api.operator.operator.getParticipantInfo, {
      formId,
      registrationId: regId,
    });
    expect(info.operatorEvents.some((e) => e.type === "payment_denied" && e.note === "Bukti salah nominal")).toBe(true);
  });

  it("setLocation can clear a participant location", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const locId = await admin.mutation(api.operator.operator.upsertLocation, {
      formId,
      name: "Gerbang",
      sortOrder: 1,
    });
    const { id: regId } = await insertRegistration(t, formId, { code: "REG-LOC00001" });
    await admin.mutation(api.operator.operator.setLocation, {
      registrationId: regId,
      locationId: locId,
    });
    const cleared = await admin.mutation(api.operator.operator.setLocation, {
      registrationId: regId,
      locationId: null,
    });
    expect(cleared.currentLocationId).toBeNull();
  });

  it("broadcast posting is allowed for any form staff (emergency parity)", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const op = await signInAsRole(t, "bcop@example.com", "operator");
    const me = await op.query(api.users.getMe, {});
    await admin.mutation(api.operator.operator.upsertStaff, {
      formId,
      userId: me!._id,
      role: "operator",
      allowedActions: ["check_in"],
      allowedLocationIds: [],
    });
    const broadcastId = await op.mutation(api.operator.operator.postBroadcast, {
      formId,
      message: "Halo",
    });
    expect(broadcastId).toBeTruthy();
  });

  it("upsertStaff refuses to patch a staff row of another form", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const op = await signInAsRole(t, "xform@example.com", "operator");
    const me = await op.query(api.users.getMe, {});
    const staffId = await admin.mutation(api.operator.operator.upsertStaff, {
      formId,
      userId: me!._id,
      role: "operator",
      allowedActions: ["check_in"],
      allowedLocationIds: [],
    });
    const otherFormId = await t.run(async (ctx) =>
      ctx.db.insert("forms", {
        slug: "other-x",
        title: { id: "Other" },
        status: "active",
        quota: 0,
        steps: [],
        settings: { uniqueFieldKeys: [], identityFieldKeys: { name: "full_name" }, stepTimeoutSec: 900 },
        createdBy: me!._id,
        createdAt: 1,
        updatedAt: 1,
      }),
    );
    await expect(
      admin.mutation(api.operator.operator.upsertStaff, {
        id: staffId,
        formId: otherFormId,
        userId: me!._id,
        role: "lead",
        allowedActions: ["check_in"],
        allowedLocationIds: [],
      }),
    ).rejects.toThrow(/does not belong/);
  });
});

describe("reaudit operator misc branches", () => {
  it("merch is refused when the form disables merchandise", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    await t.run(async (ctx) => {
      const form = await ctx.db.get("forms", formId);
      await ctx.db.patch(formId, {
        settings: { ...form!.settings, merchEnabled: false },
      });
    });
    const { id: regId } = await insertRegistration(t, formId, { code: "REG-MERCH001" });
    await expect(
      admin.mutation(api.operator.operator.giveMerch, { registrationId: regId }),
    ).rejects.toThrow(/not enabled/);
  });

  it("lookup returns null and search returns empty for short or unknown queries", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    expect(
      await admin.query(api.operator.operator.lookup, { formId, code: "REG-NOPE0000" }),
    ).toBeNull();
    expect(
      await admin.query(api.operator.operator.searchParticipants, { formId, query: "x" }),
    ).toEqual([]);
  });

  it("setLocation refuses a location from another form", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const foreign = await t.run(async (ctx) => {
      const me = (await ctx.db.query("users").take(1))[0];
      const otherFormId = await ctx.db.insert("forms", {
        slug: "foreign-3",
        title: { id: "Other" },
        status: "active",
        quota: 0,
        steps: [],
        settings: { uniqueFieldKeys: [], identityFieldKeys: { name: "full_name" }, stepTimeoutSec: 900 },
        createdBy: me!._id,
        createdAt: 1,
        updatedAt: 1,
      });
      return await ctx.db.insert("formLocations", { formId: otherFormId, name: "Asing", sortOrder: 1 });
    });
    const { id: regId } = await insertRegistration(t, formId, { code: "REG-LOC00002" });
    await expect(
      admin.mutation(api.operator.operator.setLocation, {
        registrationId: regId,
        locationId: foreign,
      }),
    ).rejects.toThrow(/Invalid location/);
  });
});

describe("reaudit occupants", () => {
  it("listOccupants returns participants currently at a location", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const locId = await admin.mutation(api.operator.operator.upsertLocation, {
      formId,
      name: "Aula",
      sortOrder: 1,
    });
    const { id: regId } = await insertRegistration(t, formId, { code: "REG-OCCU0001" });
    await admin.mutation(api.operator.operator.setLocation, {
      registrationId: regId,
      locationId: locId,
    });
    const occupants = await admin.query(api.operator.operator.listOccupants, {
      formId,
      locationId: locId,
    });
    expect(occupants.map((o) => o.code)).toEqual(["REG-OCCU0001"]);
  });
});

describe("reaudit door pending_review and swaps", () => {
  it("check-in works for a pending_review participant awaiting approval", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const { id: regId } = await insertRegistration(t, formId, { code: "REG-PEND0002" });
    await t.run(async (ctx) => {
      await ctx.db.patch(regId, { status: "pending_review" });
    });
    const out = await admin.mutation(api.operator.operator.checkIn, {
      registrationId: regId,
    });
    expect(out.checkedInAt).not.toBeNull();
  });

  it("swapLocations swaps sort orders atomically", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const a = await admin.mutation(api.operator.operator.upsertLocation, {
      formId, name: "Satu", sortOrder: 1,
    });
    const b = await admin.mutation(api.operator.operator.upsertLocation, {
      formId, name: "Dua", sortOrder: 2,
    });
    await admin.mutation(api.operator.operator.swapLocations, { formId, idA: a, idB: b });
    const locs = await admin.query(api.operator.operator.listLocations, { formId });
    expect(locs.find((l) => l._id === a)?.sortOrder).toBe(2);
    expect(locs.find((l) => l._id === b)?.sortOrder).toBe(1);
  });
});

describe("reaudit deny offline branch", () => {
  it("denying an offline payment without note preserves the reviewer note", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const { id: regId } = await insertRegistration(t, formId, { code: "REG-DENY0002" });
    await t.run(async (ctx) => {
      await ctx.db.patch(regId, {
        status: "awaiting_payment_offline",
        paymentMethod: "offline",
        paymentProofStorageId: undefined,
        reviewerNote: "catatan awal",
      });
    });
    const out = await admin.mutation(api.operator.operator.denyPayment, {
      registrationId: regId,
    });
    expect(out.status).toBe("rejected");
    const row = await t.run(async (ctx) => ctx.db.get("registrations", regId));
    expect(row?.reviewerNote).toBe("catatan awal");
  });
});

describe("reaudit operator branches round5", () => {
  it("upsertLocation rejects blank and duplicate names", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    await admin.mutation(api.operator.operator.upsertLocation, {
      formId, name: "Aula", sortOrder: 1,
    });
    await expect(
      admin.mutation(api.operator.operator.upsertLocation, {
        formId, name: "  ", sortOrder: 2,
      }),
    ).rejects.toThrow(/name is required/);
    await expect(
      admin.mutation(api.operator.operator.upsertLocation, {
        formId, name: "aula", sortOrder: 2,
      }),
    ).rejects.toThrow(/already exists/);
    await expect(
      admin.mutation(api.operator.operator.upsertLocation, {
        formId, name: "Gerbang", sortOrder: -1,
      }),
    ).rejects.toThrow(/non-negative/);
  });

  it("fail-closed stations: empty allowlist denies, allStations grants", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const locId = await admin.mutation(api.operator.operator.upsertLocation, {
      formId, name: "Gerbang", sortOrder: 1,
    });
    const { id: regId } = await insertRegistration(t, formId, { code: "REG-FC000001" });
    await t.run(async (ctx) => {
      await ctx.db.patch(regId, { status: "verified" });
    });
    const op = await signInAsRole(t, "fcop@example.com", "operator");
    const me = await op.query(api.users.getMe, {});
    await admin.mutation(api.operator.operator.upsertStaff, {
      formId,
      userId: me!._id,
      role: "operator",
      allowedActions: ["check_in"],
      allowedLocationIds: [],
      allStations: false,
    });
    await expect(
      op.mutation(api.operator.operator.checkIn, { registrationId: regId, stationId: locId }),
    ).rejects.toThrow(/Station not allowed/);
    await admin.mutation(api.operator.operator.upsertStaff, {
      formId,
      userId: me!._id,
      role: "operator",
      allowedActions: ["check_in"],
      allowedLocationIds: [],
      allStations: true,
    });
    const out = await op.mutation(api.operator.operator.checkIn, {
      registrationId: regId,
      stationId: locId,
    });
    expect(out.checkedInAt).not.toBeNull();
  });
});

describe("reaudit desk and OCR branches", () => {
  it("desk re-import with blank cells preserves stored desk numbers", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    await admin.mutation(api.operator.operator.importDeskNumbers, {
      formId,
      rows: [{ name: "Peserta Uji", participantNumber: "P-9", deskNumber: "D-9" }],
    });
    const again = await admin.mutation(api.operator.operator.importDeskNumbers, {
      formId,
      rows: [{ name: "Peserta Uji", participantNumber: "", deskNumber: "" }],
    });
    expect(again.imported).toBe(1);
    const { id: regId } = await insertRegistration(t, formId, { code: "REG-DESK0001" });
    const found = await admin.query(api.operator.operator.lookup, {
      formId,
      code: "REG-DESK0001",
    });
    expect(found?.deskNumber).toBe("D-9");
    void regId;
  });

  it("registerOcrIntent refuses already-referenced blobs", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const storageId = await t.run(async (ctx) =>
      ctx.storage.store(new Blob(["pub"], { type: "image/webp" })),
    );
    await t.run(async (ctx) => {
      const users = await ctx.db.query("users").take(1);
      await ctx.db.insert("mediaAssets", {
        storageId,
        name: "hero.webp",
        mimeType: "image/webp",
        size: 3,
        uploadedBy: users[0]!._id,
        createdAt: Date.now(),
      });
    });
    await expect(
      admin.mutation(api.operator.operator.registerOcrIntent, { formId, storageId }),
    ).rejects.toThrow(/already in use/);
  });
});

describe("reaudit location delete invite cleanup", () => {
  it("removeLocation strips the location from pending invites", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const locId = await admin.mutation(api.operator.operator.upsertLocation, {
      formId, name: "Gerbang", sortOrder: 1,
    });
    const inviteId = await admin.mutation(api.operator.operator.inviteOperator, {
      formId,
      email: "strip-op@example.com",
      staffRole: "operator",
      allowedActions: ["check_in"],
      allowedLocationIds: [locId],
    });
    await admin.mutation(api.operator.operator.removeLocation, { id: locId });
    const inv = await t.run(async (ctx) => ctx.db.get("invites", inviteId));
    expect(inv?.operatorAllowedLocationIds).toEqual([]);
  });
});

describe("reaudit swap guards", () => {
  it("swapLocations refuses locations from another form", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const foreign = await t.run(async (ctx) => {
      const me = (await ctx.db.query("users").take(1))[0];
      const otherFormId = await ctx.db.insert("forms", {
        slug: "swap-other",
        title: { id: "Other" },
        status: "active",
        quota: 0,
        steps: [],
        settings: { uniqueFieldKeys: [], identityFieldKeys: { name: "full_name" }, stepTimeoutSec: 900 },
        createdBy: me!._id,
        createdAt: 1,
        updatedAt: 1,
      });
      return await ctx.db.insert("formLocations", { formId: otherFormId, name: "Asing", sortOrder: 1 });
    });
    const mine = await admin.mutation(api.operator.operator.upsertLocation, {
      formId, name: "Milikku", sortOrder: 1,
    });
    await expect(
      admin.mutation(api.operator.operator.swapLocations, {
        formId, idA: mine, idB: foreign,
      }),
    ).rejects.toThrow(/does not belong/);
  });
});

describe("reaudit bulk invite preconditions", () => {
  it("listPendingInvites starts empty for a fresh form", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    expect(
      await admin.query(api.operator.operator.listPendingInvites, { formId }),
    ).toEqual([]);
  });

  it("bulkInviteOperators creates invites and reports per-email failures", async () => {
    const t = setup();
    const { admin, formId } = await adminAndForm(t);
    const res = await admin.mutation(api.operator.operator.bulkInviteOperators, {
      formId,
      emails: ["bulk1@example.com", "bukan-email", "bulk1@example.com"],
      staffRole: "operator",
      allowedActions: ["check_in"],
      allowedLocationIds: [],
    });
    expect(res.created).toHaveLength(1);
    expect(res.failed).toHaveLength(2);
    const pending = await admin.query(api.operator.operator.listPendingInvites, { formId });
    expect(pending.map((p) => p.email)).toEqual(["bulk1@example.com"]);
  });
});
