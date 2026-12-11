import {
  CtaButton,
  FallbackLink,
  IntroText,
  NoticeBox,
  OsisEmailLayout,
  type EmailLocale,
  type EmailTheme,
} from "./OsisEmailLayout";

export const RECOVERY_SUBJECTS: Record<EmailLocale, string> = {
  id: "Atur ulang kata sandi akun OSIS SMAN 1 Bantul kamu",
  en: "Reset your password for OSIS SMAN 1 Bantul",
};

const COPY: Record<
  EmailLocale,
  { preview: string; title: string; intro: string; cta: string; expiry: string; ignore: string; fallback: string }
> = {
  id: {
    preview: "Atur ulang kata sandi akun OSIS SMAN 1 Bantul kamu.",
    title: "Atur ulang kata sandi",
    intro:
      "Kami menerima permintaan untuk mengatur ulang kata sandi akun kamu. Klik tombol di bawah untuk membuat kata sandi baru.",
    cta: "Atur ulang kata sandi",
    expiry: "Tautan berlaku {ttl} dan hanya dapat dibuka di browser tempat kamu memintanya.",
    ignore: "Jika kamu tidak meminta ini, abaikan email ini. Kata sandi kamu tetap aman.",
    fallback: "Tombol tidak berfungsi? Buka tautan ini di browser yang sama:",
  },
  en: {
    preview: "Reset the password for your OSIS SMAN 1 Bantul account.",
    title: "Reset your password",
    intro:
      "We received a request to reset the password for your account. Click the button below to choose a new password.",
    cta: "Reset password",
    expiry: "The link is valid for {ttl} and only works in the browser you started from.",
    ignore: "If you did not request this, ignore this email. Your password stays unchanged.",
    fallback: "The button doesn't work? Open this link in the same browser:",
  },
};

export function PasswordRecovery({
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
