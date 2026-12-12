import { describe, expect, it } from "vitest";
import { register } from "@convex-dev/rate-limiter/test";
import {
  classifyEmail,
  extractLink,
  extractTtlText,
  normalizeEmail,
  renderBrandedEmail,
  resolveEmailPrefs,
  translateDuration,
} from "./email";
import { setupAuthTest, signInAsRole } from "@/test/convexAuthHarness";
import { api, internal } from "./_generated/api";
import { sentEmails } from "@convex-dev/auth/components/email/test";

describe("classifyEmail", () => {
  it("subject-based classification wins first", () => {
    expect(classifyEmail("Your password was changed", "")).toBe("passwordChanged");
    expect(classifyEmail("Reset your password", "anything")).toBe("recovery");
    expect(classifyEmail("Validate your email address", "")).toBe("verify");
  });

  it("text-based classification by link path", () => {
    expect(classifyEmail("Whatever", "go to https://x.id/verify-email?code=1")).toBe("verify");
    expect(classifyEmail("Whatever", "go to https://x.id/reset-password?code=1")).toBe("recovery");
  });

  it("passwordChanged and recovery subjects take precedence over text paths", () => {
    expect(classifyEmail("Your password was changed", "/verify-email")).toBe("passwordChanged");
    expect(classifyEmail("Reset your password", "/verify-email")).toBe("recovery");
  });

  it("unknown subjects and texts stay unknown", () => {
    expect(classifyEmail("Hello", "plain body")).toBe("unknown");
    expect(classifyEmail("", "")).toBe("unknown");
  });
});

describe("extractLink", () => {
  it("extracts the first URL and strips a trailing sentence dot or comma", () => {
    expect(extractLink("Open https://osis.farel.is-a.dev/verify-email?code=abc. Thanks")).toBe(
      "https://osis.farel.is-a.dev/verify-email?code=abc",
    );
    expect(extractLink("Open https://x.id/a, then rest")).toBe("https://x.id/a");
  });

  it("returns null when there is no URL", () => {
    expect(extractLink("no links here")).toBeNull();
    expect(extractLink("")).toBeNull();
  });

  it("keeps query strings intact and stops at whitespace and quotes", () => {
    expect(extractLink('x "https://x.id/p?a=1&b=2" y')).toBe("https://x.id/p?a=1&b=2");
  });
});

describe("extractTtlText and translateDuration", () => {
  it("extracts the duration phrase", () => {
    expect(extractTtlText("This link stops working after 1 hour, do not share")).toBe("1 hour");
    expect(extractTtlText("stops working after 10 minutes, hurry")).toBe("10 minutes");
  });

  it("returns null without the marker or trailing comma", () => {
    expect(extractTtlText("nothing here")).toBeNull();
    expect(extractTtlText("stops working after 1 hour")).toBeNull();
  });

  it("translates minutes and hours in plural and singular", () => {
    expect(translateDuration("10 minutes")).toBe("10 menit");
    expect(translateDuration("1 minute")).toBe("1 menit");
    expect(translateDuration("2 hours")).toBe("2 jam");
    expect(translateDuration("1 hour")).toBe("1 jam");
    expect(translateDuration("7 days")).toBe("7 days");
  });
});

describe("resolveEmailPrefs", () => {
  const pref = { locale: "en", theme: "dark", origin: "https://osis.sman1bantul.sch.id" };

  it("valid profile locale wins over prefs; invalid profile locale falls through", () => {
    expect(resolveEmailPrefs({ profileLocale: "id", pref, link: null }).locale).toBe("id");
    expect(resolveEmailPrefs({ profileLocale: "en", pref: { ...pref, locale: "id" }, link: null }).locale).toBe("en");
    expect(resolveEmailPrefs({ profileLocale: "fr", pref, link: null }).locale).toBe("en");
    expect(resolveEmailPrefs({ profileLocale: undefined, pref: null, link: null }).locale).toBe("id");
  });

  it("dark theme only when pref is exactly dark; system renders light", () => {
    expect(resolveEmailPrefs({ profileLocale: null, pref, link: null }).theme).toBe("dark");
    expect(resolveEmailPrefs({ profileLocale: null, pref: { ...pref, theme: "system" }, link: null }).theme).toBe("light");
    expect(resolveEmailPrefs({ profileLocale: null, pref: null, link: null }).theme).toBe("light");
  });

  it("rewrites link origin to an allowlisted captured origin, preserving path and query", () => {
    const out = resolveEmailPrefs({
      profileLocale: null,
      pref,
      link: "https://osis.farel.is-a.dev/verify-email?code=xyz#frag",
    });
    expect(out.link).toBe("https://osis.sman1bantul.sch.id/verify-email?code=xyz#frag");
  });

  it("never rewrites to a non-allowlisted origin and keeps malformed links untouched", () => {
    const evil = { locale: "id", theme: "light", origin: "https://evil.example" };
    expect(
      resolveEmailPrefs({ profileLocale: null, pref: evil, link: "https://osis.farel.is-a.dev/verify-email" }).link,
    ).toBe("https://osis.farel.is-a.dev/verify-email");
    expect(resolveEmailPrefs({ profileLocale: null, pref, link: "not a url" }).link).toBe("not a url");
    expect(resolveEmailPrefs({ profileLocale: null, pref: null, link: "https://x.id/a" }).link).toBe("https://x.id/a");
  });
});

describe("renderBrandedEmail edge cases", () => {
  it("null link and null ttl substitute empty strings", () => {
    const out = renderBrandedEmail("verify", "id", "light", null, null);
    expect(out).not.toBeNull();
    expect(out?.html).not.toContain("__OSIS_LINK__");
    expect(out?.html).not.toContain("__OSIS_TTL__");
  });

  it("escapes html metacharacters in the link for html but not text", () => {
    const link = "https://x.id/?a=1&b=<2>";
    const out = renderBrandedEmail("verify", "en", "light", link, "1 hour");
    expect(out?.html).toContain("&amp;");
    expect(out?.html).not.toContain(link);
    expect(out?.text).toContain(link);
  });

  it("normalizeEmail in email.ts matches lowercase trim behavior", () => {
    expect(normalizeEmail("  A@B.ID ")).toBe("a@b.id");
  });
});

describe("rememberEmailPreferences", () => {
  it("inserts then updates a single row per normalized email", async () => {
    const t = setupAuthTest();
    register(t);
    await t.mutation(api.email.rememberEmailPreferences, {
      email: "User@Example.com",
      locale: "en",
      theme: "dark",
      origin: "https://osis.sman1bantul.sch.id",
    });
    await t.mutation(api.email.rememberEmailPreferences, {
      email: "user@example.com",
      locale: "id",
      theme: "light",
      origin: "http://localhost:3000",
    });
    const rows = await t.run(async (ctx) => ctx.db.query("emailPreferences").collect());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ email: "user@example.com", locale: "id", theme: "light" });
  });

  it("silently ignores emails without @", async () => {
    const t = setupAuthTest();
    register(t);
    await t.mutation(api.email.rememberEmailPreferences, {
      email: "bukan-email",
      locale: "id",
      theme: "light",
      origin: "http://localhost:3000",
    });
    expect(await t.run(async (ctx) => ctx.db.query("emailPreferences").collect())).toEqual([]);
  });
});

describe("sendBrandedEmail end to end", () => {
  const sendArgs = (overrides: Record<string, unknown>) => ({
    options: { initialBackoffMs: 0, retryAttempts: 0, apiKey: "test", testMode: true },
    from: "Site <noreply@osis.example.com>",
    to: ["user@example.com"],
    ...overrides,
  });

  it("passes unknown email kinds through untouched", async () => {
    const t = setupAuthTest();
    register(t);
    await t.mutation(internal.email.sendBrandedEmail, sendArgs({
      subject: "Halo dari OSIS",
      text: "plain body",
      html: "<p>plain body</p>",
    }));
    const emails = await sentEmails(t);
    const last = emails[emails.length - 1];
    expect(last?.subject).toContain("Halo dari OSIS");
  });

  it("personalizes a known recipient: profile locale wins, pref origin rewrites the link", async () => {
    const t = setupAuthTest();
    register(t);
    await signInAsRole(t, "user@example.com", "pending");
    // Capture English + dark + school origin prefs, but the profile locale
    // is id, so the subject must be Indonesian while theme/origin follow prefs.
    await t.mutation(api.email.rememberEmailPreferences, {
      email: "user@example.com",
      locale: "en",
      theme: "dark",
      origin: "https://osis.sman1bantul.sch.id",
    });
    const client = t.withRequestMetadata({ ip: "127.0.0.1", userAgent: "convex-test" });
    await client.mutation(internal.email.sendBrandedEmail, sendArgs({
      subject: "Validate your email address",
      text: "Verify: https://osis.farel.is-a.dev/verify-email?code=abc123 . This link stops working after 1 hour, please hurry.",
      html: "<p>library html</p>",
    }));
    const emails = await sentEmails(t);
    const last = emails[emails.length - 1];
    expect(last?.subject).not.toContain("Validate your email");
    expect(`${last?.html ?? ""}${last?.text ?? ""}`).toContain("osis.sman1bantul.sch.id/verify-email?code=abc123");
    expect(`${last?.html ?? ""}`).toContain("rgb(11,17,32)");
    expect(`${last?.text ?? ""}`).toContain("1 jam");
  });
});

describe("sendInviteEmail", () => {
  it("sends the branded invite with the localized role label and login link", async () => {
    const t = setupAuthTest();
    register(t);
    await t.mutation(internal.email.sendInviteEmail, {
      to: "calon@example.com",
      role: "form_admin",
      locale: "id",
    });
    const emails = await sentEmails(t);
    const last = emails[emails.length - 1];
    expect(last?.to).toContain("calon@example.com");
    expect(last?.subject).toContain("Admin Formulir");
    expect(`${last?.html ?? ""}`).toContain("/login");
    expect(`${last?.html ?? ""}`).not.toContain("__OSIS_ROLE__");
    expect(`${last?.text ?? ""}`).toContain("Admin Formulir");
  });
});

describe("rememberEmailPreferences anti-poisoning", () => {
  it("refuses pref overwrites for a verified account from a different caller", async () => {
    const t = setupAuthTest();
    register(t);
    await signInAsRole(t, "owner@example.com", "pending");
    const anon = t.withRequestMetadata({ ip: "203.0.113.9", userAgent: "test" });
    await expect(
      anon.mutation(api.email.rememberEmailPreferences, {
        email: "owner@example.com",
        locale: "en",
        theme: "dark",
        origin: "http://localhost:3000",
      }),
    ).rejects.toThrow(/belong to its account owner/);
  });
});
