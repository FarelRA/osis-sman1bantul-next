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

  it("deny payment clears proof and blob, keeps awaiting status, records the note", async () => {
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
    expect(denied.status).toBe("awaiting_payment_online");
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
