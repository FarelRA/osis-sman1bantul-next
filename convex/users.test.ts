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

