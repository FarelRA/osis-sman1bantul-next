import { describe, expect, it, test } from "vitest";
import {
  classifyEmail,
  extractLink,
  extractTtlText,
  renderBrandedEmail,
  resolveEmailPrefs,
} from "./email";

describe("classifyEmail", () => {
  it("classifies the three library auth emails", () => {
    expect(classifyEmail("Validate your email address", "...")).toBe("verify");
    expect(classifyEmail("Reset your password", "...")).toBe("recovery");
    expect(classifyEmail("Your password was changed", "...")).toBe(
      "passwordChanged",
    );
    expect(classifyEmail("Something else", "no link")).toBe("unknown");
  });
});

describe("extractLink / extractTtlText", () => {
  const body =
    "Open this link to validate your email address:\n\n" +
    "https://osis.farel.is-a.dev/verify-email?code=abc123\n\n" +
    "The link stops working after 1 hour, and works only in the browser you started from.";

  it("extracts the challenge link", () => {
    expect(extractLink(body)).toBe(
      "https://osis.farel.is-a.dev/verify-email?code=abc123",
    );
  });

  it("extracts the raw English TTL (localized at render time)", () => {
    expect(extractTtlText(body)).toBe("1 hour");
    expect(extractTtlText("stops working after 10 minutes, x")).toBe("10 minutes");
  });
});

describe("resolveEmailPrefs", () => {
  const link = "https://osis.farel.is-a.dev/verify-email?code=abc";

  it("profile locale wins over captured prefs", () => {
    const r = resolveEmailPrefs({
      profileLocale: "en",
      pref: { locale: "id", theme: "dark", origin: "https://osis.sman1bantul.sch.id" },
      link,
    });
    expect(r.locale).toBe("en");
    expect(r.theme).toBe("dark");
    expect(r.link).toContain("https://osis.sman1bantul.sch.id/verify-email");
  });

  it("falls back to prefs locale, then id; system theme renders light", () => {
    expect(
      resolveEmailPrefs({
        profileLocale: null,
        pref: { locale: "en", theme: "system", origin: "https://osis.farel.is-a.dev" },
        link,
      }),
    ).toEqual({ locale: "en", theme: "light", link });
    expect(resolveEmailPrefs({ profileLocale: null, pref: null, link })).toEqual({
      locale: "id",
      theme: "light",
      link,
    });
  });

  it("never rewrites the link to a non-allowlisted origin", () => {
    const r = resolveEmailPrefs({
      profileLocale: null,
      pref: { locale: "id", theme: "light", origin: "https://evil.example.com" },
      link,
    });
    expect(r.link).toBe(link);
  });
});

describe("renderBrandedEmail", () => {
  const link = "https://osis.sman1bantul.sch.id/verify-email?code=abc123";

  it("renders every kind/locale/theme variant with tokens substituted", () => {
    for (const kind of ["verify", "recovery", "passwordChanged"] as const) {
      for (const locale of ["id", "en"] as const) {
        for (const theme of ["light", "dark"] as const) {
          const out = renderBrandedEmail(kind, locale, theme, link, "1 jam");
          expect(out, `${kind}:${locale}:${theme}`).not.toBeNull();
          expect(out!.subject).toContain("OSIS SMAN 1 Bantul");
          expect(out!.html).not.toContain("__OSIS_LINK__");
          expect(out!.html).not.toContain("__OSIS_TTL__");
          if (kind !== "passwordChanged") {
            expect(out!.html).toContain("osis.sman1bantul.sch.id/verify-email");
            expect(out!.text).toContain("osis.sman1bantul.sch.id");
          }
        }
      }
    }
  });

  it("localizes the TTL per recipient language", () => {
    const en = renderBrandedEmail("verify", "en", "light", link, "1 hour");
    const id = renderBrandedEmail("verify", "id", "light", link, "1 hour");
    expect(en!.html).toContain("valid for 1 hour");
    expect(en!.html).not.toContain("1 jam");
    expect(id!.html).toContain("berlaku 1 jam");
  });

  it("dark variant differs from light", () => {
    const light = renderBrandedEmail("verify", "id", "light", link, "1 jam");
    const dark = renderBrandedEmail("verify", "id", "dark", link, "1 jam");
    expect(light!.html).not.toBe(dark!.html);
    expect(dark!.html).toContain("rgb(11,17,32)");
  });
});

import { convexTest } from "convex-test";
import { registerCore } from "@convex-dev/auth/test";
import { registerPassword } from "@convex-dev/auth/components/password/test";
import {
  registerEmail,
  registerResendStub,
  sentEmails,
} from "@convex-dev/auth/components/email/test";
import { api } from "./_generated/api";
import schema from "./schema";

function setupConvexTest() {
  process.env.ADMIN_EMAIL = "admin@example.com";
  process.env.ADMIN_NAME = "Site Admin";
  process.env.RESEND_API_KEY = "test_resend_key";
  process.env.SENDER_EMAIL = "noreply@osis.example.com";
  process.env.SITE_URL = "http://localhost:3000";
  process.env.CONVEX_CLOUD_URL =
    process.env.NEXT_PUBLIC_CONVEX_URL ?? "https://example.convex.cloud";
  const t = convexTest(schema, import.meta.glob("./**/*.ts"));
  registerCore(t);
  registerEmail(t);
  registerPassword(t);
  registerResendStub(t);
  return t;
}

describe("personalized auth emails (convex-test)", () => {
  test("registration prefs personalize the verification email", async () => {
    const t = setupConvexTest();
    const client = t.withRequestMetadata({
      ip: "127.0.0.1",
      userAgent: "convex-test",
    });
    // As the client does at register submit, before signUp sends mail.
    await client.mutation(api.email.rememberEmailPreferences, {
      email: "Parent@Example.com",
      locale: "en",
      theme: "dark",
      origin: "https://osis.sman1bantul.sch.id",
    });
    const signedUp = await client.mutation(api.auth.signUpWithEmailPassword, {
      email: "parent@example.com",
      password: "correct horse battery staple",
    });
    expect(signedUp.success).toBe(true);

    const emails = await sentEmails(t);
    const last = emails[emails.length - 1];
    expect(last).toBeTruthy();
    expect(last!.subject).toContain("Verify your email");
    const body = `${last!.html ?? ""}`;
    expect(body).toContain("osis.sman1bantul.sch.id/verify-email");
    expect(body).toContain("rgb(11,17,32)"); // dark theme variant
    expect(last!.text).toContain("osis.sman1bantul.sch.id/verify-email");
  });

  test("rememberEmailPreferences rejects non-allowlisted origins", async () => {
    const t = setupConvexTest();
    await expect(
      t.mutation(api.email.rememberEmailPreferences, {
        email: "a@example.com",
        locale: "id",
        theme: "light",
        origin: "https://evil.example.com",
      }),
    ).rejects.toThrow();
  });
});
