import {
  IntroText,
  NoticeBox,
  OsisEmailLayout,
  type EmailLocale,
  type EmailTheme,
} from "./OsisEmailLayout";

export const PASSWORD_CHANGED_SUBJECTS: Record<EmailLocale, string> = {
  id: "Kata sandi akun OSIS SMAN 1 Bantul kamu diubah",
  en: "Your OSIS SMAN 1 Bantul password was changed",
};

const COPY: Record<EmailLocale, { preview: string; title: string; intro: string; notice: string }> = {
  id: {
    preview: "Kata sandi akun OSIS SMAN 1 Bantul kamu telah diubah.",
    title: "Kata sandi berhasil diubah",
    intro: "Kata sandi akun OSIS SMAN 1 Bantul kamu baru saja diubah.",
    notice:
      "Jika ini bukan kamu, segera masuk dan ubah kata sandi kamu lagi, lalu hubungi pengurus OSIS.",
  },
  en: {
    preview: "The password for your OSIS SMAN 1 Bantul account was changed.",
    title: "Your password was changed",
    intro: "The password for your OSIS SMAN 1 Bantul account was just changed.",
    notice:
      "If this wasn't you, sign in and change your password again right away, then contact the OSIS officers.",
  },
};

export function PasswordChangedNotice({
  locale,
  theme,
}: {
  locale: EmailLocale;
  theme: EmailTheme;
}) {
  const copy = COPY[locale];
  return (
    <OsisEmailLayout theme={theme} locale={locale} preview={copy.preview} title={copy.title}>
      <IntroText theme={theme}>{copy.intro}</IntroText>
      <NoticeBox theme={theme}>{copy.notice}</NoticeBox>
    </OsisEmailLayout>
  );
}
