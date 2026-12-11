import { describe, expect, it } from "vitest";
import { setupAuthTest, signInAs, type AuthTest } from "@/test/convexAuthHarness";
import { api } from "../_generated/api";
import {
  getCurrentProfile,
  getCurrentUserId,
  requireFormAdminOrSite,
  requireRole,
  requireSignedIn,
  requireSiteAdmin,
  type Ctx,
} from "./authz";
import type { Role } from "./validators";

type Client = Awaited<ReturnType<typeof signInAs>>;

async function signedInAs(t: AuthTest, email: string, role: Role): Promise<Client> {
  const client = await signInAs(t, email);
  const me = await client.query(api.users.getMe, {});
  if (!me) throw new Error("signed-up user has no profile");
  if (role !== "pending") {
    await t.run(async (ctx) => {
      await ctx.db.patch("users", me._id, { role });
    });
  }
  return client;
}

async function call<T>(client: Client, fn: (ctx: Ctx) => Promise<T>): Promise<T> {
  return client.run(async (ctx) => fn(ctx as unknown as Ctx));
}

async function callAnon<T>(t: AuthTest, fn: (ctx: Ctx) => Promise<T>): Promise<T> {
  return t.run(async (ctx) => fn(ctx as unknown as Ctx));
}

describe("authz helpers", () => {
  it("signed-out: user id and profile are null, guards throw UNAUTHENTICATED", async () => {
    const t = setupAuthTest();
    expect(await callAnon(t, getCurrentUserId)).toBeNull();
    expect(await callAnon(t, getCurrentProfile)).toBeNull();
    await expect(callAnon(t, requireSignedIn)).rejects.toThrow(/Sign in required/);
    await expect(callAnon(t, requireSiteAdmin)).rejects.toThrow(/Sign in required/);
    await expect(callAnon(t, requireFormAdminOrSite)).rejects.toThrow(/Sign in required/);
  });

  it("pending passes requireSignedIn but fails both admin guards", async () => {
    const t = setupAuthTest();
    const client = await signedInAs(t, "pending@example.com", "pending");
    expect((await client.query(api.users.getMe, {}))?.role).toBe("pending");
    expect((await call(client, requireSignedIn)).role).toBe("pending");
    await expect(call(client, requireSiteAdmin)).rejects.toThrow(/Requires role: site_admin/);
    await expect(call(client, requireFormAdminOrSite)).rejects.toThrow(
      /Requires role: site_admin \| form_admin/,
    );
  });

  it("form_admin passes the form guard, not the site guard", async () => {
    const t = setupAuthTest();
    const client = await signedInAs(t, "form@example.com", "form_admin");
    expect((await call(client, requireFormAdminOrSite)).role).toBe("form_admin");
    await expect(call(client, requireSiteAdmin)).rejects.toThrow(/Requires role: site_admin/);
  });

  it("site_admin passes both guards; requireRole message lists roles", async () => {
    const t = setupAuthTest();
    const client = await signedInAs(t, "site@example.com", "site_admin");
    expect((await call(client, requireSiteAdmin)).role).toBe("site_admin");
    expect((await call(client, requireFormAdminOrSite)).role).toBe("site_admin");
    await expect(call(client, (ctx) => requireRole(ctx, ["pending"]))).rejects.toThrow(
      /Requires role: pending/,
    );
  });

  it("getCurrentUserId returns the profile id for a signed-in user", async () => {
    const t = setupAuthTest();
    const client = await signedInAs(t, "me@example.com", "pending");
    const me = await client.query(api.users.getMe, {});
    expect(await call(client, getCurrentUserId)).toBe(me?._id);
    expect((await call(client, getCurrentProfile))?._id).toBe(me?._id);
  });
});
