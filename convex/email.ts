import { v } from "convex/values";
import { internalMutation, env } from "./_generated/server";
import { components } from "./_generated/api";

/**
 * Branded email sending for every auth email.
 *
 * All auth mail flows through one choke point — the `sendEmail` reference
 * handed to the email-password method (see auth.ts). The library sends
 * text-only templates with a TODO to let apps customize them, so this
 * wrapper keeps the library's subjects/links/TTLs (parsed from its text)
 * and re-renders them as styled OSIS HTML + clean plain text, then forwards
 * to the Resend component. Unknown kinds pass through untouched.
 */

export type EmailKind = "verify" | "recovery" | "passwordChanged" | "unknown";

export function classifyEmail(subject: string, text: string): EmailKind {
  if (subject === "Your password was changed") return "passwordChanged";
  if (subject === "Reset your password") return "recovery";
  if (subject === "Validate your email address" || text.includes("/verify-email")) {
    return "verify";
  }
  if (text.includes("/reset-password")) return "recovery";
  return "unknown";
}

/** Extract the first URL (the challenge link) from a library text body. */
export function extractLink(text: string): string | null {
  const match = text.match(/https?:\/\/[^\s"')]+/);
  return match ? match[0].replace(/[.,]$/, "") : null;
}

/** "10 minutes" -> "10 menit", "1 hour" -> "1 jam", "2 hours" -> "2 jam". */
export function translateDuration(en: string): string {
  return en
    .replace(/minutes/g, "menit")
    .replace(/minute/g, "menit")
    .replace(/hours/g, "jam")
    .replace(/hour/g, "jam");
}

export function extractTtlText(text: string): string | null {
  const match = text.match(/stops working after ([^,]+),/);
  const captured = match?.[1];
  return captured ? translateDuration(captured) : null;
}

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

interface EmailCopy {
  subject: string;
  title: string;
  intro: string;
  cta?: string;
  notice: string;
}

const COPY: Record<Exclude<EmailKind, "unknown">, EmailCopy> = {
  verify: {
    subject: "Verifikasi email kamu — OSIS SMAN 1 Bantul",
    title: "Verifikasi email kamu",
    intro:
      "Klik tombol di bawah untuk memverifikasi alamat email ini dan menyelesaikan pendaftaran akun OSIS SMAN 1 Bantul kamu.",
    cta: "Verifikasi email",
    notice: "Jika kamu tidak merasa mendaftar, abaikan email ini.",
  },
  recovery: {
    subject: "Atur ulang kata sandi — OSIS SMAN 1 Bantul",
    title: "Atur ulang kata sandi",
    intro:
      "Kami menerima permintaan untuk mengatur ulang kata sandi akun kamu. Klik tombol di bawah untuk membuat kata sandi baru.",
    cta: "Atur ulang kata sandi",
    notice: "Jika kamu tidak meminta ini, abaikan email ini — kata sandi kamu tetap aman.",
  },
  passwordChanged: {
    subject: "Kata sandi kamu diubah — OSIS SMAN 1 Bantul",
    title: "Kata sandi berhasil diubah",
    intro:
      "Kata sandi akun OSIS SMAN 1 Bantul kamu baru saja diubah.",
    notice:
      "Jika ini bukan kamu, segera masuk dan ubah kata sandi kamu lagi, lalu hubungi pengurus OSIS.",
  },
};

export function buildBrandedEmail(
  kind: Exclude<EmailKind, "unknown">,
  link: string | null,
  ttlText: string | null,
  siteUrl: string,
): { subject: string; html: string; text: string } {
  const copy = COPY[kind];
  const site = siteUrl.replace(/\/$/, "");
  const expiryLine = ttlText
    ? `Tautan berlaku ${ttlText} dan hanya dapat dibuka di browser tempat kamu memintanya.`
    : "Tautan hanya dapat dibuka di browser tempat kamu memintanya.";
  const showCta = copy.cta !== undefined && link !== null;

  const html = `<!doctype html>
<html lang="id"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(copy.subject)}</title></head>
<body style="margin:0;padding:0;background:#eef1f8;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1c2440;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f8;padding:32px 12px;">
<tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;background:#ffffff;border-radius:18px;overflow:hidden;box-shadow:0 8px 30px rgba(22,37,92,0.12);">
<tr><td style="background:#16255c;padding:26px 32px;">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="padding-right:14px;vertical-align:middle;"><img src="${esc(site)}/logo.webp" width="46" height="46" alt="Logo OSIS" style="display:block;border-radius:10px;background:#ffffff;"></td>
<td style="vertical-align:middle;">
<div style="color:#ffffff;font-size:19px;font-weight:700;line-height:1.25;">OSIS SMAN 1 Bantul</div>
<div style="color:#aebcf0;font-size:12.5px;line-height:1.4;">Situs resmi OSIS SMAN 1 Bantul</div>
</td></tr></table>
</td></tr>
<tr><td style="padding:34px 34px 6px 34px;">
<h1 style="margin:0 0 14px 0;font-size:22px;line-height:1.3;color:#16255c;">${esc(copy.title)}</h1>
<p style="margin:0 0 6px 0;font-size:15px;line-height:1.65;color:#39415f;">${esc(copy.intro)}</p>
</td></tr>
${
  showCta
    ? `<tr><td style="padding:22px 34px 8px 34px;">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="border-radius:11px;background:#1d3a9e;">
<a href="${esc(link)}" target="_blank" style="display:inline-block;padding:14px 30px;color:#ffffff;font-size:15px;font-weight:700;text-decoration:none;">${esc(copy.cta as string)}</a>
</td></tr></table>
</td></tr>`
    : ""
}
<tr><td style="padding:14px 34px 0 34px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1fa;border-radius:12px;">
<tr><td style="padding:14px 18px;font-size:13px;line-height:1.6;color:#42508a;">
${link ? `${esc(expiryLine)}<br>` : ""}${esc(copy.notice)}
</td></tr></table>
</td></tr>
${
  link
    ? `<tr><td style="padding:20px 34px 4px 34px;">
<p style="margin:0;font-size:12.5px;line-height:1.6;color:#7a83a8;">Tombol tidak berfungsi? Buka tautan ini di browser yang sama:</p>
<p style="margin:6px 0 0 0;font-size:12.5px;line-height:1.6;word-break:break-all;"><a href="${esc(link)}" style="color:#1d3a9e;text-decoration:underline;">${esc(link)}</a></p>
</td></tr>`
    : ""
}
<tr><td style="padding:26px 34px 30px 34px;">
<p style="margin:0;font-size:12px;line-height:1.6;color:#9aa3c4;">Email ini dikirim otomatis oleh sistem akun OSIS SMAN 1 Bantul. Jangan balas email ini.</p>
</td></tr>
</table>
</td></tr>
</table>
</body></html>`;

  const text = [
    `OSIS SMAN 1 Bantul`,
    ``,
    copy.title,
    ``,
    copy.intro,
    ``,
    ...(link ? [copy.cta ? `${copy.cta}: ${link}` : link, ``, expiryLine, ``] : []),
    copy.notice,
    ``,
    `— OSIS SMAN 1 Bantul`,
  ].join("\n");

  return { subject: copy.subject, html, text };
}

const sendEmailArgs = v.object({
  options: v.object({
    onEmailEvent: v.optional(v.object({ fnHandle: v.string() })),
    initialBackoffMs: v.number(),
    retryAttempts: v.number(),
    apiKey: v.string(),
    testMode: v.boolean(),
  }),
  from: v.string(),
  to: v.array(v.string()),
  subject: v.optional(v.string()),
  text: v.optional(v.string()),
  html: v.optional(v.string()),
  cc: v.optional(v.array(v.string())),
  bcc: v.optional(v.array(v.string())),
  headers: v.optional(
    v.array(v.object({ name: v.string(), value: v.string() })),
  ),
  replyTo: v.optional(v.array(v.string())),
  idempotencyKey: v.optional(v.string()),
  template: v.optional(
    v.object({
      id: v.string(),
      variables: v.optional(
        v.record(v.string(), v.union(v.string(), v.number())),
      ),
    }),
  ),
});

/**
 * Drop-in replacement for the Resend component's sendEmail in the auth
 * sender config: re-renders library auth emails with branded templates and
 * forwards to the real Resend component. Unknown kinds pass through as-is.
 */
export const sendBrandedEmail = internalMutation({
  args: sendEmailArgs,
  handler: async (ctx, args) => {
    const subject = args.subject ?? "";
    const text = args.text ?? "";
    const kind = classifyEmail(subject, text);
    if (kind === "unknown") {
      return await ctx.runMutation(components.resend.lib.sendEmail, args);
    }
    const link = extractLink(text);
    const ttlText = extractTtlText(text);
    const siteUrl = env.SITE_URL ?? "https://osis.farel.is-a.dev";
    const branded = buildBrandedEmail(kind, link, ttlText, siteUrl);
    return await ctx.runMutation(components.resend.lib.sendEmail, {
      ...args,
      subject: branded.subject,
      html: branded.html,
      text: branded.text,
    });
  },
});
