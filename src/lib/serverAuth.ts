import { setupConvexAuthServer } from "@convex-dev/auth/ssr";
import { api } from "@/convex/_generated/api";

// Dual-host (DECISIONS.md Q1): both public origins are trusted sign-in origins.
const ALLOWED_ORIGINS = [
  "http://localhost:3000",
  "https://osis.farel.is-a.dev",
  "https://osis.sman1bantul.sch.id",
];

export const auth = setupConvexAuthServer({
  convexUrl: process.env.NEXT_PUBLIC_CONVEX_URL!,
  refreshSession: api.auth.refreshSession,
  signOut: api.auth.signOut,
  signIn: [
    api.auth.signInWithEmailPassword,
    api.auth.completeSignUpWithEmailPassword,
    api.auth.completePasswordRecovery,
    api.auth.finishSignUpWithUsernamePasskey,
    api.auth.finishSignInWithUsernamePasskey,
  ],
  cookieOptions: { secure: process.env.NODE_ENV === "production" },
  allowedOrigins: ALLOWED_ORIGINS,
});
