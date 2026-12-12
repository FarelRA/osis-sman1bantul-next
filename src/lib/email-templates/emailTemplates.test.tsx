import { describe, expect, it } from "vitest";
import { render } from "@react-email/render";
import { themed, EMAIL_SITE_URL } from "./OsisEmailLayout";
import { VerifyEmail, VERIFY_SUBJECTS } from "./VerifyEmail";
import { PasswordRecovery, RECOVERY_SUBJECTS } from "./PasswordRecovery";
import { PasswordChangedNotice, PASSWORD_CHANGED_SUBJECTS } from "./PasswordChangedNotice";
import { InviteEmail, INVITE_SUBJECTS } from "./InviteEmail";
import { ChangeEmail, CHANGE_EMAIL_SUBJECTS } from "./ChangeEmail";

describe("themed", () => {
  it("dark returns the dark classes untouched", () => {
    expect(themed("dark", "bg-white text-black", "bg-black text-white")).toBe("bg-black text-white");
  });

  it("light returns the light classes untouched", () => {
    expect(themed("light", "bg-white text-black", "bg-black text-white")).toBe("bg-white text-black");
  });

  it("system prefixes every dark class with dark:", () => {
    expect(themed("system", "bg-white", "bg-black text-white p-4")).toBe(
      "bg-white dark:bg-black dark:text-white dark:p-4",
    );
  });

  it("system preserves spacing in the light classes", () => {
    expect(themed("system", "a  b", "x")).toBe("a  b dark:x");
  });

  it("empty inputs stay empty", () => {
    expect(themed("light", "", "")).toBe("");
    expect(themed("dark", "a", "")).toBe("");
  });
});

describe("subject records", () => {
  it("every kind has distinct non-empty subjects per locale", () => {
    const all = [
      ...Object.values(VERIFY_SUBJECTS),
      ...Object.values(RECOVERY_SUBJECTS),
      ...Object.values(PASSWORD_CHANGED_SUBJECTS),
      ...Object.values(INVITE_SUBJECTS),
      ...Object.values(CHANGE_EMAIL_SUBJECTS),
    ];
    expect(all).toHaveLength(10);
    expect(new Set(all).size).toBe(10);
    for (const s of all) expect(s.trim().length).toBeGreaterThan(0);
  });

  it("subjects are localized, not mixed", () => {
    expect(VERIFY_SUBJECTS.id).toContain("Verifikasi");
    expect(VERIFY_SUBJECTS.en).toContain("Verify");
    expect(RECOVERY_SUBJECTS.en).toContain("Reset your password");
    expect(PASSWORD_CHANGED_SUBJECTS.id).toContain("diubah");
    expect(INVITE_SUBJECTS.id).toContain("Undangan");
    expect(INVITE_SUBJECTS.en).toContain("Invitation");
  });
});

const LINK = "https://osis.farel.is-a.dev/verify-email?code=abc123";

describe("VerifyEmail rendering", () => {
  it("renders link three times (cta, fallback href and text), substituted ttl, logo, and Indonesian copy in light id", async () => {
    const html = await render(
      <VerifyEmail link={LINK} ttl="1 jam" locale="id" theme="light" />,
    );
    expect(html).toContain('lang="id"');
    expect(html.split(LINK)).toHaveLength(4); // CTA href + fallback href + fallback link text
    expect(html).toContain("berlaku 1 jam");
    expect(html).not.toContain("{ttl}");
    expect(html).not.toContain("__OSIS_LINK__");
    expect(html).toContain(`${EMAIL_SITE_URL}/osis-circle.webp`);
    expect(html).toContain("Verifikasi email kamu");
    expect(html).toContain("Jangan balas email ini");
    expect(html).not.toContain("firesale");
  });

  it("english dark variant differs from light and keeps the English ttl", async () => {
    const light = await render(<VerifyEmail link={LINK} ttl="1 hour" locale="en" theme="light" />);
    const dark = await render(<VerifyEmail link={LINK} ttl="1 hour" locale="en" theme="dark" />);
    expect(light).not.toBe(dark);
    expect(dark).toContain('lang="en"');
    expect(dark).toContain("valid for 1 hour");
    expect(dark).not.toContain("1 jam");
    expect(dark).toContain("Please do not reply");
  });

  it("system theme renders successfully with both copies present", async () => {
    const html = await render(<VerifyEmail link={LINK} ttl="10 menit" locale="id" theme="system" />);
    expect(html).toContain(LINK);
    expect(html).toContain("Verifikasi email");
  });
});

describe("PasswordRecovery rendering", () => {
  it("renders the recovery copy and dual links in English", async () => {
    const html = await render(
      <PasswordRecovery link={LINK} ttl="1 hour" locale="en" theme="light" />,
    );
    expect(html.split(LINK)).toHaveLength(4); // CTA href + fallback href + fallback link text
    expect(html).toContain("Reset your password");
    expect(html).toContain("valid for 1 hour");
    expect(html).toContain("Your password stays unchanged");
  });

  it("Indonesian recovery mentions the password stays safe when ignored", async () => {
    const html = await render(
      <PasswordRecovery link={LINK} ttl="1 jam" locale="id" theme="dark" />,
    );
    expect(html).toContain("Kata sandi kamu tetap aman");
    expect(html).toContain("Atur ulang kata sandi");
  });
});

describe("PasswordChangedNotice rendering", () => {
  it("renders without any link and with the security notice", async () => {
    const html = await render(<PasswordChangedNotice locale="id" theme="light" />);
    expect(html).toContain("Kata sandi berhasil diubah");
    expect(html).toContain("Jika ini bukan kamu");
    expect(html).not.toContain("href=");
    const htmlEn = await render(<PasswordChangedNotice locale="en" theme="dark" />);
    expect(htmlEn).toContain("Your password was changed");
    expect(htmlEn).toContain("sign in and change your password again");
  });
});

describe("InviteEmail rendering", () => {
  it("renders role label and link in both locales without leftover tokens", async () => {
    const html = await render(
      <InviteEmail link="https://osis.farel.is-a.dev/login" roleLabel="Admin Formulir" locale="id" theme="light" />,
    );
    expect(html).toContain("Admin Formulir");
    expect(html).toContain("https://osis.farel.is-a.dev/login");
    expect(html).not.toContain("{role}");
    const htmlEn = await render(
      <InviteEmail link="https://osis.farel.is-a.dev/login" roleLabel="Form Admin" locale="en" theme="dark" />,
    );
    expect(htmlEn).toContain("Form Admin");
    expect(htmlEn).not.toContain("{role}");
  });
});

describe("ChangeEmail rendering", () => {
  it("renders the email-change wording (not sign-up wording) in both locales", async () => {
    const idHtml = await render(
      <ChangeEmail link={LINK} ttl="1 jam" locale="id" theme="light" />,
    );
    expect(idHtml).toContain("Konfirmasi perubahan email");
    expect(idHtml).not.toContain("menyelesaikan pendaftaran");
    const enText = await render(
      <ChangeEmail link={LINK} ttl="1 hour" locale="en" theme="dark" />,
      { plainText: true },
    );
    expect(enText).toContain("confirm that your OSIS SMAN 1 Bantul account email is changed");
    expect(enText).toContain(LINK);
  });
});
