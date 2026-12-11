"use client";

import { useEffect, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Link } from "@/i18n/navigation";
import { pickLocalized } from "@/convex/lib/validators";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export function DashboardHome() {
  const common = useTranslations("Common");
  const pendingT = useTranslations("Pending");
  const operatorT = useTranslations("Operator");
  const locale = useLocale() === "en" ? "en" : "id";
  const me = useQuery(api.users.getMe);
  const myForms = useQuery(
    api.operator.operator.myForms,
    me?.role === "operator" ? {} : "skip",
  );
  const claimRole = useMutation(api.users.claimRole);
  const claimedRef = useRef(false);

  useEffect(() => {
    if (me?.role === "pending" && !claimedRef.current) {
      claimedRef.current = true;
      void claimRole().catch(() => {});
    }
  }, [me?.role, claimRole]);

  if (me === undefined) {
    return <p className="p-6 text-sm text-muted-foreground">{common("loading")}</p>;
  }
  if (me === null) return null;

  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-8">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-3">
            {me.name ?? me.email ?? ""}
            <Badge variant="secondary">{me.role}</Badge>
          </CardTitle>
          <CardDescription>{me.email ?? ""}</CardDescription>
        </CardHeader>
        {me.role === "pending" ? (
          <CardContent>
            <p className="font-medium">{pendingT("title")}</p>
            <p className="mt-1 text-sm text-muted-foreground">{pendingT("body")}</p>
          </CardContent>
        ) : null}
      </Card>
      {me.role === "operator" ? (
        <div className="space-y-3">
          <h2 className="text-base font-semibold">{operatorT("myForms")}</h2>
          {myForms === undefined ? (
            <p className="text-sm text-muted-foreground">…</p>
          ) : myForms.length === 0 ? (
            <p className="text-sm text-muted-foreground">{operatorT("noAccess")}</p>
          ) : (
            myForms.map((f) => (
              <Link
                key={f.formId}
                href={{ pathname: "/operator/[formSlug]", params: { formSlug: f.slug } }}
              >
                <Card className="transition-shadow hover:shadow-md">
                  <CardHeader>
                    <CardTitle className="text-base">
                      {pickLocalized(f.title, locale)}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-sm text-muted-foreground">
                    /{f.slug}
                  </CardContent>
                </Card>
              </Link>
            ))
          )}
        </div>
      ) : null}
    </main>
  );
}
