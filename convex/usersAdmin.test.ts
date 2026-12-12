import { describe, expect, it } from "vitest";
import { setupAuthTest, signInAsRole, TEST_ADMIN_EMAIL } from "@/test/convexAuthHarness";
import { api, components, internal } from "./_generated/api";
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

  it("deleteUser requires site_admin, refuses self-delete, and is idempotent", async () => {
    const t = setupAuthTest();
    const admin = await signInAsRole(t, TEST_ADMIN_EMAIL, "site_admin");
    const me = await admin.query(api.users.getMe, {});
    if (!me) throw new Error("no admin");
    const target = await signInAsRole(t, "korban@example.com", "pending");
    const targetMe = await target.query(api.users.getMe, {});
    if (!targetMe) throw new Error("no target");

    await expect(t.mutation(api.users.deleteUser, { userId: targetMe._id })).rejects.toThrow(
      /Sign in required/,
    );
    const formAdmin = await signInAsRole(t, "fa@example.com", "form_admin");
    await expect(
      formAdmin.mutation(api.users.deleteUser, { userId: targetMe._id }),
    ).rejects.toThrow(/Requires role/);
    await expect(admin.mutation(api.users.deleteUser, { userId: me._id })).rejects.toThrow(
      /cannot delete yourself/i,
    );

    await admin.mutation(api.users.deleteUser, { userId: targetMe._id });
    expect(await t.run(async (ctx) => ctx.db.get("users", targetMe._id))).toBeNull();
    await expect(
      admin.mutation(api.users.deleteUser, { userId: targetMe._id }),
    ).resolves.toBeNull();
  });

  it("deleteUser cleans auth components, prefs and invites, and reassigns created content", async () => {
    const t = setupAuthTest();
    const admin = await signInAsRole(t, TEST_ADMIN_EMAIL, "site_admin");
    const me = await admin.query(api.users.getMe, {});
    if (!me) throw new Error("no admin");
    const target = await signInAsRole(t, "korban@example.com", "form_admin");
    const targetMe = await target.query(api.users.getMe, {});
    if (!targetMe) throw new Error("no target");
    const targetId = targetMe._id as Id<"users">;

    const seeded = await t.run(async (ctx) => {
      const formId = await ctx.db.insert("forms", {
        slug: "milik-korban",
        title: { id: "Form Korban" },
        status: "active",
        quota: 0,
        steps: [],
        settings: {
          uniqueFieldKeys: [],
          identityFieldKeys: { name: "full_name" },
          stepTimeoutSec: 900,
        } as never,
        createdBy: targetId,
        createdAt: 1,
        updatedAt: 1,
      });
      const storageId = await ctx.storage.store(new Blob(["x"], { type: "image/png" }));
      const assetId = await ctx.db.insert("mediaAssets", {
        storageId,
        name: "korban.png",
        mimeType: "image/png",
        size: 1,
        uploadedBy: targetId,
        createdAt: 1,
      });
      const regId = await ctx.db.insert("registrations", {
        formId,
        code: "REG-DELUSER001",
        claimTokenHash: "x",
        status: "verified",
        currentStepIndex: 0,
        data: {},
        identity: { name: "Budi" },
        aiAttempts: { document: 0, payment: 0 },
        createdAt: 1,
        updatedAt: 1,
      });
      const eventId = await ctx.db.insert("registrationEvents", {
        registrationId: regId,
        formId,
        type: "approved",
        actorKind: "admin",
        actorId: targetId,
        createdAt: 1,
      });
      const ownInvite = await ctx.db.insert("invites", {
        email: "lain@example.com",
        role: "form_admin",
        createdBy: targetId,
        expiresAt: Date.now() + 60_000,
      });
      await ctx.db.insert("invites", {
        email: "korban@example.com",
        role: "form_admin",
        createdBy: me._id as Id<"users">,
        expiresAt: Date.now() + 60_000,
        acceptedAt: 1,
        acceptedUserId: targetId,
      });
      await ctx.db.insert("emailPreferences", {
        email: "korban@example.com",
        locale: "en",
        theme: "dark",
        origin: "http://localhost:3000",
        updatedAt: 1,
      });
      return { formId, assetId, eventId, ownInvite };
    });

    await admin.mutation(api.users.deleteUser, { userId: targetId });

    const after = await t.run(async (ctx) => ({
      user: await ctx.db.get("users", targetId),
      form: await ctx.db.get("forms", seeded.formId),
      asset: await ctx.db.get("mediaAssets", seeded.assetId),
      event: await ctx.db.get("registrationEvents", seeded.eventId),
      ownInvite: await ctx.db.get("invites", seeded.ownInvite),
      targetInvites: await ctx.db
        .query("invites")
        .withIndex("by_email", (q) => q.eq("email", "korban@example.com"))
        .collect(),
      prefs: await ctx.db
        .query("emailPreferences")
        .withIndex("by_email", (q) => q.eq("email", "korban@example.com"))
        .collect(),
      primaryEmail: await ctx.runQuery(components.authEmail.verifiedEmails.getPrimaryEmail, {
        userId: String(targetId),
      }),
      sessions: await ctx.runQuery(components.auth.public.listSessions, {
        userId: String(targetId),
      }),
    }));
    expect(after.user).toBeNull();
    expect(after.form?.createdBy).toBe(me._id);
    expect(after.asset?.uploadedBy).toBe(me._id);
    expect(after.event?.actorId).toBeUndefined();
    expect(after.ownInvite?.createdBy).toBe(me._id);
    expect(after.targetInvites).toEqual([]);
    expect(after.prefs).toEqual([]);
    expect(after.primaryEmail).toBeNull();
    expect(after.sessions).toEqual([]);
  });

  it("deleteUser can remove another site_admin", async () => {
    const t = setupAuthTest();
    const admin = await signInAsRole(t, TEST_ADMIN_EMAIL, "site_admin");
    const otherAdmin = await signInAsRole(t, "admin2@example.com", "site_admin");
    const otherMe = await otherAdmin.query(api.users.getMe, {});
    if (!otherMe) throw new Error("no other admin");
    await admin.mutation(api.users.deleteUser, { userId: otherMe._id });
    expect(await t.run(async (ctx) => ctx.db.get("users", otherMe._id))).toBeNull();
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
