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

