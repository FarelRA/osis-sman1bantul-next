import { v, ConvexError } from "convex/values";
import { mutation, query } from "./_generated/server";
import { components } from "./_generated/api";
import { requireSignedIn } from "./lib/authz";
import { rpIdForOrigin } from "./passkeyMultiOrigin";
import { hashToken } from "./lib/claims";

/**
 * Passkey enrolment for email+password accounts (owner directive:
 * register with email+password, then acquire a passkey on the SAME account,
 * then sign in with email+passkey). Enrolment composes the component
 * primitives directly, gated by (a) a signed-in session and (b) fresh
 * password verification (step-up). Sign-in identifies the account by its
 * verified email (passkeyMultiOrigin.ts); the RP ID is derived from the
 * allowlisted origin, so enrolment works on every host.
 */

// RP ID is derived from the allowlisted client origin (see
// passkeyMultiOrigin.ts): enrolment works on every host, one credential
// per origin RP on the same account.

const registrationResponseValidator = v.object({
  id: v.string(),
  rawId: v.string(),
  response: v.object({
    clientDataJSON: v.string(),
    attestationObject: v.string(),
    transports: v.optional(v.array(v.string())),
  }),
  clientExtensionResults: v.object({}),
  type: v.literal("public-key"),
});

const creationOptionsValidator = v.object({
  challenge: v.bytes(),
  userHandle: v.bytes(),
  rpId: v.string(),
  rpName: v.string(),
  userName: v.string(),
  excludeCredentials: v.array(
    v.object({
      id: v.bytes(),
      transports: v.optional(v.array(v.string())),
    }),
  ),
});

export const startEnrollPasskey = mutation({
  args: { password: v.string(), origin: v.string() },
  returns: creationOptionsValidator,
  handler: async (ctx, { password, origin }) => {
    const rpId = rpIdForOrigin(origin);
    const profile = await requireSignedIn(ctx);
    const userId = String(profile._id);

    const verify = await ctx.runMutation(
      components.authPassword.public.verifyPassword,
      { userId, password },
    );
    if (!verify.success) {
      throw new ConvexError({
        code: "WRONG_PASSWORD",
        message: "Password verification failed",
      });
    }

    const email = await ctx.runQuery(
      components.authEmail.verifiedEmails.getPrimaryEmail,
      { userId },
    );
    if (!email) {
      throw new ConvexError({
        code: "EMAIL_VERIFICATION_REQUIRED",
        message: "Passkey enrolment requires a verified email on the account",
      });
    }

    // Bind finish to this password step-up: a short-lived single-use
    // row must exist when finishEnrollPasskey runs.
    const prior = await ctx.db
      .query("passkeyStepUps")
      .withIndex("by_user", (q) => q.eq("userId", profile._id))
      .collect();
    for (const row of prior) await ctx.db.delete(row._id);
    await ctx.db.insert("passkeyStepUps", {
      userId: profile._id,
      expiresAt: Date.now() + 10 * 60 * 1000,
    });

    const start = await ctx.runMutation(
      components.authPasskey.registration.startRegistrationForExistingUser,
      { verifiedUserId: userId },
    );
    // Bind the step-up row to this exact challenge so a finish call
    // must present the matching clientDataJSON challenge.
    const challengeBytes = new Uint8Array(start.challenge);
    let binary = "";
    for (const byte of challengeBytes) binary += String.fromCharCode(byte);
    const challengeB64Url = btoa(binary)
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    const challengeHash = await hashToken(challengeB64Url);
    const rowsNow = await ctx.db
      .query("passkeyStepUps")
      .withIndex("by_user", (q) => q.eq("userId", profile._id))
      .collect();
    for (const row of rowsNow) {
      await ctx.db.patch(row._id, { challengeHash });
    }
    return {
      challenge: start.challenge,
      userHandle: start.userHandle,
      rpId,
      rpName: "OSIS SMAN 1 Bantul",
      userName: email,
      excludeCredentials: start.excludeCredentials,
    };
  },
});

const finishResultValidator = v.object({
  success: v.boolean(),
  passkeyId: v.optional(v.string()),
  error: v.optional(v.string()),
});

export const finishEnrollPasskey = mutation({
  args: {
    response: registrationResponseValidator,
    origin: v.string(),
    name: v.optional(v.string()),
  },
  returns: finishResultValidator,
  handler: async (ctx, { response, origin, name }) => {
    const profile = await requireSignedIn(ctx);
    const expectedRpId = rpIdForOrigin(origin);
    const stepUps = await ctx.db
      .query("passkeyStepUps")
      .withIndex("by_user", (q) => q.eq("userId", profile._id))
      .collect();
    let presentedChallenge = "";
    try {
      const json = JSON.parse(
        atob(
          response.response.clientDataJSON
            .replace(/-/g, "+")
            .replace(/_/g, "/")
            .replace(/=+$/, (m) => m) +
            "=".repeat(
              (4 - (response.response.clientDataJSON.length % 4)) % 4,
            ),
        ),
      ) as { challenge?: string };
      presentedChallenge = json.challenge ?? "";
    } catch {
      presentedChallenge = "";
    }
    const presentedHash = presentedChallenge
      ? await hashToken(presentedChallenge.replace(/=+$/, ""))
      : "";
    const valid = stepUps.some(
      (r) =>
        r.expiresAt > Date.now() &&
        (r.challengeHash === undefined || r.challengeHash === presentedHash),
    );
    for (const row of stepUps) await ctx.db.delete(row._id);
    if (!valid) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Password step-up expired; start enrolment again",
      });
    }
    const result = await ctx.runMutation(
      components.authPasskey.registration
        ._internal_dangerous_finishRegistrationForExistingUser,
      {
        response,
        expectedRpId,
        expectedOrigin: origin,
        verifiedUserId: String(profile._id),
        name,
      },
    );
    if (!result.success) {
      return { success: false, error: result.userError.error };
    }
    return { success: true, passkeyId: result.passkeyId };
  },
});

export const listMyPasskeys = query({
  args: {},
  returns: v.array(
    v.object({
      passkeyId: v.string(),
      name: v.optional(v.string()),
      credentialId: v.string(),
      createdAt: v.number(),
    }),
  ),
  handler: async (ctx) => {
    const profile = await requireSignedIn(ctx);
    return await ctx.runQuery(
      components.authPasskey.registration.listPasskeys,
      { userId: String(profile._id) },
    );
  },
});

export const removeMyPasskey = mutation({
  args: { passkeyId: v.string(), password: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { passkeyId, password }) => {
    const profile = await requireSignedIn(ctx);
    const userId = String(profile._id);
    const verify = await ctx.runMutation(
      components.authPassword.public.verifyPassword,
      { userId, password },
    );
    if (!verify.success) {
      throw new ConvexError({
        code: "WRONG_PASSWORD",
        message: "Password verification failed",
      });
    }
    const result = await ctx.runMutation(
      components.authPasskey.registration.deletePasskey,
      { userId, passkeyId },
    );
    return result.success;
  },
});
