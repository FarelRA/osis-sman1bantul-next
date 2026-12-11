import { components, internal } from "./_generated/api";
import { env } from "./_generated/server";
import { setupConvexAuth } from "@convex-dev/auth/server";
import { setupEmailPassword } from "@convex-dev/auth/methods/email-password/server";
import { setupUsernamePasskey } from "@convex-dev/auth/methods/username-passkey/server";

// Single identity path (owner directive 2026-12-11):
//   register: email + password -> validation link (completeSignUp)
//   login:    email + password
//   then:     enrol a passkey on the SAME account (convex/passkeyEnroll.ts)
//   later:    email + passkey sign-in (email is bound as the passkey username)
// Magic-link sign-in was removed in this rework.
const SITE_URL = env.SITE_URL ?? "http://localhost:3000";

const auth = setupConvexAuth({ component: components.auth });

export const { signOut, refreshSession, isAuthenticated } = auth;

export const {
  signUpWithEmailPassword,
  completeSignUpWithEmailPassword,
  signInWithEmailPassword,
  changePassword,
  startChangeEmail,
  completeChangeEmail,
  startPasswordRecovery,
  checkPasswordRecovery,
  completePasswordRecovery,
} = setupEmailPassword(auth, {
  component: components.authEmail,
  passwordComponent: components.authPassword,
  emailSender: {
    kind: "resend",
    sendEmail: components.resend.lib.sendEmail,
    apiKey: env.RESEND_API_KEY,
    from: `${env.SENDER_NAME ?? "OSIS SMAN 1 Bantul"} <${env.SENDER_EMAIL}>`,
  },
  urls: {
    signUp: `${SITE_URL}/sign-in-with-link`,
    changeEmail: `${SITE_URL}/sign-in-with-link`,
    recovery: `${SITE_URL}/reset-password`,
  },
}).attachUserCallbacks({
  createUser: internal.users.createUser,
  onSignIn: internal.users.onSignIn,
});

// Username+passkey method: sign-in/up ceremonies. Passkey accounts created
// here are separate pending users (admin promotes); email accounts enrol
// passkeys via convex/passkeyEnroll.ts onto the SAME user row, after which
// email-as-username + passkey signs in here. rpId is per-deployment static:
// canonical host only (farel.is-a.dev prod / localhost dev).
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
