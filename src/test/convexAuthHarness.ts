import { convexTest } from "convex-test";
import { registerCore, sessionIdentity } from "@convex-dev/auth/test";
import { registerPassword } from "@convex-dev/auth/components/password/test";
import {
  registerEmail,
  registerResendStub,
  sentEmails,
} from "@convex-dev/auth/components/email/test";
import { registerPasskey } from "@convex-dev/auth/components/passkey/test";
import { api } from "@/convex/_generated/api";
import schema from "@/convex/schema";

/**
 * Shared convex-test harness for suites that need the real auth components.
 * Every convex-test instance must receive modules rooted at convex/ so the
 * _generated directory is found; the glob is resolved relative to this file.
 */
const modules = import.meta.glob("../../convex/**/*.ts");

export const TEST_ADMIN_EMAIL = "admin@example.com";
export const TEST_ADMIN_NAME = "Site Admin";

export function setupAuthTest() {
  process.env.ADMIN_EMAIL = TEST_ADMIN_EMAIL;
  process.env.ADMIN_NAME = TEST_ADMIN_NAME;
  process.env.RESEND_API_KEY = "test_resend_key";
  process.env.SENDER_EMAIL = "noreply@osis.example.com";
  process.env.SITE_URL = "http://localhost:3000";
  process.env.CONVEX_CLOUD_URL =
    process.env.NEXT_PUBLIC_CONVEX_URL ?? "https://example.convex.cloud";
  const t = convexTest(schema, modules);
  registerCore(t);
  registerEmail(t);
  registerPassword(t);
  registerResendStub(t);
  registerPasskey(t);
  return t;
}

export type AuthTest = ReturnType<typeof setupAuthTest>;

/**
 * Real email+password registration flow against the Resend stub: sign up,
 * follow the emailed verification code using the returned browserSecret, and
 * return a client authenticated with the resulting session identity.
 */
export async function signInAs(
  t: AuthTest,
  email: string,
  password = "correct horse battery staple",
) {
  const client = t.withRequestMetadata({
    ip: "127.0.0.1",
    userAgent: "convex-test",
  });
  const signedUp = await client.mutation(api.auth.signUpWithEmailPassword, {
    email,
    password,
  });
  if (!signedUp.success) throw new Error("signUp failed");
  const emails = await sentEmails(t);
  const last = emails[emails.length - 1];
  const body = `${last?.html ?? ""}\n${last?.text ?? ""}`;
  const match = body.match(/code=([^"&<\s]+)/);
  if (!match) throw new Error("no code in validation email");
  const result = await client.mutation(api.auth.completeSignUpWithEmailPassword, {
    emailCode: decodeURIComponent(match[1] as string),
    browserSecret: signedUp.browserSecret,
  });
  if (result.status !== "complete") {
    throw new Error(`sign-up completion failed: ${JSON.stringify(result)}`);
  }
  return client.withIdentity(sessionIdentity(result.tokens));
}

const roleClientCache = new WeakMap<object, Map<string, Promise<unknown>>>();

/** Sign in a fresh user and patch the profile to the requested role. */
export async function signInAsRole(
  t: AuthTest,
  email: string,
  role: "pending" | "form_admin" | "site_admin" | "operator",
) {
  let perTest = roleClientCache.get(t);
  if (!perTest) {
    perTest = new Map();
    roleClientCache.set(t, perTest);
  }
  const key = `${email}:${role}`;
  const cached = perTest.get(key);
  if (cached) return cached as ReturnType<typeof signInAs>;
  const promise = (async () => {
    const client = await signInAs(t, email);
    const me = await client.query(api.users.getMe, {});
    if (!me) throw new Error("signed-up user has no profile");
    if (role !== "pending") {
      await t.run(async (ctx) => {
        await ctx.db.patch("users", me._id, { role });
      });
    }
    return client;
  })();
  perTest.set(key, promise as Promise<unknown>);
  return promise;
}
