import { ConvexError, v } from "convex/values";
import { components, internal } from "./_generated/api";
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
import {
  localeValidator,
  operatorActionValidator,
  roleValidator,
} from "./lib/validators";
import type { Id } from "./_generated/dataModel";

const DAY_MS = 24 * 60 * 60 * 1000;

const createUserMethodValidator = v.union(
  v.object({
    name: v.literal("emailPassword"),
    profile: v.object({}),
  }),
  v.object({
    name: v.literal("passkeyMultiOrigin"),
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
 * Claim a real role after email verification sign-in:
 * bootstrap ADMIN_EMAIL -> site_admin; unexpired invite -> invited role
 * (consumed); otherwise stays "pending" until a site admin promotes them.
 */
export const claimRole = mutation({
  args: {},
  returns: roleValidator,
  handler: async (ctx) => {
    const profile = await requireSignedIn(ctx);
    const emailRaw = await primaryEmail(ctx, profile._id);
    if (emailRaw === null) return profile.role;
    const email = normalizeEmail(emailRaw);
    const now = Date.now();

    const adminEmail = normalizeEmail(env.ADMIN_EMAIL);
    if (profile.role === "pending" && email === adminEmail) {
      await ctx.db.patch(profile._id, {
        role: "site_admin",
        name: profile.name ?? env.ADMIN_NAME,
      });
      return "site_admin" as const;
    }

    const inviteRows = await ctx.db
      .query("invites")
      .withIndex("by_email", (q) => q.eq("email", email))
      .collect();
    const invite =
      inviteRows.find((r) => r.acceptedAt === undefined && r.expiresAt > now) ?? null;
    if (invite !== null) {
      // Operator invites may add a form assignment to an account that is
      // already an operator (of another form); other invites only claim
      // from pending.
      if (invite.role !== "operator" && profile.role !== "pending") {
        return profile.role;
      }
      await ctx.db.patch(invite._id, {
        acceptedAt: now,
        acceptedUserId: profile._id,
      });
      if (invite.role === "operator" && invite.operatorFormId) {
        // Site/form admins are implicitly lead; consuming an operator
        // invite must never demote them or create a redundant staff row.
        if (profile.role === "site_admin" || profile.role === "form_admin") {
          return profile.role;
        }
        if (profile.role !== "operator") {
          await ctx.db.patch(profile._id, { role: "operator" });
        }
        const existing = await ctx.db
          .query("formStaff")
          .withIndex("by_form_user", (q) =>
            q.eq("formId", invite.operatorFormId as Id<"forms">).eq("userId", profile._id),
          )
          .unique();
        const fields = {
          role: invite.operatorStaffRole ?? "operator",
          allowedActions: invite.operatorAllowedActions ?? [],
          allowedLocationIds: invite.operatorAllowedLocationIds ?? [],
          allStations: invite.operatorAllStations ?? false,
          active: true,
        };
        if (existing === null) {
          await ctx.db.insert("formStaff", {
            formId: invite.operatorFormId,
            userId: profile._id,
            ...fields,
          });
        } else {
          // Repair stale/inactive rows instead of leaving the user locked out.
          await ctx.db.patch(existing._id, fields);
        }
        return "operator" as const;
      }
      await ctx.db.patch(profile._id, { role: invite.role });
      return invite.role;
    }
    return profile.role;
  },
});

export const setMyName = mutation({
  args: { name: v.string() },
  returns: v.null(),
  handler: async (ctx, { name }) => {
    const profile = await requireSignedIn(ctx);
    const trimmed = name.trim().slice(0, 100);
    if (!trimmed) throw new Error("Name is required");
    await ctx.db.patch(profile._id, { name: trimmed });
    return null;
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
      lastSignInAt: v.optional(v.number()),
    }),
  ),
  handler: async (ctx) => {
    await requireSiteAdmin(ctx);
    const rows = await ctx.db.query("users").order("desc").take(1000);
    const out = [];
    for (const u of rows) {
      out.push({
        _id: u._id,
        name: u.name,
        role: u.role,
        preferredLocale: u.preferredLocale,
        email: await primaryEmail(ctx, u._id),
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
    await ctx.db.patch(userId, { role });
    if (role !== "operator") {
      const staffRows = await ctx.db
        .query("formStaff")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .collect();
      for (const row of staffRows) {
        if (row.active) await ctx.db.patch(row._id, { active: false });
      }
    }
    return null;
  },
});

/**
 * Permanently delete a user (site admins only, never yourself).
 *
 * Order matters: resolve the email first (the email component is the
 * identity lookup), revoke sessions so every device signs out at once,
 * then delete each component's data through its own deleteUser (verified
 * emails and passkeys). Content rows that require a creator are
 * reassigned to the acting admin; the target's invites and email
 * preferences are deleted, and audit events lose their actor.
 *
 * Known library limit: @convex-dev/auth 2.1.0 (latest published, and
 * main) has no delete for the password component or the core
 * `createdUserIds` registry. Finishing a deletion therefore has a
 * mandatory second half outside the app: purge those two tables down to
 * rows whose userId still exists in `users`, with the CLI procedure in
 * docs/RUNBOOK.md. The deployment is only clean once both halves ran.
 */
export const deleteUser = mutation({
  args: { userId: v.id("users") },
  returns: v.null(),
  handler: async (ctx, { userId }) => {
    const me = await requireSiteAdmin(ctx);
    if (userId === me._id) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "You cannot delete yourself",
      });
    }
    const target = await ctx.db.get("users", userId);
    if (target === null) return null;
    const userIdString = String(userId);

    const emailRaw = await primaryEmail(ctx, userId);
    const email = emailRaw === null ? null : normalizeEmail(emailRaw);

    const sessions = await ctx.runQuery(components.auth.public.listSessions, {
      userId: userIdString,
    });
    if (sessions.length > 0) {
      await ctx.runMutation(components.auth.public.revokeSessions, {
        sessionIds: sessions.map((s) => s.sessionId),
      });
    }
    await ctx.runMutation(components.authEmail.verifiedEmails.deleteUser, {
      userId: userIdString,
    });
    await ctx.runMutation(components.authPasskey.registration.deleteUser, {
      userId: userIdString,
    });

    if (email !== null) {
      const prefs = await ctx.db
        .query("emailPreferences")
        .withIndex("by_email", (q) => q.eq("email", email))
        .collect();
      for (const row of prefs) await ctx.db.delete(row._id);
      const ownInvites = await ctx.db
        .query("invites")
        .withIndex("by_email", (q) => q.eq("email", email))
        .collect();
      for (const row of ownInvites) await ctx.db.delete(row._id);
    }
    const acceptedInvites = await ctx.db
      .query("invites")
      .withIndex("by_accepted_user", (q) => q.eq("acceptedUserId", userId))
      .collect();
    for (const row of acceptedInvites) await ctx.db.delete(row._id);
    const createdInvites = await ctx.db
      .query("invites")
      .withIndex("by_created_by", (q) => q.eq("createdBy", userId))
      .collect();
    for (const row of createdInvites) await ctx.db.patch(row._id, { createdBy: me._id });

    const forms = await ctx.db
      .query("forms")
      .withIndex("by_created_by", (q) => q.eq("createdBy", userId))
      .collect();
    for (const row of forms) await ctx.db.patch(row._id, { createdBy: me._id });

    const assets = await ctx.db
      .query("mediaAssets")
      .withIndex("by_uploaded_by", (q) => q.eq("uploadedBy", userId))
      .collect();
    for (const row of assets) await ctx.db.patch(row._id, { uploadedBy: me._id });

    const events = await ctx.db
      .query("registrationEvents")
      .withIndex("by_actor", (q) => q.eq("actorId", userId))
      .collect();
    for (const row of events) await ctx.db.patch(row._id, { actorId: undefined });

    const staffRows = await ctx.db
      .query("formStaff")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    for (const row of staffRows) await ctx.db.delete(row._id);

    const stepUps = await ctx.db
      .query("passkeyStepUps")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    for (const row of stepUps) await ctx.db.delete(row._id);

    const broadcasts = await ctx.db.query("broadcasts").collect();
    for (const row of broadcasts) {
      if (row.createdBy === userId) await ctx.db.delete(row._id);
    }
    const opEvents = await ctx.db.query("operatorEvents").collect();
    for (const row of opEvents) {
      if (row.operatorUserId === userId) await ctx.db.delete(row._id);
    }

    await ctx.db.delete(userId);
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
    operatorFormId: v.optional(v.id("forms")),
    operatorStaffRole: v.optional(v.union(v.literal("operator"), v.literal("lead"))),
    operatorAllowedActions: v.optional(v.array(operatorActionValidator)),
    operatorAllowedLocationIds: v.optional(v.array(v.id("formLocations"))),
    operatorAllStations: v.optional(v.boolean()),
  },
  returns: v.id("invites"),
  handler: async (
    ctx,
    { email, role, operatorFormId, operatorStaffRole, operatorAllowedActions, operatorAllowedLocationIds, operatorAllStations },
  ) => {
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
    if (role === "operator") {
      if (!operatorFormId) throw new Error("Operator invites need a form");
      if ((await ctx.db.get("forms", operatorFormId)) === null) {
        throw new Error("Form not found");
      }
      for (const locationId of operatorAllowedLocationIds ?? []) {
        const loc = await ctx.db.get("formLocations", locationId);
        if (!loc || loc.formId !== operatorFormId) {
          throw new Error("Allowed location does not belong to this form");
        }
      }
    }
    const inviteId = await ctx.db.insert("invites", {
      email: normalized,
      role,
      operatorFormId: role === "operator" ? operatorFormId : undefined,
      operatorStaffRole: role === "operator" ? operatorStaffRole : undefined,
      operatorAllowedActions:
        role === "operator" ? operatorAllowedActions : undefined,
      operatorAllowedLocationIds:
        role === "operator" ? operatorAllowedLocationIds : undefined,
      operatorAllStations:
        role === "operator" ? (operatorAllStations ?? false) : undefined,
      createdBy: me._id,
      expiresAt: Date.now() + 30 * DAY_MS,
    });
    await ctx.scheduler.runAfter(0, internal.email.sendInviteEmail, {
      to: normalized,
      role,
      locale: me.preferredLocale,
    });
    return inviteId;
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
      role: roleValidator,
    }),
  ),
  handler: async (ctx) => {
    await requireFormAdminOrSite(ctx);
    const rows = await ctx.db.query("users").take(300);
    const out = [];
    for (const u of rows) {
      // Only pending (promoted on assignment) and operator accounts can
      // take a staff row; admins are implicit leads already.
      if (u.role !== "pending" && u.role !== "operator") continue;
      out.push({
        _id: u._id,
        name: u.name,
        email: await primaryEmail(ctx, u._id),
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

/** Form admins assigned to one form (site admins only manage assignments). */
export const listFormAdmins = query({
  args: { formId: v.id("forms") },
  returns: v.array(
    v.object({
      _id: v.id("formAdmins"),
      userId: v.id("users"),
      name: v.union(v.string(), v.null()),
      email: v.union(v.string(), v.null()),
    }),
  ),
  handler: async (ctx, { formId }) => {
    await requireSiteAdmin(ctx);
    const rows = await ctx.db
      .query("formAdmins")
      .withIndex("by_form_user", (q) => q.eq("formId", formId))
      .take(200);
    const out = [];
    for (const r of rows) {
      const user = await ctx.db.get("users", r.userId);
      out.push({
        _id: r._id,
        userId: r.userId,
        name: user?.name ?? null,
        email: await primaryEmail(ctx, r.userId),
      });
    }
    return out;
  },
});

/** Assign a form_admin (or pending user being promoted) to one form. */
export const assignFormAdmin = mutation({
  args: { formId: v.id("forms"), userId: v.id("users") },
  returns: v.id("formAdmins"),
  handler: async (ctx, { formId, userId }) => {
    const me = await requireSiteAdmin(ctx);
    if ((await ctx.db.get("forms", formId)) === null) {
      throw new Error("Form not found");
    }
    const user = await ctx.db.get("users", userId);
    if (!user) throw new Error("User not found");
    if (user.role === "pending") {
      await ctx.db.patch(userId, { role: "form_admin" });
    } else if (user.role !== "form_admin") {
      throw new Error("User must be a form admin or pending account");
    }
    const existing = await ctx.db
      .query("formAdmins")
      .withIndex("by_form_user", (q) => q.eq("formId", formId).eq("userId", userId))
      .unique();
    if (existing) return existing._id;
    return await ctx.db.insert("formAdmins", {
      formId,
      userId,
      createdBy: me._id,
      createdAt: Date.now(),
    });
  },
});

export const removeFormAdmin = mutation({
  args: { id: v.id("formAdmins") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    await requireSiteAdmin(ctx);
    await ctx.db.delete(id);
    return null;
  },
});

/** Users eligible for form-admin assignment (form_admin or pending). */
export const listFormAdminCandidates = query({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("users"),
      name: v.optional(v.string()),
      email: v.union(v.string(), v.null()),
      role: roleValidator,
    }),
  ),
  handler: async (ctx) => {
    await requireSiteAdmin(ctx);
    const rows = await ctx.db.query("users").take(500);
    const out = [];
    for (const u of rows) {
      if (u.role !== "form_admin" && u.role !== "pending") continue;
      out.push({
        _id: u._id,
        name: u.name,
        email: await primaryEmail(ctx, u._id),
        role: u.role,
      });
    }
    return out;
  },
});
