import { v, ConvexError } from "convex/values";
import { mutation, query } from "./_generated/server";
import { env } from "./_generated/server";
import { components } from "./_generated/api";
import { requireSignedIn } from "./lib/authz";

/**
 * Passkey enrolment for email+password accounts (owner directive:
 * register with email+password, then acquire a passkey on the SAME account,
 * then sign in with email+passkey). The library's own add-passkey flow
 * requires re-authenticating with an existing passkey, so it cannot add a
 * first passkey to a password account; this module composes the component
 * primitives directly instead, gated by (a) a signed-in session and
 * (b) fresh password verification (step-up), and binds username=email so
 * the standard username+passkey sign-in accepts the email as identifier.
 */

const rpId = () => env.PASSKEY_RP_ID ?? "localhost";
const origins = () =>
  env.PASSKEY_ORIGIN?.split(",").map((s) => s.trim()).filter(Boolean) ?? [
    "http://localhost:3000",
  ];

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
  usernameBound: v.boolean(),
});

export const startEnrollPasskey = mutation({
  args: { password: v.string() },
  returns: creationOptionsValidator,
  handler: async (ctx, { password }) => {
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

    // Bind username=email so email+passkey sign-in resolves this account.
    let usernameBound = false;
    if (email) {
      const bound = await ctx.runMutation(
        components.authUsername.public.setUsername,
        { userId, username: email },
      );
      usernameBound = bound.success;
    }

    const start = await ctx.runMutation(
      components.authPasskey.registration.startRegistrationForExistingUser,
      { verifiedUserId: userId },
    );

    return {
      challenge: start.challenge,
      userHandle: start.userHandle,
      rpId: rpId(),
      rpName: "OSIS SMAN 1 Bantul",
      userName: email ?? profile.name ?? userId,
      excludeCredentials: start.excludeCredentials,
      usernameBound,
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
    name: v.optional(v.string()),
  },
  returns: finishResultValidator,
  handler: async (ctx, { response, name }) => {
    const profile = await requireSignedIn(ctx);
    const result = await ctx.runMutation(
      components.authPasskey.registration
        ._internal_dangerous_finishRegistrationForExistingUser,
      {
        response,
        expectedRpId: rpId(),
        expectedOrigin: origins(),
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
