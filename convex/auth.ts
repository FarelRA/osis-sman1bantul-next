import { components, internal } from "./_generated/api";
import { env } from "./_generated/server";
import { setupConvexAuth } from "@convex-dev/auth/server";
import { setupEmailPassword } from "@convex-dev/auth/methods/email-password/server";
import {
  createPasskeyFinish,
  type AuthMutationBuilder,
} from "./passkeyMultiOrigin";

// Single identity path (owner directive 2026-12-11):
//   register: email + password -> validation link (completeSignUp)
//   login:    email + password
//   then:     enrol a passkey on the SAME account (convex/passkeyEnroll.ts)
//   later:    email + passkey sign-in (email is bound as the passkey username)
// Magic-link sign-in was removed in this rework.
const SITE_URL = env.SITE_URL ?? "http://localhost:3000";

const auth = setupConvexAuth({ component: components.auth });

// Branded wrapper (convex/email.ts): re-renders the library's text-only
// auth emails as styled OSIS HTML, then forwards to Resend.
const brandedEmailSender: {
  kind: "resend";
  sendEmail: typeof components.resend.lib.sendEmail;
  apiKey: string;
  from: string;
} = {
  kind: "resend",
  sendEmail: internal.email
    .sendBrandedEmail as unknown as typeof components.resend.lib.sendEmail,
  apiKey: env.RESEND_API_KEY,
  from: `${env.SENDER_NAME ?? "OSIS SMAN 1 Bantul"} <${env.SENDER_EMAIL}>`,
};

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
  emailSender: brandedEmailSender,
  urls: {
    signUp: `${SITE_URL}/verify-email`,
    changeEmail: `${SITE_URL}/verify-email`,
    recovery: `${SITE_URL}/reset-password`,
  },
}).attachUserCallbacks({
  createUser: internal.users.createUser,
  onSignIn: internal.users.onSignIn,
});

// Passkey sign-in (finish): the component ceremony with the RP ID derived
// from the allowlisted origin (convex/passkeyMultiOrigin.ts), bound through
// the core's method binder under its own method name; `bindMethod` is
// library-internal until the custom-method API is stable, hence the cast.
// There is no passkey sign-up and no username-passkey method: accounts are
// created by email+password registration only, then enrol a passkey while
// signed in (convex/passkeyEnroll.ts).
const bindableAuth = auth as unknown as {
  bindMethod(args: {
    name: string;
    createUser: unknown;
    onSignIn: unknown;
  }): { authMutation: AuthMutationBuilder };
};
const { authMutation } = bindableAuth.bindMethod({
  name: "passkeyMultiOrigin",
  createUser: internal.users.createUser,
  onSignIn: internal.users.onSignIn,
});

export const finishPasskeySignIn = createPasskeyFinish(authMutation);
