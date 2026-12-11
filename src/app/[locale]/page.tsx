import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { LanguageSwitcher } from "@/components/language-switcher";
import { toLocale } from "@/i18n/routing";

export default async function HomePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  setRequestLocale(toLocale(rawLocale));
  const t = await getTranslations("Home");
  const nav = await getTranslations("Nav");

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-5xl flex-col items-center justify-center gap-6 px-4 text-center">
      <div className="flex w-full items-center justify-between">
        <span className="text-sm font-semibold">{t("heroTitle")}</span>
        <LanguageSwitcher />
      </div>
      <div className="space-y-3">
        <h1 className="text-4xl font-bold tracking-tight text-navy-800 dark:text-navy-100 sm:text-5xl">
          {t("heroTitle")}
        </h1>
        <p className="text-lg text-muted-foreground">{t("heroSubtitle")}</p>
        <p className="text-sm text-muted-foreground">{t("comingSoon")}</p>
      </div>
      <Button asChild>
        <Link href="/login">{nav("login")}</Link>
      </Button>
    </main>
  );
}
