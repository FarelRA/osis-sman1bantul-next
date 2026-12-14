import type { GenericMutationCtx, GenericQueryCtx } from "convex/server";
import { ConvexError } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import type { DataModel } from "../_generated/dataModel";
import type { Role } from "./validators";

export type Ctx = GenericQueryCtx<DataModel> | GenericMutationCtx<DataModel>;

export async function getCurrentUserId(ctx: Ctx) {
  return await getAuthUserId(ctx);
}

export async function getCurrentProfile(ctx: Ctx) {
  const userId = await getAuthUserId(ctx);
  if (userId === null) return null;
  return await ctx.db.get("users", userId);
}

/** Throws unless signed in. Returns the profile row. */
export async function requireSignedIn(ctx: Ctx) {
  const profile = await getCurrentProfile(ctx);
  if (profile === null) {
    throw new ConvexError({ code: "UNAUTHENTICATED", message: "Sign in required" });
  }
  return profile;
}

/** Throws unless signed in with one of the given roles. */
export async function requireRole(ctx: Ctx, roles: Role[]) {
  const profile = await requireSignedIn(ctx);
  if (!roles.includes(profile.role)) {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: `Requires role: ${roles.join(" | ")}`,
    });
  }
  return profile;
}

export async function requireSiteAdmin(ctx: Ctx) {
  return requireRole(ctx, ["site_admin"]);
}

export async function requireFormAdminOrSite(ctx: Ctx) {
  return requireRole(ctx, ["site_admin", "form_admin"]);
}

/**
 * Per-form form-admin scope (owner decision 2026-12-15): site_admin
 * bypasses; form_admin must hold a formAdmins assignment for the form.
 * Unscoped call sites keep requireFormAdminOrSite (role gate only);
 * every form-scoped entry point must use requireFormAdminForForm.
 */
export async function isFormAdminFor(
  ctx: Ctx,
  profileId: import("../_generated/dataModel").Id<"users">,
  role: Role,
  formId: import("../_generated/dataModel").Id<"forms">,
): Promise<boolean> {
  if (role === "site_admin") return true;
  if (role !== "form_admin") return false;
  const row = await ctx.db
    .query("formAdmins")
    .withIndex("by_form_user", (q) => q.eq("formId", formId).eq("userId", profileId))
    .unique();
  return row !== null;
}

export async function requireFormAdminForForm(
  ctx: Ctx,
  formId: import("../_generated/dataModel").Id<"forms">,
) {
  const profile = await requireFormAdminOrSite(ctx);
  if (
    profile.role === "form_admin" &&
    !(await isFormAdminFor(ctx, profile._id, profile.role, formId))
  ) {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: "You are not assigned as an admin of this form",
    });
  }
  return profile;
}

/** Form ids a form_admin may manage ([] for other roles except site_admin = null/all). */
export async function assignedFormIdsFor(
  ctx: Ctx,
  profileId: import("../_generated/dataModel").Id<"users">,
  role: Role,
): Promise<Array<import("../_generated/dataModel").Id<"forms">> | null> {
  if (role === "site_admin") return null;
  if (role !== "form_admin") return [];
  const rows = await ctx.db
    .query("formAdmins")
    .withIndex("by_user", (q) => q.eq("userId", profileId))
    .take(500);
  return rows.map((r) => r.formId);
}

/**
 * Staff scope for a form: site_admin and form_admin always count as lead
 * (staff row null); an operator-role user only via an active formStaff row
 * for that form. Lead means any action/location plus console management
 * (locations, broadcasts, desk numbers, staff of that form).
 */
export async function getFormStaff(
  ctx: Ctx,
  formId: import("../_generated/dataModel").Id<"forms">,
) {
  const profile = await getCurrentProfile(ctx);
  if (profile === null) return null;
  if (profile.role === "site_admin") {
    return { profile, staff: null as null, isLead: true };
  }
  if (profile.role === "form_admin") {
    // Scoped: a form_admin is lead only on assigned forms.
    return (await isFormAdminFor(ctx, profile._id, profile.role, formId))
      ? { profile, staff: null as null, isLead: true }
      : null;
  }
  // A staff row alone is not enough: the global role must still be
  // operator, so demoting a user in user management takes effect even
  // if the staff row was left active.
  if (profile.role !== "operator") return null;
  const staff = await ctx.db
    .query("formStaff")
    .withIndex("by_form_user", (q) => q.eq("formId", formId).eq("userId", profile._id))
    .unique();
  if (staff === null || !staff.active) return null;
  return { profile, staff, isLead: staff.role === "lead" };
}

export async function requireFormStaff(
  ctx: Ctx,
  formId: import("../_generated/dataModel").Id<"forms">,
) {
  const result = await getFormStaff(ctx, formId);
  if (result === null) {
    throw new ConvexError({ code: "FORBIDDEN", message: "Not staff for this form" });
  }
  return result;
}

