import { v } from "convex/values";
import { components } from "./_generated/api";
import { internalMutation, mutation, query } from "./_generated/server";
import { env } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import {
  requireFormAdminOrSite,
  requireSignedIn,
  requireSiteAdmin,
  type Ctx,
} from "./lib/authz";
import { normalizeEmail } from "./lib/locale";
import { localeValidator, roleValidator } from "./lib/validators";
import type { Id } from "./_generated/dataModel";

const DAY_MS = 24 * 60 * 60 * 1000;

const createUserMethodValidator = v.union(
  v.object({
    name: v.literal("emailMagicLink"),
    profile: v.object({}),
  }),
  v.object({
    name: v.literal("usernamePasskey"),
    profile: v.object({}),
  }),
);

export const createUser = internalMutation({
  args: {
    method: createUserMethodValidator,
  },
  returns: v.id("users"),
  handler: async (ctx) => {
    return await ctx.db.insert("users", {
      role: "pending",
      preferredLocale: "id",
    });
  },
});

export const onSignIn = internalMutation({
  args: {
    method: createUserMethodValidator,
    userId: v.id("users"),
  },
  returns: v.null(),
  handler: async (ctx, { userId }) => {
    await ctx.db.patch(userId, { lastSignInAt: Date.now() });
    return null;
  },
});

const userProfileValidator = v.object({
  _id: v.id("users"),
  name: v.optional(v.string()),
  role: roleValidator,
  preferredLocale: localeValidator,
  email: v.union(v.string(), v.null()),
  lastSignInAt: v.optional(v.number()),
});

async function usernameFor(
  ctx: Ctx,
  userId: Id<"users">,
): Promise<string | null> {
  return await ctx.runQuery(components.authUsername.public.getUsername, {
    userId: String(userId),
  });
}

async function primaryEmail(
  ctx: Ctx,
  userId: Id<"users">,
): Promise<string | null> {
  const email = await ctx.runQuery(
    components.authEmail.verifiedEmails.getPrimaryEmail,
    { userId: String(userId) },
  );
  return email;
}

/** Signed-in user's profile + verified email (nulls while loading/signed out). */
export const getMe = query({
  args: {},
  returns: v.union(userProfileValidator, v.null()),
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return null;
    const profile = await ctx.db.get("users", userId);
    if (profile === null) return null;
    const email = await primaryEmail(ctx, userId);
    return {
      _id: profile._id,
      name: profile.name,
      role: profile.role,
      preferredLocale: profile.preferredLocale,
      email,
      lastSignInAt: profile.lastSignInAt,
    };
  },
});

/**
 * Claim a real role after magic-link sign-in:
 * bootstrap ADMIN_EMAIL -> site_admin; unexpired invite -> invited role
 * (consumed); otherwise stays "pending" until a site admin promotes them.
 */
export const claimRole = mutation({
  args: {},
  returns: roleValidator,
  handler: async (ctx) => {
    const profile = await requireSignedIn(ctx);
    if (profile.role !== "pending") return profile.role;

    const emailRaw = await primaryEmail(ctx, profile._id);
    if (emailRaw === null) return profile.role;
    const email = normalizeEmail(emailRaw);
    const now = Date.now();

    const adminEmail = env.ADMIN_EMAIL
      ? normalizeEmail(env.ADMIN_EMAIL)
      : null;
    if (adminEmail !== null && email === adminEmail) {
      await ctx.db.patch(profile._id, {
        role: "site_admin",
        name: profile.name ?? env.ADMIN_NAME ?? undefined,
      });
      return "site_admin" as const;
    }

    const inviteRows = await ctx.db
      .query("invites")
      .withIndex("by_email", (q) => q.eq("email", email))
      .collect();
    const invite =
      inviteRows.find((r) => r.acceptedAt === undefined) ?? null;
    if (invite !== null && invite.expiresAt > now) {
      await ctx.db.patch(invite._id, {
        acceptedAt: now,
        acceptedUserId: profile._id,
      });
      await ctx.db.patch(profile._id, { role: invite.role });
      return invite.role;
    }
    return profile.role;
  },
});

export const setPreferredLocale = mutation({
  args: { locale: localeValidator },
  returns: v.null(),
  handler: async (ctx, { locale }) => {
    const profile = await requireSignedIn(ctx);
    await ctx.db.patch(profile._id, { preferredLocale: locale });
    return null;
  },
});

// --- site-admin user management ----------------------------------------------

export const listUsers = query({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("users"),
      name: v.optional(v.string()),
      role: roleValidator,
      preferredLocale: localeValidator,
      email: v.union(v.string(), v.null()),
      username: v.union(v.string(), v.null()),
      lastSignInAt: v.optional(v.number()),
    }),
  ),
  handler: async (ctx) => {
    await requireSiteAdmin(ctx);
    const rows = await ctx.db.query("users").order("desc").take(200);
    const out = [];
    for (const u of rows) {
      out.push({
        _id: u._id,
        name: u.name,
        role: u.role,
        preferredLocale: u.preferredLocale,
        email: await primaryEmail(ctx, u._id),
        username: await usernameFor(ctx, u._id),
        lastSignInAt: u.lastSignInAt,
      });
    }
    return out;
  },
});

export const setUserRole = mutation({
  args: { userId: v.id("users"), role: roleValidator },
  returns: v.null(),
  handler: async (ctx, { userId, role }) => {
    const me = await requireSiteAdmin(ctx);
    if (userId === me._id && role !== "site_admin") {
      throw new Error("You cannot demote yourself");
    }
    if (role === "site_admin" && me._id !== userId) {
      // still allowed for site admins; guard only self-demotion above
    }
    await ctx.db.patch(userId, { role });
    return null;
  },
});

export const createInvite = mutation({
  args: {
    email: v.string(),
    role: v.union(
      v.literal("site_admin"),
      v.literal("form_admin"),
      v.literal("operator"),
    ),
  },
  returns: v.id("invites"),
  handler: async (ctx, { email, role }) => {
    const me = await requireSiteAdmin(ctx);
    const normalized = normalizeEmail(email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      throw new Error("Invalid email");
    }
    const existing = (
      await ctx.db
        .query("invites")
        .withIndex("by_email", (q) => q.eq("email", normalized))
        .collect()
    ).filter((r) => r.acceptedAt === undefined);
    for (const inv of existing) {
      if (inv.expiresAt > Date.now()) {
        throw new Error("An active invite already exists for this email");
      }
      await ctx.db.delete(inv._id);
    }
    return await ctx.db.insert("invites", {
      email: normalized,
      role,
      createdBy: me._id,
      expiresAt: Date.now() + 30 * DAY_MS,
    });
  },
});

export const listInvites = query({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("invites"),
      email: v.string(),
      role: v.string(),
      expiresAt: v.number(),
      acceptedAt: v.optional(v.number()),
    }),
  ),
  handler: async (ctx) => {
    await requireSiteAdmin(ctx);
    const rows = await ctx.db.query("invites").order("desc").take(200);
    return rows.map((r) => ({
      _id: r._id,
      email: r.email,
      role: r.role,
      expiresAt: r.expiresAt,
      acceptedAt: r.acceptedAt,
    }));
  },
});

/** Users a form admin may assign as operators (emails resolved for picker). */
export const listAssignableUsers = query({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("users"),
      name: v.optional(v.string()),
      email: v.union(v.string(), v.null()),
      username: v.union(v.string(), v.null()),
      role: roleValidator,
    }),
  ),
  handler: async (ctx) => {
    await requireFormAdminOrSite(ctx);
    const rows = await ctx.db.query("users").take(300);
    const out = [];
    for (const u of rows) {
      if (u.role === "pending") continue;
      out.push({
        _id: u._id,
        name: u.name,
        email: await primaryEmail(ctx, u._id),
        username: await usernameFor(ctx, u._id),
        role: u.role,
      });
    }
    return out;
  },
});

export const revokeInvite = mutation({
  args: { inviteId: v.id("invites") },
  returns: v.null(),
  handler: async (ctx, { inviteId }) => {
    await requireSiteAdmin(ctx);
    await ctx.db.delete(inviteId);
    return null;
  },
});
