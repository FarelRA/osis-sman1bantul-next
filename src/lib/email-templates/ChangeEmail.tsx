import {
  CtaButton,
  FallbackLink,
  IntroText,
  NoticeBox,
  OsisEmailLayout,
  type EmailLocale,
  type EmailTheme,
} from "./OsisEmailLayout";

export const CHANGE_EMAIL_SUBJECTS: Record<EmailLocale, string> = {
  id: "Konfirmasi perubahan email akun OSIS SMAN 1 Bantul kamu",
  en: "Confirm your OSIS SMAN 1 Bantul email change",
};

const COPY: Record<
  EmailLocale,
  { preview: string; title: string; intro: string; cta: string; expiry: string; ignore: string; fallback: string }
> = {
  id: {
    preview: "Konfirmasi perubahan alamat email akun OSIS SMAN 1 Bantul kamu.",
    title: "Konfirmasi perubahan email",
    intro:
      "Klik tombol di bawah untuk mengonfirmasi bahwa alamat email akun OSIS SMAN 1 Bantul kamu diganti ke alamat ini. Email lama tidak akan lagi dipakai untuk masuk.",
    cta: "Konfirmasi perubahan email",
    expiry: "Tautan berlaku {ttl} dan hanya dapat dibuka di browser tempat kamu memintanya.",
    ignore: "Jika kamu tidak meminta perubahan ini, abaikan email ini dan amankan akun kamu melalui pengaturan keamanan.",
    fallback: "Tombol tidak berfungsi? Buka tautan ini di browser yang sama:",
  },
  en: {
    preview: "Confirm the email address change for your OSIS SMAN 1 Bantul account.",
    title: "Confirm your email change",
    intro:
      "Click the button below to confirm that your OSIS SMAN 1 Bantul account email is changed to this address. The old email will no longer be used to sign in.",
    cta: "Confirm email change",
    expiry: "The link is valid for {ttl} and only works in the browser you started from.",
    ignore: "If you did not request this change, ignore this email and secure your account through security settings.",
    fallback: "The button doesn't work? Open this link in the same browser:",
  },
};

export function ChangeEmail({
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
