"use client";

import { useTranslations } from "next-intl";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function AnalyticsAdmin() {
  const t = useTranslations("Admin");
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8">
      <h1 className="mb-6 text-2xl font-bold">{t("analytics")}</h1>
      <Card>
        <CardHeader><CardTitle>{t("analytics")}</CardTitle></CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Analytics module arrives in milestone M7 (page views + dashboard).
        </CardContent>
      </Card>
    </main>
  );
}
