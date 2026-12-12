import { getTranslations } from "next-intl/server";
import { Loader2 } from "lucide-react";

export default async function Loading() {
  const t = await getTranslations("Common");
  return (
    <div className="flex min-h-[50svh] items-center justify-center gap-2 py-16 text-muted-foreground">
      <Loader2 className="size-5 animate-spin" />
      <p className="text-sm">{t("loading")}</p>
    </div>
  );
}
