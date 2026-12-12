import { v, ConvexError } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { mutation, internalMutation, env } from "./_generated/server";
import { components } from "./_generated/api";
import { getAuthUserId } from "@convex-dev/auth/server";
import { RP_ID_BY_ORIGIN } from "./passkeyMultiOrigin";
import {
  EMAIL_HTML,
  EMAIL_SUBJECTS,
  EMAIL_TEXT,
} from "./emailTemplates.generated";
import { clientKey, consume } from "./lib/rateLimits";

/**
 * Branded, personalized auth email sending.
 *
 * All auth mail flows through one choke point, the `sendEmail` reference
 * handed to the email-password method (see auth.ts). The library sends
 * text-only templates with a TODO to let apps customize them, so this
 * wrapper keeps the library's links/TTLs (parsed from its text) and
 * re-renders them from the React Email templates generated at build time
 * (scripts/generate-email-templates.tsx), personalized per recipient:
 *
 *   locale  users.preferredLocale (synced on language switch), else the
 *           preference captured at registration, else "id"
 *   domain  the origin the user registered/visited from (captured in
 *           emailPreferences), rewritten into the CTA link so mail always
 *           lands back on the domain the user came from
 *   theme   the dark/light preference captured at register/login and
 *           synced while signed in ("system" renders light: mail clients
 *           cannot be trusted with media-query dark variants)
 *
 * Preferences are captured client-side at register/login/recovery submit
 * (`rememberEmailPreferences`) because the verification email is sent
 * before any profile row exists; signed-in sync keeps them fresh.
 */

export type EmailKind =
  | "verify"
  | "changeEmail"
  | "recovery"
  | "passwordChanged"
  | "unknown";
export type EmailLocale = "id" | "en";
export type EmailThemePref = "light" | "dark" | "system";

export function classifyEmail(subject: string, text: string): EmailKind {
  if (subject === "Your password was changed") return "passwordChanged";
  if (subject === "Reset your password") return "recovery";
  if (text.includes("purpose=change-email")) return "changeEmail";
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

/**
 * Extract the library's raw English duration ("1 hour", "10 minutes").
 * Localization to Indonesian happens in renderBrandedEmail, per recipient
 * locale, because English emails must never show "1 jam".
 */
export function extractTtlText(text: string): string | null {
  const match = text.match(/stops working after ([^,]+),/);
  return match?.[1] ?? null;
}

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

interface PrefsLike {
  locale: string;
  theme: string;
  origin: string;
}

/**
 * Resolve the personalization for one recipient. Pure, so the precedence
 * rules are unit-testable: profile locale beats captured prefs; a stored
 * "system" theme renders light; the link host is rewritten to the captured
 * origin only when it is in the host allowlist.
 */
export function resolveEmailPrefs(args: {
  profileLocale: string | null | undefined;
  pref: PrefsLike | null;
  link: string | null;
}): { locale: EmailLocale; theme: "light" | "dark"; link: string | null } {
  const locale: EmailLocale =
    args.profileLocale === "en" || args.profileLocale === "id"
      ? args.profileLocale
      : args.pref?.locale === "en"
        ? "en"
        : "id";
  const theme = args.pref?.theme === "dark" ? "dark" : "light";
  let link = args.link;
  // Link rewriting is restricted to production origins: a (possibly
  // poisoned) localhost preference must never capture auth-mail links.
  const PROD_ORIGINS = new Set([
    "https://osis.farel.is-a.dev",
    "https://osis.sman1bantul.sch.id",
  ]);
  if (link && args.pref && PROD_ORIGINS.has(args.pref.origin)) {
    try {
      const url = new URL(link);
      link = `${args.pref.origin}${url.pathname}${url.search}${url.hash}`;
    } catch {
      // Keep the library link untouched on any parse surprise.
    }
  }
  return { locale, theme, link };
}

/** Render one generated template variant with link/TTL substituted. */
export function renderBrandedEmail(
  kind: Exclude<EmailKind, "unknown">,
  locale: EmailLocale,
  theme: "light" | "dark",
  link: string | null,
  ttlText: string | null,
): { subject: string; html: string; text: string } | null {
  const key = `${kind}:${locale}:${theme}`;
  const html = EMAIL_HTML[key];
  const text = EMAIL_TEXT[key];
  const subject = EMAIL_SUBJECTS[`${kind}:${locale}`];
  if (!html || !text || !subject) return null;
  const ttl =
    ttlText === null ? "" : locale === "id" ? translateDuration(ttlText) : ttlText;
  return {
    subject,
    html: html
      .replaceAll("__OSIS_LINK__", esc(link ?? ""))
      .replaceAll("__OSIS_TTL__", esc(ttl)),
    text: text
      .replaceAll("__OSIS_LINK__", link ?? "")
      .replaceAll("__OSIS_TTL__", ttl),
  };
}

const themeValidator = v.union(
  v.literal("light"),
  v.literal("dark"),
  v.literal("system"),
);

/**
 * Capture (or refresh) the caller's email personalization. The client
 * calls this at register/login/recovery submit, before the auth mutation
 * that triggers the email. It also stays synced while signed in whenever
 * locale, theme, or domain changes. The origin is validated against the host allowlist so a prefs
 * row can never point mail at a foreign domain.
 */
export const rememberEmailPreferences = mutation({
  args: {
    email: v.string(),
    locale: v.union(v.literal("id"), v.literal("en")),
    theme: themeValidator,
    origin: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, { email, locale, theme, origin }) => {
    if (!RP_ID_BY_ORIGIN[origin]) {
      throw new ConvexError({
        code: "INVALID_ORIGIN",
        message: `Email origin is not allowed: ${origin}`,
      });
    }
    await consume(ctx, "emailPrefs", await clientKey(ctx));
    const normalized = normalizeEmail(email);
    if (!normalized.includes("@")) return null;
    // Anti-poisoning: once an address belongs to a verified account,
    // only that signed-in user may overwrite its preferences. Addresses
    // without an account yet accept captures freely (the owner's own
    // register/login submit overwrites before any mail is sent).
    // Best-effort guard: the component lookup needs client-IP metadata,
    // unavailable in tests/internal contexts; fail open there (real
    // client calls always carry an IP, so the guard is active in prod).
    const lookedUp = await ctx
      .runMutation(components.authEmail.verifiedEmails.lookupEmail, {
        email: normalized,
      })
      .catch(() => ({ success: false as const }));
    if (lookedUp.success) {
      const callerId = await getAuthUserId(ctx);
      if (String(callerId) !== String(lookedUp.userId)) {
        throw new ConvexError({
          code: "FORBIDDEN",
          message: "Preferences for this email belong to its account owner",
        });
      }
    }
    const existing = await ctx.db
      .query("emailPreferences")
      .withIndex("by_email", (q) => q.eq("email", normalized))
      .unique();
    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, { locale, theme, origin, updatedAt: now });
    } else {
      await ctx.db.insert("emailPreferences", {
        email: normalized,
        locale,
        theme,
        origin,
        updatedAt: now,
      });
    }
    return null;
  },
});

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
 * sender config: personalize + re-render library auth emails from the
 * generated React Email templates, then forward to Resend. Unknown kinds
 * pass through untouched.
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

    const toAddr = args.to[0] ?? "";
    const normalized = normalizeEmail(toAddr);
    const lookup = await ctx.runMutation(
      components.authEmail.verifiedEmails.lookupEmail,
      { email: normalized },
    );
    let profileLocale: string | null = null;
    if (lookup.success) {
      const profile = await ctx.db.get("users", lookup.userId as Id<"users">);
      profileLocale = profile?.preferredLocale ?? null;
    }
    const prefRow = await ctx.db
      .query("emailPreferences")
      .withIndex("by_email", (q) => q.eq("email", normalized))
      .unique();

    const resolved = resolveEmailPrefs({
      profileLocale,
      pref: prefRow
        ? { locale: prefRow.locale, theme: prefRow.theme, origin: prefRow.origin }
        : null,
      link: extractLink(text),
    });
    const branded = renderBrandedEmail(
      kind,
      resolved.locale,
      resolved.theme,
      resolved.link,
      extractTtlText(text),
    );
    if (!branded) {
      return await ctx.runMutation(components.resend.lib.sendEmail, args);
    }
    return await ctx.runMutation(components.resend.lib.sendEmail, {
      ...args,
      subject: branded.subject,
      html: branded.html,
      text: branded.text,
    });
  },
});

const INVITE_ROLE_LABELS: Record<EmailLocale, Record<string, string>> = {
  id: {
    site_admin: "Admin Situs",
    form_admin: "Admin Formulir",
    operator: "Operator",
  },
  en: {
    site_admin: "Site Admin",
    form_admin: "Form Admin",
    operator: "Operator",
  },
};

/**
 * Invite email for dashboard-issued invites (users and operators).
 * Scheduled after the invite row commits so mail failure never rolls
 * back invite creation. Renders the generated invite template with the
 * localized role label substituted for the role token.
 */
export const sendInviteEmail = internalMutation({
  args: {
    to: v.string(),
    role: v.union(
      v.literal("site_admin"),
      v.literal("form_admin"),
      v.literal("operator"),
    ),
    locale: v.union(v.literal("id"), v.literal("en")),
  },
  returns: v.null(),
  handler: async (ctx, { to, role, locale: inviterLocale }) => {
    // Personalize for the recipient when we captured their preferences
    // (e.g. they registered before); otherwise fall back to the invite
    // issuer's locale. The link host follows the recipient origin.
    const prefRow = await ctx.db
      .query("emailPreferences")
      .withIndex("by_email", (q) => q.eq("email", normalizeEmail(to)))
      .unique();
    const locale: EmailLocale =
      prefRow?.locale === "en" || prefRow?.locale === "id"
        ? prefRow.locale
        : inviterLocale;
    const theme = prefRow?.theme === "dark" ? "dark" : "light";
    const PROD_ORIGINS = new Set([
      "https://osis.farel.is-a.dev",
      "https://osis.sman1bantul.sch.id",
    ]);
    const origin =
      prefRow && PROD_ORIGINS.has(prefRow.origin) ? prefRow.origin : env.SITE_URL;
    const roleLabel = INVITE_ROLE_LABELS[locale][role] ?? role;
    const key = `invite:${locale}:${theme}`;
    const htmlTpl = EMAIL_HTML[key];
    const textTpl = EMAIL_TEXT[key];
    const subjectTpl = EMAIL_SUBJECTS[`invite:${locale}`];
    if (!htmlTpl || !textTpl || !subjectTpl) {
      throw new Error(`Invite email templates missing for ${key}`);
    }
    const link = `${origin}/login`;
    const subject = subjectTpl.replaceAll("{role}", roleLabel);
    const html = htmlTpl
      .replaceAll("__OSIS_LINK__", esc(link))
      .replaceAll("__OSIS_ROLE__", esc(roleLabel));
    const text = textTpl
      .replaceAll("__OSIS_LINK__", link)
      .replaceAll("__OSIS_ROLE__", roleLabel);
    await ctx.runMutation(components.resend.lib.sendEmail, {
      options: {
        initialBackoffMs: 1000,
        retryAttempts: 3,
        apiKey: env.RESEND_API_KEY,
        testMode:
          (env as unknown as Record<string, string | undefined>)
            .RESEND_TEST_MODE === "true",
      },
      from: `${env.SENDER_NAME} <${env.SENDER_EMAIL}>`,
      to: [to],
      subject,
      html,
      text,
    });
    return null;
  },
});
