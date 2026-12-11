import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { registerCore, sessionIdentity } from "@convex-dev/auth/test";
import { registerPassword } from "@convex-dev/auth/components/password/test";
import {
  registerEmail,
  registerResendStub,
  sentEmails,
} from "@convex-dev/auth/components/email/test";
import { registerPasskey } from "@convex-dev/auth/components/passkey/test";
import { registerUsername } from "@convex-dev/auth/components/username/test";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

const ADMIN_EMAIL = "admin@example.com";

function setup() {
  process.env.ADMIN_EMAIL = ADMIN_EMAIL;
  process.env.ADMIN_NAME = "Site Admin";
  process.env.RESEND_API_KEY = "test_resend_key";
  process.env.SENDER_EMAIL = "noreply@osis.example.com";
  process.env.SITE_URL = "http://localhost:3000";
  process.env.CONVEX_CLOUD_URL =
    process.env.NEXT_PUBLIC_CONVEX_URL ?? "https://example.convex.cloud";
  process.env.PASSKEY_RP_ID = "localhost";
  process.env.PASSKEY_ORIGIN = "http://localhost:3000";
  const t = convexTest(schema, modules);
  registerCore(t);
  registerEmail(t);
  registerPassword(t);
  registerResendStub(t);
  registerPasskey(t);
  registerUsername(t);
  return t;
}

/** Real magic-link flow against the Resend stub; returns an authed client. */
async function signInAs(t: ReturnType<typeof setup>, email: string) {
  const client = t.withRequestMetadata({
    ip: "127.0.0.1",
    userAgent: "convex-test",
  });
  const signedUp = await client.mutation(api.auth.signUpWithEmailPassword, {
    email,
    password: "correct horse battery staple",
  });
  if (!signedUp.success) throw new Error("signUp failed");
  const emails = await sentEmails(t);
  const last = emails[emails.length - 1];
  const body = `${last?.html ?? ""}\n${last?.text ?? ""}`;
  const match = body.match(/code=([^"&<\s]+)/);
  if (!match) throw new Error("no code in validation email");
  const result = await client.mutation(
    api.auth.completeSignUpWithEmailPassword,
    {
      emailCode: decodeURIComponent(match[1] as string),
      browserSecret: signedUp.browserSecret,
    },
  );
  if (result.status !== "complete") {
    throw new Error(`sign-up completion failed: ${JSON.stringify(result)}`);
  }
  return client.withIdentity(sessionIdentity(result.tokens));
}

describe("magic-link auth + roles", () => {
  test("bootstrap ADMIN_EMAIL claims site_admin on first sign-in", async () => {
    const t = setup();
    const asAdmin = await signInAs(t, ADMIN_EMAIL);
    const role = await asAdmin.mutation(api.users.claimRole, {});
    expect(role).toBe("site_admin");
    const me = await asAdmin.query(api.users.getMe, {});
    expect(me?.email).toBe(ADMIN_EMAIL);
    expect(me?.role).toBe("site_admin");
  });

  test("unknown email stays pending; admin promotes; invite claims operator", async () => {
    const t = setup();
    const asAdmin = await signInAs(t, ADMIN_EMAIL);
    await asAdmin.mutation(api.users.claimRole, {});

    const asGuest = await signInAs(t, "guest@example.com");
    expect(await asGuest.mutation(api.users.claimRole, {})).toBe("pending");
    const guestMe = await asGuest.query(api.users.getMe, {});
    expect(guestMe?.role).toBe("pending");

    // Pending user cannot use admin mutations.
    await expect(
      asGuest.mutation(api.users.setUserRole, {
        userId: guestMe!._id,
        role: "site_admin",
      }),
    ).rejects.toThrow();

    // Admin promotes the guest directly.
    await asAdmin.mutation(api.users.setUserRole, {
      userId: guestMe!._id,
      role: "form_admin",
    });
    expect((await asGuest.query(api.users.getMe, {}))?.role).toBe("form_admin");

    // Invite flow: new operator claims invited role once.
    await asAdmin.mutation(api.users.createInvite, {
      email: "Operator@Example.com",
      role: "operator",
    });
    const asOp = await signInAs(t, "operator@example.com");
    expect(await asOp.mutation(api.users.claimRole, {})).toBe("operator");
    // Second claim is a no-op (role already set, invite consumed).
    expect(await asOp.mutation(api.users.claimRole, {})).toBe("operator");
  });

  test("site admin cannot demote themselves; setPreferredLocale is per-user", async () => {
    const t = setup();
    const asAdmin = await signInAs(t, ADMIN_EMAIL);
    await asAdmin.mutation(api.users.claimRole, {});
    const me = await asAdmin.query(api.users.getMe, {});
    await expect(
      asAdmin.mutation(api.users.setUserRole, {
        userId: me!._id,
        role: "operator",
      }),
    ).rejects.toThrow();

    await asAdmin.mutation(api.users.setPreferredLocale, { locale: "en" });
    expect((await asAdmin.query(api.users.getMe, {}))?.preferredLocale).toBe(
      "en",
    );
  });

  test("createInvite validates email and rejects duplicates while active", async () => {
    const t = setup();
    const asAdmin = await signInAs(t, ADMIN_EMAIL);
    await asAdmin.mutation(api.users.claimRole, {});
    await expect(
      asAdmin.mutation(api.users.createInvite, {
        email: "not-an-email",
        role: "operator",
      }),
    ).rejects.toThrow();
    await asAdmin.mutation(api.users.createInvite, {
      email: "dup@example.com",
      role: "operator",
    });
    await expect(
      asAdmin.mutation(api.users.createInvite, {
        email: "dup@example.com",
        role: "form_admin",
      }),
    ).rejects.toThrow();
  });
});

describe("passkey method wiring", () => {
  test("malformed username is rejected before any ceremony", async () => {
    const t = setup();
    const result = await t.mutation(
      api.auth.startSignInWithUsernamePasskey,
      { username: " alice " },
    );
    expect(result.success).toBe(false);
  });
});
