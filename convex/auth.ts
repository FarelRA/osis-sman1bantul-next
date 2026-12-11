import { components, internal } from "./_generated/api";
import { env } from "./_generated/server";
import { setupConvexAuth } from "@convex-dev/auth/server";
import { setupEmailMagicLink } from "@convex-dev/auth/methods/email-magic-link/server";
import { setupUsernamePasskey } from "@convex-dev/auth/methods/username-passkey/server";

// Magic-link sign-in (Convex Auth v2). Invite gating happens AFTER account
// creation: new users start as role "pending" and claim site_admin (bootstrap
// email) or an invited role via users.claimRole — createUser never sees the
// email in this API, so it must not invent privileges. See users.ts.
const SITE_URL = env.SITE_URL ?? "http://localhost:3000";

const auth = setupConvexAuth({ component: components.auth });

export const { signOut, refreshSession, isAuthenticated } = auth;

export const { sendEmailMagicLink, signInWithEmailMagicLink } =
  setupEmailMagicLink(auth, {
    component: components.authEmail,
    emailSender: {
      kind: "resend",
      sendEmail: components.resend.lib.sendEmail,
      apiKey: env.RESEND_API_KEY,
      from: `${env.SENDER_NAME ?? "OSIS SMAN 1 Bantul"} <${env.SENDER_EMAIL}>`,
    },
    // Landing page (outside [locale]; see src/app/sign-in-with-link)
    url: `${SITE_URL}/sign-in-with-link`,
  }).attachUserCallbacks({
    createUser: internal.users.createUser,
    onSignIn: internal.users.onSignIn,
  });

// Passkeys (username-first, Convex Auth v2 default method) alongside magic
// link. NOTE: passkey accounts are separate users rows (pending until a site
// admin promotes them) — the library's passkey management does not compose
// with magic-link accounts (cannot add a first passkey to an email account),
// so v1 passkeys are a sign-in/up method, not enrolment onto email accounts.
// rpId is per-deployment static: canonical host only (farel.is-a.dev in
// prod); the school-proxy host uses magic link (host-agnostic).
export const {
  startSignInWithUsernamePasskey,
  startAutofillSignInWithUsernamePasskey,
  finishSignUpWithUsernamePasskey,
  finishSignInWithUsernamePasskey,
  listPasskeys,
  renamePasskey,
  startAddPasskey,
  verifyAddPasskey,
  finishAddPasskey,
  startRemovePasskey,
  finishRemovePasskey,
} = setupUsernamePasskey(auth, {
  component: components.authPasskey,
  usernameComponent: components.authUsername,
  rpId: env.PASSKEY_RP_ID ?? "localhost",
  rpName: "OSIS SMAN 1 Bantul",
  origin: env.PASSKEY_ORIGIN?.split(",").map((s) => s.trim()) ?? [
    "http://localhost:3000",
  ],
}).attachUserCallbacks({
  createUser: internal.users.createUser,
  onSignIn: internal.users.onSignIn,
});
