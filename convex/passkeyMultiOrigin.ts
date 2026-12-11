import { v, ConvexError } from "convex/values";
import type {
  GenericDataModel,
  GenericMutationCtx,
} from "convex/server";
import { mutation } from "./_generated/server";
import { components } from "./_generated/api";

/**
 * Multi-origin passkey sign-in (the only passkey path).
 *
 * Why this exists: WebAuthn credentials are scoped to a single RP ID, and
 * the RP ID must be a registrable suffix of the page origin. Our hosts
 * (osis.farel.is-a.dev, osis.sman1bantul.sch.id) share no registrable
 * suffix, so a single static `rpId` can only ever serve one of them. The
 * fix at the right layer: run the passkey component's authentication
 * ceremony (startAuthentication / finishAuthentication, then
 * `completeSignIn` via the method-bound `authMutation` built in auth.ts),
 * deriving the RP ID server-side from an allowlist keyed by the exact
 * client origin. Sign-in identifies the account by its verified email.
 * There is no passkey sign-up because an account is created with email+password
 * (email verification completes registration), its owner logs in, and only
 * then enrols a passkey per origin on the same account (passkeyEnroll.ts).
 */

export const RP_ID_BY_ORIGIN: Record<string, string> = {
  "https://osis.farel.is-a.dev": "farel.is-a.dev",
  "https://www.osis.farel.is-a.dev": "farel.is-a.dev",
  "https://osis.sman1bantul.sch.id": "sman1bantul.sch.id",
  "http://localhost:3000": "localhost",
};

const SIGN_IN_PURPOSE = "usernamePasskey:signIn";
const CEREMONY_TIMEOUT_MS = 540_000; // challenge TTL (10m) minus 60s margin

/** Resolve the RP ID for a client origin against the server allowlist. */
export function rpIdForOrigin(origin: string): string {
  const rpId = RP_ID_BY_ORIGIN[origin];
  if (!rpId) {
    throw new ConvexError({
      code: "INVALID_ORIGIN",
      message: `Passkey origin is not allowed: ${origin}`,
    });
  }
  return rpId;
}

/** Unpadded base64url, the wire encoding of every binary ceremony field. */
export function toBase64URL(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < view.length; i += CHUNK) {
    binary += String.fromCharCode(...view.subarray(i, i + CHUNK));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

type CredentialDescriptor = { id: ArrayBuffer; transports?: string[] };

function descriptorsJSON(credentials: CredentialDescriptor[]) {
  return credentials.map(({ id, transports }) => ({
    id: toBase64URL(id),
    type: "public-key" as const,
    ...(transports !== undefined ? { transports } : {}),
  }));
}

const credentialDescriptorValidator = v.object({
  id: v.string(),
  type: v.literal("public-key"),
  transports: v.optional(v.array(v.string())),
});

const requestOptionsValidator = v.object({
  challenge: v.string(),
  timeout: v.number(),
  rpId: v.string(),
  allowCredentials: v.array(credentialDescriptorValidator),
  userVerification: v.literal("required"),
});

const userErrorValidator = v.object({ error: v.string() });

const startResultValidator = v.union(
  v.object({ success: v.literal(false), userError: userErrorValidator }),
  v.object({
    success: v.literal(true),
    step: v.literal("authenticate"),
    options: requestOptionsValidator,
  }),
);

const authenticationResponseValidator = v.object({
  id: v.string(),
  rawId: v.string(),
  response: v.object({
    clientDataJSON: v.string(),
    authenticatorData: v.string(),
    signature: v.string(),
    userHandle: v.optional(v.string()),
  }),
  clientExtensionResults: v.object({}),
  type: v.literal("public-key"),
});

const tokenBundleValidator = v.object({
  accessToken: v.string(),
  refreshToken: v.string(),
  refreshTokenExpiresAt: v.number(),
  userId: v.string(),
});

const finishSignInResultValidator = v.union(
  v.object({
    status: v.literal("complete"),
    tokens: tokenBundleValidator,
  }),
  v.object({ status: v.literal("error"), userError: userErrorValidator }),
);

/**
 * Start a passkey sign-in for an account identified by its verified email.
 * Accounts exist only via email+password registration, so an unknown or
 * rate-limited lookup is a plain error and never a registration ceremony.
 */
export const startPasskeySignIn = mutation({
  args: { email: v.string(), origin: v.string() },
  returns: startResultValidator,
  handler: async (ctx, { email, origin }) => {
    const rpId = rpIdForOrigin(origin);
    const trimmed = email.trim().toLowerCase();
    if (!trimmed.includes("@")) {
      return { success: false as const, userError: { error: "EMAIL_NOT_FOUND" } };
    }
    const lookup = await ctx.runMutation(
      components.authEmail.verifiedEmails.lookupEmail,
      { email: trimmed },
    );
    if (!lookup.success) {
      return {
        success: false as const,
        userError: { error: lookup.userError.error },
      };
    }
    const { challenge, allowCredentials } = await ctx.runMutation(
      components.authPasskey.authentication.startAuthentication,
      { purpose: SIGN_IN_PURPOSE, userId: lookup.userId },
    );
    return {
      success: true as const,
      step: "authenticate" as const,
      options: {
        challenge: toBase64URL(challenge),
        rpId,
        timeout: CEREMONY_TIMEOUT_MS,
        allowCredentials: descriptorsJSON(allowCredentials),
        userVerification: "required" as const,
      },
    };
  },
});

/** Unbound (discoverable-credential) start for passkey autofill. */
export const startPasskeyAutofill = mutation({
  args: { origin: v.string() },
  returns: v.object({
    success: v.literal(true),
    options: requestOptionsValidator,
  }),
  handler: async (ctx, { origin }) => {
    const rpId = rpIdForOrigin(origin);
    const { challenge } = await ctx.runMutation(
      components.authPasskey.authentication.startAuthentication,
      { purpose: SIGN_IN_PURPOSE },
    );
    return {
      success: true as const,
      options: {
        challenge: toBase64URL(challenge),
        rpId,
        timeout: CEREMONY_TIMEOUT_MS,
        allowCredentials: [],
        userVerification: "required" as const,
      },
    };
  },
});

export interface TokenBundle {
  accessToken: string;
  refreshToken: string;
  refreshTokenExpiresAt: number;
  userId: string;
}

/** The ctx additions our authMutation-bound finish relies on. */
export type FinishCtx = GenericMutationCtx<GenericDataModel> & {
  convexAuth: {
    completeSignIn(args: {
      userId: string;
      profile: Record<string, never>;
      authenticatedBy: unknown;
    }): Promise<TokenBundle>;
  };
};

/**
 * The method-bound mutation builder from `auth.bindMethod` is the standard
 * mutation builder plus the `convexAuth` ctx additions (injected by the
 * library at runtime). We type it as the standard builder and cast the ctx
 * inside the handler, because `bindMethod` is library-internal until the
 * custom-method API is stable (see auth.ts).
 */
export type AuthMutationBuilder = typeof mutation;

/**
 * The finish ceremony, bound to session-minting helpers by the caller
 * (auth.ts creates the builder via `auth.bindMethod`). The result shape
 * ({status:"complete", tokens}) matches what the SSR auth proxy expects so
 * it finds and persists the session the same way as for any method.
 */
export function createPasskeyFinish(authMutation: AuthMutationBuilder) {
  return authMutation({
    args: { origin: v.string(), response: authenticationResponseValidator },
    returns: finishSignInResultValidator,
    handler: async (ctx, { origin, response }) => {
      const actx = ctx as FinishCtx;
      const rpId = rpIdForOrigin(origin);
      const authenticationResult = await ctx.runMutation(
        components.authPasskey.authentication.finishAuthentication,
        {
          purpose: SIGN_IN_PURPOSE,
          expectedRpId: rpId,
          expectedOrigin: origin,
          response,
        },
      );
      if (!authenticationResult.success) {
        return {
          status: "error" as const,
          userError: { error: authenticationResult.userError.error },
        };
      }
      const tokens = await actx.convexAuth.completeSignIn({
        userId: authenticationResult.userId,
        profile: {},
        authenticatedBy: components.authPasskey,
      });
      return { status: "complete" as const, tokens };
    },
  });
}
