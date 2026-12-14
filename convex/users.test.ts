import { describe, expect, test } from "vitest";
import { setupAuthTest, signInAs, TEST_ADMIN_EMAIL } from "@/test/convexAuthHarness";
import { api } from "./_generated/api";

const ADMIN_EMAIL = TEST_ADMIN_EMAIL;

function setup() {
  return setupAuthTest();
}

describe("email registration auth + roles", () => {
  test("bootstrap ADMIN_EMAIL claims site_admin on first sign-in", async () => {
    const t = setup();
    const asAdmin = await signInAs(t, ADMIN_EMAIL);
    const role = await asAdmin.mutation(api.users.claimRole, {});
    expect(role).toBe("site_admin");
    const me = await asAdmin.query(api.users.getMe, {});
    expect(me?.email).toBe(ADMIN_EMAIL);
    expect(me?.role).toBe("site_admin");
  });

  test("unknown email stays pending; admin promotes; invite claims form_admin", async () => {
    const t = setup();
    const asAdmin = await signInAs(t, ADMIN_EMAIL);
    await asAdmin.mutation(api.users.claimRole, {});

    const asGuest = await signInAs(t, "guest@example.com");
    expect(await asGuest.mutation(api.users.claimRole, {})).toBe("pending");
    const guestMe = await asGuest.query(api.users.getMe, {});
    expect(guestMe?.role).toBe("pending");

    // Pending user cannot use admin mutations.
    await expect(
      asGuest.mutation(api.users.setUserRole, {
        userId: guestMe!._id,
        role: "site_admin",
      }),
    ).rejects.toThrow();

    // Admin promotes the guest directly.
    await asAdmin.mutation(api.users.setUserRole, {
      userId: guestMe!._id,
      role: "form_admin",
    });
    expect((await asGuest.query(api.users.getMe, {}))?.role).toBe("form_admin");

    // Invite flow: new form admin claims invited role once.
    await asAdmin.mutation(api.users.createInvite, {
      email: "formadmin@example.com",
      role: "form_admin",
    });
    const asOp = await signInAs(t, "formadmin@example.com");
    expect(await asOp.mutation(api.users.claimRole, {})).toBe("form_admin");
    // Second claim is a no-op (role already set, invite consumed).
    expect(await asOp.mutation(api.users.claimRole, {})).toBe("form_admin");
  });

  test("operator invite adds a form assignment to an existing operator account", async () => {
    const t = setup();
    const asAdmin = await signInAs(t, ADMIN_EMAIL);
    await asAdmin.mutation(api.users.claimRole, {});
    const adminMe = await asAdmin.query(api.users.getMe, {});

    const formId = await t.run(async (ctx) =>
      ctx.db.insert("forms", {
        slug: "invite-form",
        title: { id: "Invite Form" },
        status: "active",
        quota: 0,
        steps: [],
        settings: {
          uniqueFieldKeys: [],
          identityFieldKeys: { name: "full_name" },
          stepTimeoutSec: 900,
        },
        createdBy: adminMe!._id,
        createdAt: 1,
        updatedAt: 1,
      }),
    );

    const asGuest = await signInAs(t, "multiop@example.com");
    await asGuest.mutation(api.users.claimRole, {});
    const guestMe = await asGuest.query(api.users.getMe, {});
    await asAdmin.mutation(api.users.setUserRole, {
      userId: guestMe!._id,
      role: "operator",
    });

    await asAdmin.mutation(api.users.createInvite, {
      email: "multiop@example.com",
      role: "operator",
      operatorFormId: formId,
      operatorStaffRole: "lead",
      operatorAllowedActions: ["check_in"],
      operatorAllowedLocationIds: [],
    });
    expect(await asGuest.mutation(api.users.claimRole, {})).toBe("operator");
    const staff = await asGuest.query(api.operator.operator.myStaff, { formId });
    expect(staff?.isLead).toBe(true);
    expect(staff?.allowedActions).toEqual(["check_in"]);
  });

  test("site admin cannot demote themselves; setPreferredLocale is per-user", async () => {
    const t = setup();
    const asAdmin = await signInAs(t, ADMIN_EMAIL);
    await asAdmin.mutation(api.users.claimRole, {});
    const me = await asAdmin.query(api.users.getMe, {});
    await expect(
      asAdmin.mutation(api.users.setUserRole, {
        userId: me!._id,
        role: "form_admin",
      }),
    ).rejects.toThrow();

    await asAdmin.mutation(api.users.setPreferredLocale, { locale: "en" });
    expect((await asAdmin.query(api.users.getMe, {}))?.preferredLocale).toBe(
      "en",
    );
  });

  test("createInvite validates email and rejects duplicates while active", async () => {
    const t = setup();
    const asAdmin = await signInAs(t, ADMIN_EMAIL);
    await asAdmin.mutation(api.users.claimRole, {});
    await expect(
      asAdmin.mutation(api.users.createInvite, {
        email: "not-an-email",
        role: "form_admin",
      }),
    ).rejects.toThrow();
    await asAdmin.mutation(api.users.createInvite, {
      email: "dup@example.com",
      role: "form_admin",
    });
    await expect(
      asAdmin.mutation(api.users.createInvite, {
        email: "dup@example.com",
        role: "form_admin",
      }),
    ).rejects.toThrow();
  });
});


describe("claimRole admin guard", () => {
  test("operator invite never demotes a form_admin who accepts it", async () => {
    const t = setup();
    const asAdmin = await signInAs(t, ADMIN_EMAIL);
    await asAdmin.mutation(api.users.claimRole, {});
    const adminMe = await asAdmin.query(api.users.getMe, {});
    const formId = await t.run(async (ctx) =>
      ctx.db.insert("forms", {
        slug: "guard-form",
        title: { id: "Guard" },
        status: "active",
        quota: 0,
        steps: [],
        settings: {
          uniqueFieldKeys: [],
          identityFieldKeys: { name: "full_name" },
          stepTimeoutSec: 900,
        },
        createdBy: adminMe!._id,
        createdAt: 1,
        updatedAt: 1,
      }),
    );
    const asUser = await signInAs(t, "promoted@example.com");
    await asUser.mutation(api.users.claimRole, {});
    const me = await asUser.query(api.users.getMe, {});
    await asAdmin.mutation(api.users.createInvite, {
      email: "promoted@example.com",
      role: "operator",
      operatorFormId: formId,
      operatorStaffRole: "operator",
      operatorAllowedActions: ["check_in"],
      operatorAllowedLocationIds: [],
    });
    await asAdmin.mutation(api.users.setUserRole, { userId: me!._id, role: "form_admin" });
    expect(await asUser.mutation(api.users.claimRole, {})).toBe("form_admin");
    expect((await asUser.query(api.users.getMe, {}))?.role).toBe("form_admin");
  });
});

describe("setMyName", () => {
  test("updates the caller's display name", async () => {
    const t = setup();
    const asUser = await signInAs(t, "named@example.com");
    await asUser.mutation(api.users.setMyName, { name: "  Nama Panggilan  " });
    expect((await asUser.query(api.users.getMe, {}))?.name).toBe("Nama Panggilan");
    await expect(
      asUser.mutation(api.users.setMyName, { name: "   " }),
    ).rejects.toThrow(/Name is required/);
  });
});

describe("listAssignableUsers filter", () => {
  test("includes pending and operator users, excludes admins", async () => {
    const t = setup();
    const asAdmin = await signInAs(t, ADMIN_EMAIL);
    await asAdmin.mutation(api.users.claimRole, {});
    const adminMe = await asAdmin.query(api.users.getMe, {});
    const asGuest = await signInAs(t, "assignable@example.com");
    await asGuest.mutation(api.users.claimRole, {});
    const guestMe = await asGuest.query(api.users.getMe, {});
    const list = await asAdmin.query(api.users.listAssignableUsers, {});
    const ids = list.map((u) => u._id);
    expect(ids).toContain(guestMe!._id);
    expect(ids).not.toContain(adminMe!._id);
  });
});

describe("form-admin scoping", () => {
  test("assignment grants scoped access and removal revokes it", async () => {
    const t = setup();
    const asAdmin = await signInAs(t, ADMIN_EMAIL);
    await asAdmin.mutation(api.users.claimRole, {});
    const adminMe = await asAdmin.query(api.users.getMe, {});
    const formId = await t.run(async (ctx) =>
      ctx.db.insert("forms", {
        slug: "scoped-form",
        title: { id: "Scoped" },
        status: "active",
        quota: 0,
        steps: [],
        settings: {
          uniqueFieldKeys: [],
          identityFieldKeys: { name: "full_name" },
          stepTimeoutSec: 900,
        },
        createdBy: adminMe!._id,
        createdAt: 1,
        updatedAt: 1,
      }),
    );
    const asUser = await signInAs(t, "scoped-admin@example.com");
    await asUser.mutation(api.users.claimRole, {});
    const me = await asUser.query(api.users.getMe, {});
    await asAdmin.mutation(api.users.assignFormAdmin, {
      formId,
      userId: me!._id,
    });
    expect((await asUser.query(api.users.getMe, {}))?.role).toBe("form_admin");
    const forms = await asUser.query(api.forms.forms.listForms, {});
    expect(forms.map((f) => f._id)).toContain(formId);
    const assigned = await asAdmin.query(api.users.listFormAdmins, { formId });
    expect(assigned).toHaveLength(1);
    await asAdmin.mutation(api.users.removeFormAdmin, { id: assigned[0]!._id });
    const after = await asUser.query(api.forms.forms.listForms, {});
    expect(after.map((f) => f._id)).not.toContain(formId);
  });
});

describe("form-admin candidates", () => {
  test("listFormAdminCandidates includes form_admin and pending only", async () => {
    const t = setup();
    const asAdmin = await signInAs(t, ADMIN_EMAIL);
    await asAdmin.mutation(api.users.claimRole, {});
    const asUser = await signInAs(t, "cand@example.com");
    await asUser.mutation(api.users.claimRole, {});
    const list = await asAdmin.query(api.users.listFormAdminCandidates, {});
    expect(list.map((u) => u.email)).toContain("cand@example.com");
    expect(list.map((u) => u.email)).not.toContain(ADMIN_EMAIL);
  });
});

describe("form-admin assignment guards", () => {
  test("assignFormAdmin rejects missing forms, missing users, and wrong roles", async () => {
    const t = setup();
    const asAdmin = await signInAs(t, ADMIN_EMAIL);
    await asAdmin.mutation(api.users.claimRole, {});
    const adminMe = await asAdmin.query(api.users.getMe, {});
    const formId = await t.run(async (ctx) =>
      ctx.db.insert("forms", {
        slug: "guard2-form",
        title: { id: "G" },
        status: "active",
        quota: 0,
        steps: [],
        settings: {
          uniqueFieldKeys: [],
          identityFieldKeys: { name: "full_name" },
          stepTimeoutSec: 900,
        },
        createdBy: adminMe!._id,
        createdAt: 1,
        updatedAt: 1,
      }),
    );
    const missingFormId = await t.run(async (ctx) => {
      const id = await ctx.db.insert("forms", {
        slug: "to-delete",
        title: { id: "Tmp" },
        status: "archived",
        quota: 0,
        steps: [],
        settings: {
          uniqueFieldKeys: [],
          identityFieldKeys: { name: "full_name" },
          stepTimeoutSec: 900,
        },
        createdBy: adminMe!._id,
        createdAt: 1,
        updatedAt: 1,
      });
      await ctx.db.delete(id);
      return id;
    });
    await expect(
      asAdmin.mutation(api.users.assignFormAdmin, {
        formId: missingFormId,
        userId: adminMe!._id,
      }),
    ).rejects.toThrow(/Form not found/);
    const missingUserId = await t.run(async (ctx) => {
      const id = await ctx.db.insert("users", {
        role: "pending",
        preferredLocale: "id",
      });
      await ctx.db.delete(id);
      return id;
    });
    await expect(
      asAdmin.mutation(api.users.assignFormAdmin, {
        formId,
        userId: missingUserId,
      }),
    ).rejects.toThrow(/User not found/);
    await expect(
      asAdmin.mutation(api.users.assignFormAdmin, {
        formId,
        userId: adminMe!._id,
      }),
    ).rejects.toThrow(/form admin or pending/);
  });
});

describe("createInvite operator guards", () => {
  test("operator invite rejects foreign location ids", async () => {
    const t = setup();
    const asAdmin = await signInAs(t, ADMIN_EMAIL);
    await asAdmin.mutation(api.users.claimRole, {});
    const adminMe = await asAdmin.query(api.users.getMe, {});
    const formId = await t.run(async (ctx) =>
      ctx.db.insert("forms", {
        slug: "inv-guard",
        title: { id: "G" },
        status: "active",
        quota: 0,
        steps: [],
        settings: {
          uniqueFieldKeys: [],
          identityFieldKeys: { name: "full_name" },
          stepTimeoutSec: 900,
        },
        createdBy: adminMe!._id,
        createdAt: 1,
        updatedAt: 1,
      }),
    );
    const foreignLocId = await t.run(async (ctx) => {
      const otherForm = await ctx.db.insert("forms", {
        slug: "inv-other",
        title: { id: "O" },
        status: "active",
        quota: 0,
        steps: [],
        settings: {
          uniqueFieldKeys: [],
          identityFieldKeys: { name: "full_name" },
          stepTimeoutSec: 900,
        },
        createdBy: adminMe!._id,
        createdAt: 1,
        updatedAt: 1,
      });
      return await ctx.db.insert("formLocations", {
        formId: otherForm,
        name: "Asing",
        sortOrder: 1,
      });
    });
    await expect(
      asAdmin.mutation(api.users.createInvite, {
        email: "guard-op@example.com",
        role: "operator",
        operatorFormId: formId,
        operatorAllowedLocationIds: [foreignLocId],
      }),
    ).rejects.toThrow(/does not belong/);
  });
});

describe("createInvite form guards", () => {
  test("operator invite without a form and with a missing form both fail", async () => {
    const t = setup();
    const asAdmin = await signInAs(t, ADMIN_EMAIL);
    await asAdmin.mutation(api.users.claimRole, {});
    await expect(
      asAdmin.mutation(api.users.createInvite, {
        email: "noform@example.com",
        role: "operator",
      }),
    ).rejects.toThrow(/need a form/);
    const missingFormId = await t.run(async (ctx) => {
      const me = (await ctx.db.query("users").take(1))[0];
      const id = await ctx.db.insert("forms", {
        slug: "inv-missing",
        title: { id: "Tmp" },
        status: "archived",
        quota: 0,
        steps: [],
        settings: {
          uniqueFieldKeys: [],
          identityFieldKeys: { name: "full_name" },
          stepTimeoutSec: 900,
        },
        createdBy: me!._id,
        createdAt: 1,
        updatedAt: 1,
      });
      await ctx.db.delete(id);
      return id;
    });
    await expect(
      asAdmin.mutation(api.users.createInvite, {
        email: "noform2@example.com",
        role: "operator",
        operatorFormId: missingFormId,
      }),
    ).rejects.toThrow(/Form not found/);
  });
});
