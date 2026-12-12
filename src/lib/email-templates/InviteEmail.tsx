import {
  CtaButton,
  FallbackLink,
  IntroText,
  NoticeBox,
  OsisEmailLayout,
  type EmailLocale,
  type EmailTheme,
} from "./OsisEmailLayout";

export const INVITE_SUBJECTS: Record<EmailLocale, string> = {
  id: "Undangan bergabung sebagai {role} - OSIS SMAN 1 Bantul",
  en: "Invitation to join as {role} - OSIS SMAN 1 Bantul",
};

const COPY: Record<
  EmailLocale,
  { preview: string; title: string; intro: string; cta: string; note: string; fallback: string }
> = {
  id: {
    preview: "Kamu diundang bergabung sebagai {role} di OSIS SMAN 1 Bantul.",
    title: "Undangan bergabung",
    intro:
      "Kamu diundang bergabung sebagai {role} di OSIS SMAN 1 Bantul. Buat akun dengan email ini, verifikasi lewat tautan yang dikirim, lalu peranmu langsung aktif.",
    cta: "Daftar sekarang",
    note: "Undangan ini berlaku 30 hari. Jika kamu tidak mengenal pengundang, abaikan email ini.",
    fallback: "Tombol tidak berfungsi? Buka tautan ini:",
  },
  en: {
    preview: "You were invited to join OSIS SMAN 1 Bantul as {role}.",
    title: "You are invited",
    intro:
      "You were invited to join OSIS SMAN 1 Bantul as {role}. Create an account with this email, verify through the link we send, and your role activates right away.",
    cta: "Register now",
    note: "This invitation is valid for 30 days. If you do not know the inviter, ignore this email.",
    fallback: "The button doesn't work? Open this link:",
  },
};

export function InviteEmail({
  link,
  roleLabel,
  locale,
  theme,
}: {
  link: string;
  roleLabel: string;
  locale: EmailLocale;
  theme: EmailTheme;
}) {
  const copy = COPY[locale];
  const fill = (s: string) => s.replaceAll("{role}", roleLabel);
  return (
    <OsisEmailLayout theme={theme} locale={locale} preview={fill(copy.preview)} title={copy.title}>
      <IntroText theme={theme}>{fill(copy.intro)}</IntroText>
      <CtaButton href={link}>{copy.cta}</CtaButton>
      <NoticeBox theme={theme}>{copy.note}</NoticeBox>
      <FallbackLink theme={theme} label={copy.fallback} href={link} />
    </OsisEmailLayout>
  );
}
