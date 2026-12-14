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

/**
 * Server-side claim cookie (owner decision 2026-12-15): value is
 * `code.claimToken.mac` where mac = SHA-256(claimTokenHash:code:token)
 * truncated. The Next.js server sets it httpOnly after start/redeem
 * and reads it back to seed the wizard; Convex verifies the mac
 * against the current claim hash, so claim rotation (restore redeem)
 * invalidates outstanding cookies automatically. The token inside
 * the cookie is never trusted without the mac check.
 */
export async function claimCookieValue(
  code: string,
  claimToken: string,
  claimTokenHash: string,
): Promise<string> {
  const mac = await hashToken(`${claimTokenHash}:${code}:${claimToken}`);
  return `${code}.${claimToken}.${mac.slice(0, 32)}`;
}

export async function verifyClaimCookie(
  ctx: Ctx,
  cookieValue: string | undefined,
): Promise<{ code: string; claimToken: string } | null> {
  if (!cookieValue) return null;
  const parts = cookieValue.split(".");
  if (parts.length !== 3) return null;
  const [code, claimToken, mac] = parts as [string, string, string];
  const reg = await getRegistrationByCode(ctx, code);
  if (!reg) return null;
  const expected = (await claimCookieValue(code, claimToken, reg.claimTokenHash)).split(".")[2];
  if (!expected || mac !== expected) return null;
  if ((await hashToken(claimToken)) !== reg.claimTokenHash) return null;
  return { code, claimToken };
}
