import {
  CtaButton,
  FallbackLink,
  IntroText,
  NoticeBox,
  OsisEmailLayout,
  type EmailLocale,
  type EmailTheme,
} from "./OsisEmailLayout";

export const VERIFY_SUBJECTS: Record<EmailLocale, string> = {
  id: "Verifikasi email akun OSIS SMAN 1 Bantul kamu",
  en: "Verify your email for OSIS SMAN 1 Bantul",
};

const COPY: Record<
  EmailLocale,
  { preview: string; title: string; intro: string; cta: string; expiry: string; ignore: string; fallback: string }
> = {
  id: {
    preview: "Verifikasi email kamu untuk menyelesaikan pendaftaran OSIS SMAN 1 Bantul.",
    title: "Verifikasi email kamu",
    intro:
      "Klik tombol di bawah untuk memverifikasi alamat email ini dan menyelesaikan pendaftaran akun OSIS SMAN 1 Bantul kamu.",
    cta: "Verifikasi email",
    expiry: "Tautan berlaku {ttl} dan hanya dapat dibuka di browser tempat kamu memintanya.",
    ignore: "Jika kamu tidak merasa mendaftar, abaikan email ini.",
    fallback: "Tombol tidak berfungsi? Buka tautan ini di browser yang sama:",
  },
  en: {
    preview: "Verify your email to finish signing up for OSIS SMAN 1 Bantul.",
    title: "Verify your email",
    intro:
      "Click the button below to verify this email address and finish signing up for your OSIS SMAN 1 Bantul account.",
    cta: "Verify email",
    expiry: "The link is valid for {ttl} and only works in the browser you started from.",
    ignore: "If you did not sign up, you can safely ignore this email.",
    fallback: "The button doesn't work? Open this link in the same browser:",
  },
};

export function VerifyEmail({
  link,
  ttl,
  locale,
  theme,
}: {
  link: string;
  ttl: string;
  locale: EmailLocale;
  theme: EmailTheme;
}) {
  const copy = COPY[locale];
  return (
    <OsisEmailLayout theme={theme} locale={locale} preview={copy.preview} title={copy.title}>
      <IntroText theme={theme}>{copy.intro}</IntroText>
      <CtaButton href={link}>{copy.cta}</CtaButton>
      <NoticeBox theme={theme}>
        {copy.expiry.replace("{ttl}", ttl)}
        <br />
        {copy.ignore}
      </NoticeBox>
      <FallbackLink theme={theme} label={copy.fallback} href={link} />
    </OsisEmailLayout>
  );
}
