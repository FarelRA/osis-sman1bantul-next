import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { Ctx } from "./authz";

/** 128-bit random token (base64url-ish hex). Stored only as SHA-256 hash. */
export function newRawToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function newRegistrationCode(): string {
  const bytes = new Uint8Array(5);
  crypto.getRandomValues(bytes);
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `REG-${hex.toUpperCase()}`;
}

export async function hashToken(raw: string): Promise<string> {
  const data = new TextEncoder().encode(raw);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function getRegistrationByCode(
  ctx: Ctx,
  code: string,
): Promise<Doc<"registrations"> | null> {
  return await ctx.db
    .query("registrations")
    .withIndex("by_code", (q) => q.eq("code", code))
    .unique();
}

/** Verify a claim token against a registration; generic error on mismatch. */
export async function requireClaim(
  ctx: Ctx,
  code: string,
  claimToken: string,
): Promise<Doc<"registrations">> {
  const reg = await getRegistrationByCode(ctx, code);
  const hash = await hashToken(claimToken);
  if (!reg || reg.claimTokenHash !== hash) {
    throw new ConvexError({
      code: "UNAUTHORIZED_CLAIM",
      message: "Invalid registration link or code",
    });
  }
  return reg;
}
