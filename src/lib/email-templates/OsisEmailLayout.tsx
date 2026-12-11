import type { ReactNode } from "react";
import {
  Body,
  Container,
  Head,
  Heading,
  Html,
  Img,
  Preview,
  Section,
  Text,
} from "@react-email/components";
import { Tailwind, pixelBasedPreset } from "@react-email/tailwind";

export type EmailLocale = "id" | "en";
export type EmailTheme = "light" | "dark" | "system";

export const EMAIL_SITE_URL = "https://osis.farel.is-a.dev";

const FOOTER: Record<EmailLocale, string> = {
  id: "Email ini dikirim otomatis oleh sistem akun OSIS SMAN 1 Bantul. Jangan balas email ini.",
  en: "This email was sent automatically by the OSIS SMAN 1 Bantul account system. Please do not reply.",
};

/**
 * Shared branded shell for every auth email. Rendered to static HTML at
 * build time (scripts/generate-email-templates.tsx), because mail clients
 * need inlined styles. The Tailwind wrapper produces them from the classes.
 * Theme variants come from the saved preference captured at registration.
 */
export function OsisEmailLayout({
  theme,
  locale,
  preview,
  title,
  children,
}: {
  theme: EmailTheme;
  locale: EmailLocale;
  preview: string;
  title: string;
  children: ReactNode;
}) {
  const th = (light: string, dark: string) =>
    theme === "dark"
      ? dark
      : theme === "system"
        ? `${light} dark:${dark.replaceAll(" ", " dark:")}`
        : light;

  return (
    <Html lang={locale}>
      <Head />
      <Preview>{preview}</Preview>
      <Tailwind config={pixelBasedPreset}>
        <Body
          className={th("bg-[#eef1f8]", "bg-[#0b1120]")}
          style={{
            margin: 0,
            padding: 0,
            fontFamily:
              "'Segoe UI', system-ui, -apple-system, Roboto, Helvetica, Arial, sans-serif",
          }}
        >
          <Container className="mx-auto px-3 py-8" style={{ maxWidth: 560 }}>
            <Section
              className={th(
                "overflow-hidden rounded-[18px] bg-white shadow-[0_8px_30px_rgba(22,37,92,0.12)]",
                "overflow-hidden rounded-[18px] bg-[#141c33] shadow-[0_8px_30px_rgba(0,0,0,0.45)]",
              )}
            >
              {/* Header */}
              <Section className="bg-[#16255c] px-8 py-6">
                <table role="presentation" cellPadding={0} cellSpacing={0}>
                  <tr>
                    <td style={{ paddingRight: 14, verticalAlign: "middle" }}>
                      <Img
                        src={`${EMAIL_SITE_URL}/osis-circle.webp`}
                        width={46}
                        height={46}
                        alt="Logo OSIS"
                        style={{ display: "block", borderRadius: 10, background: "#ffffff" }}
                      />
                    </td>
                    <td style={{ verticalAlign: "middle" }}>
                      <div className="text-[19px] font-bold leading-snug text-white">
                        OSIS SMAN 1 Bantul
                      </div>
                      <div className="text-[12.5px] leading-tight text-[#aebcf0]">
                        {locale === "id"
                          ? "Situs resmi OSIS SMAN 1 Bantul"
                          : "Official OSIS SMAN 1 Bantul website"}
                      </div>
                    </td>
                  </tr>
                </table>
              </Section>

              {/* Body */}
              <Section className="px-8 pt-8">
                <Heading
                  className={th(
                    "m-0 mb-3.5 text-[22px] leading-tight text-[#16255c]",
                    "m-0 mb-3.5 text-[22px] leading-tight text-[#e7ebf7]",
                  )}
                >
                  {title}
                </Heading>
                {children}
              </Section>

              {/* Footer */}
              <Section className="px-8 pb-7 pt-6">
                <Text
                  className={th(
                    "m-0 text-[12px] leading-relaxed text-[#9aa3c4]",
                    "m-0 text-[12px] leading-relaxed text-[#6d7ba3]",
                  )}
                >
                  {FOOTER[locale]}
                </Text>
              </Section>
            </Section>
          </Container>
        </Body>
      </Tailwind>
    </Html>
  );
}

import { Button, Link, Text as EmailText } from "@react-email/components";

/** Intro paragraph under the title. */
export function IntroText({
  theme,
  children,
}: {
  theme: EmailTheme;
  children: ReactNode;
}) {
  return (
    <EmailText
      className={themed(
        theme,
        "m-0 text-[15px] leading-relaxed text-[#39415f]",
        "m-0 text-[15px] leading-relaxed text-[#b9c4e2]",
      )}
    >
      {children}
    </EmailText>
  );
}

/** Primary call-to-action button. */
export function CtaButton({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Section className="pt-5">
      <Button
        href={href}
        className="rounded-[11px] bg-[#1d3a9e] px-[30px] py-[14px] text-[15px] font-bold text-white no-underline"
      >
        {children}
      </Button>
    </Section>
  );
}

/** Muted notice box (expiry + ignore-if-not-you). */
export function NoticeBox({
  theme,
  children,
}: {
  theme: EmailTheme;
  children: ReactNode;
}) {
  return (
    <Section
      className={themed(
        theme,
        "mt-5 rounded-[12px] bg-[#eef1fa] px-[18px] py-[14px] text-[13px] leading-relaxed text-[#42508a]",
        "mt-5 rounded-[12px] bg-[#1b2745] px-[18px] py-[14px] text-[13px] leading-relaxed text-[#aebcf0]",
      )}
    >
      {children}
    </Section>
  );
}

/** "Button not working?" fallback plain link. */
export function FallbackLink({
  theme,
  label,
  href,
}: {
  theme: EmailTheme;
  label: string;
  href: string;
}) {
  return (
    <Section className="pt-5">
      <EmailText
        className={themed(
          theme,
          "m-0 text-[12.5px] leading-relaxed text-[#7a83a8]",
          "m-0 text-[12.5px] leading-relaxed text-[#7f8cb8]",
        )}
      >
        {label}
      </EmailText>
      <EmailText className="m-0 mt-1.5 text-[12.5px] leading-relaxed">
        <Link
          href={href}
          className={themed(
            theme,
            "break-all text-[#1d3a9e] underline",
            "break-all text-[#8fa5ff] underline",
          )}
        >
          {href}
        </Link>
      </EmailText>
    </Section>
  );
}

/** Theme-aware class joiner for the kind templates (light / dark / system). */
export function themed(
  theme: EmailTheme,
  light: string,
  dark: string,
): string {
  if (theme === "dark") return dark;
  if (theme === "system") return `${light} dark:${dark.replaceAll(" ", " dark:")}`;
  return light;
}
