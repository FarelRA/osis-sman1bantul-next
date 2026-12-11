"use client";

import { useTranslations } from "next-intl";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Link } from "@/i18n/navigation";
import { pickLocalized } from "@/convex/lib/validators";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useLocale } from "next-intl";

export function OperatorHome() {
  const t = useTranslations("Operator");
  const locale = useLocale() === "en" ? "en" : "id";
  const myForms = useQuery(api.operator.operator.myForms);

  if (myForms === undefined) return <p className="p-6 text-muted-foreground">…</p>;

  return (
    <main className="mx-auto w-full max-w-2xl space-y-6 px-4 py-8">
      <h1 className="text-2xl font-bold">{t("myForms")}</h1>
      {myForms.length === 0 ? (
        <p className="text-muted-foreground">{t("noAccess")}</p>
      ) : (
        <div className="space-y-3">
          {myForms.map((f) => (
            <Link
              key={f.formId}
              href={{ pathname: "/operator/[formSlug]", params: { formSlug: f.slug } }}
            >
              <Card className="transition-shadow hover:shadow-md">
                <CardHeader><CardTitle className="text-base">{pickLocalized(f.title, locale)}</CardTitle></CardHeader>
                <CardContent className="text-sm text-muted-foreground">/{f.slug}</CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </main>
  );
}
