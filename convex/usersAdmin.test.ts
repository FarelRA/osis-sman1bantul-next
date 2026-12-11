import { describe, expect, it } from "vitest";
import { setupAuthTest, signInAsRole, TEST_ADMIN_EMAIL } from "@/test/convexAuthHarness";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

describe("users admin surface", () => {
  it("getMe is null signed out and returns profile plus verified email signed in", async () => {
    const t = setupAuthTest();
    expect(await t.query(api.users.getMe, {})).toBeNull();
    const client = await signInAsRole(t, "me@example.com", "pending");
    const me = await client.query(api.users.getMe, {});
    expect(me?.email).toBe("me@example.com");
    expect(me?.role).toBe("pending");
    expect(me?.preferredLocale).toBe("id");
  });

  it("listUsers includes emails and requires site_admin", async () => {
    const t = setupAuthTest();
    const admin = await signInAsRole(t, TEST_ADMIN_EMAIL, "site_admin");
    await signInAsRole(t, "other@example.com", "pending");
    const rows = await admin.query(api.users.listUsers, {});
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.email).sort()).toEqual([TEST_ADMIN_EMAIL, "other@example.com"]);
    await expect(t.query(api.users.listUsers, {})).rejects.toThrow(/Sign in required/);
    const formAdmin = await signInAsRole(t, "fa@example.com", "form_admin");
    await expect(formAdmin.query(api.users.listUsers, {})).rejects.toThrow(/Requires role/);
  });

  it("invites: list, revoke, and expired pruning on re-create", async () => {
    const t = setupAuthTest();
    const admin = await signInAsRole(t, TEST_ADMIN_EMAIL, "site_admin");
    const me = await admin.query(api.users.getMe, {});
    if (!me) throw new Error("no admin profile");
    const inviteId = await admin.mutation(api.users.createInvite, {
      email: "  Invite@Example.com ",
      role: "form_admin",
    });
    const invites = await admin.query(api.users.listInvites, {});
    expect(invites).toHaveLength(1);
    expect(invites[0]?.email).toBe("invite@example.com");
    expect(invites[0]?._id).toBe(inviteId);
    expect(invites[0]?.expiresAt).toBeGreaterThan(Date.now());

    await admin.mutation(api.users.revokeInvite, { inviteId });
    expect(await admin.query(api.users.listInvites, {})).toEqual([]);

    // An expired unaccepted invite is pruned when a fresh one is created.
    const expiredId = await t.run(async (ctx) =>
      ctx.db.insert("invites", {
        email: "stale@example.com",
        role: "form_admin",
        createdBy: me._id as Id<"users">,
        expiresAt: Date.now() - 1000,
      }),
    );
    const freshId = await admin.mutation(api.users.createInvite, {
      email: "stale@example.com",
      role: "site_admin",
    });
    expect(freshId).not.toBe(expiredId);
    const rows = await admin.query(api.users.listInvites, {});
    expect(rows).toHaveLength(1);
    expect(rows[0]?._id).toBe(freshId);
    expect(rows[0]?.role).toBe("site_admin");
  });

  it("claimRole skips an expired invite and consumes the valid one behind it", async () => {
    const t = setupAuthTest();
    const admin = await signInAsRole(t, TEST_ADMIN_EMAIL, "site_admin");
    const me = await admin.query(api.users.getMe, {});
    if (!me) throw new Error("no admin profile");
    const target = await signInAsRole(t, "target@example.com", "pending");
    const targetMe = await target.query(api.users.getMe, {});
    if (!targetMe) throw new Error("no target profile");
    await t.run(async (ctx) => {
      await ctx.db.insert("invites", {
        email: "target@example.com",
        role: "site_admin",
        createdBy: me._id as Id<"users">,
        expiresAt: Date.now() - 1000,
      });
      await ctx.db.insert("invites", {
        email: "target@example.com",
        role: "form_admin",
        createdBy: me._id as Id<"users">,
        expiresAt: Date.now() + 60_000,
      });
    });
    expect(await target.mutation(api.users.claimRole, {})).toBe("form_admin");
    expect((await target.query(api.users.getMe, {}))?.role).toBe("form_admin");
  });

  it("claimRole ignores expired-only invites and stays pending", async () => {
    const t = setupAuthTest();
    const admin = await signInAsRole(t, TEST_ADMIN_EMAIL, "site_admin");
    const me = await admin.query(api.users.getMe, {});
    if (!me) throw new Error("no admin profile");
    const target = await signInAsRole(t, "target@example.com", "pending");
    await t.run(async (ctx) => {
      await ctx.db.insert("invites", {
        email: "target@example.com",
        role: "form_admin",
        createdBy: me._id as Id<"users">,
        expiresAt: Date.now() - 1000,
      });
    });
    expect(await target.mutation(api.users.claimRole, {})).toBe("pending");
  });

  it("setUserRole: site admin promotes others, form_admin cannot, self-site_admin ok", async () => {
    const t = setupAuthTest();
    const admin = await signInAsRole(t, TEST_ADMIN_EMAIL, "site_admin");
    const other = await signInAsRole(t, "other@example.com", "pending");
    const otherMe = await other.query(api.users.getMe, {});
    if (!otherMe) throw new Error("no profile");
    await admin.mutation(api.users.setUserRole, { userId: otherMe._id, role: "form_admin" });
    expect((await other.query(api.users.getMe, {}))?.role).toBe("form_admin");

    const me = await admin.query(api.users.getMe, {});
    if (!me) throw new Error("no admin");
    await admin.mutation(api.users.setUserRole, { userId: me._id, role: "site_admin" });

    const formAdmin = await signInAsRole(t, "fa@example.com", "form_admin");
    await expect(
      formAdmin.mutation(api.users.setUserRole, { userId: otherMe._id, role: "site_admin" }),
    ).rejects.toThrow(/Requires role/);
  });

  it("setPreferredLocale requires sign-in and is per-user", async () => {
    const t = setupAuthTest();
    await expect(t.mutation(api.users.setPreferredLocale, { locale: "en" })).rejects.toThrow(
      /Sign in required/,
    );
    const a = await signInAsRole(t, "a@example.com", "pending");
    const b = await signInAsRole(t, "b@example.com", "pending");
    await a.mutation(api.users.setPreferredLocale, { locale: "en" });
    expect((await a.query(api.users.getMe, {}))?.preferredLocale).toBe("en");
    expect((await b.query(api.users.getMe, {}))?.preferredLocale).toBe("id");
  });

  it("createUser and onSignIn internal callbacks behave directly", async () => {
    const t = setupAuthTest();
    const userId = await t.mutation(internal.users.createUser, {
      method: { name: "emailPassword", profile: {} },
    });
    const row = await t.run(async (ctx) => ctx.db.get("users", userId));
    expect(row?.role).toBe("pending");
    expect(row?.preferredLocale).toBe("id");
    expect(row?.lastSignInAt).toBeUndefined();
    await t.mutation(internal.users.onSignIn, {
      method: { name: "passkeyMultiOrigin", profile: {} },
      userId,
    });
    const after = await t.run(async (ctx) => ctx.db.get("users", userId));
    expect(typeof after?.lastSignInAt).toBe("number");
    expect(after?.lastSignInAt).toBeLessThanOrEqual(Date.now() + 5000);
  });
});
