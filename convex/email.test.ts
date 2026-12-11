import { describe, expect, it } from "vitest";
import {
  buildBrandedEmail,
  classifyEmail,
  extractLink,
  extractTtlText,
} from "./email";

describe("classifyEmail", () => {
  it("classifies the three library auth emails", () => {
    expect(classifyEmail("Validate your email address", "…")).toBe("verify");
    expect(classifyEmail("Reset your password", "…")).toBe("recovery");
    expect(classifyEmail("Your password was changed", "…")).toBe(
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

  it("translates the TTL to Indonesian", () => {
    expect(extractTtlText(body)).toBe("1 jam");
    expect(extractTtlText("stops working after 10 minutes, x")).toBe("10 menit");
  });
});

describe("buildBrandedEmail", () => {
  const link = "https://osis.farel.is-a.dev/verify-email?code=abc123";

  it("verify email: branded subject, CTA button, fallback link, expiry", () => {
    const { subject, html, text } = buildBrandedEmail(
      "verify",
      link,
      "1 jam",
      "https://osis.farel.is-a.dev",
    );
    expect(subject).toContain("Verifikasi email");
    expect(html).toContain("OSIS SMAN 1 Bantul");
    expect(html).toContain("/logo.webp");
    expect(html).toContain(`href="${link}"`);
    expect(html).toContain("Verifikasi email");
    expect(html).toContain("1 jam");
    expect(text).toContain(link);
    expect(text).not.toContain("Validate your email address");
  });

  it("recovery email: reset CTA + ignore-if-not-you notice", () => {
    const { subject, html } = buildBrandedEmail(
      "recovery",
      "https://osis.farel.is-a.dev/reset-password?code=x",
      "10 menit",
      "https://osis.farel.is-a.dev/",
    );
    expect(subject).toContain("Atur ulang kata sandi");
    expect(html).toContain("Atur ulang kata sandi");
    expect(html).toContain("10 menit");
  });

  it("password-changed notice: no CTA button, warning copy", () => {
    const { subject, html, text } = buildBrandedEmail(
      "passwordChanged",
      null,
      null,
      "https://osis.farel.is-a.dev",
    );
    expect(subject).toContain("diubah");
    expect(html).not.toContain("Verifikasi email</a>");
    expect(text).toContain("Kata sandi akun");
  });
});
