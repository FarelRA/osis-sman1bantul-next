"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { QrCode, Users } from "lucide-react";

export function DashboardHome() {
  const common = useTranslations("Common");
  const pendingT = useTranslations("Pending");
  const operatorT = useTranslations("Operator");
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
        <Card>
          <CardHeader>
            <CardTitle>{operatorT("myForms")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {myForms === undefined ? (
              <p className="text-sm text-muted-foreground">{common("loading")}</p>
            ) : myForms.length === 0 ? (
              <p className="text-sm text-muted-foreground">{operatorT("noAccess")}</p>
            ) : (
              myForms.map((f) => (
                <div
                  key={f.formId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2"
                >
                  <span className="font-medium">{f.title.id}</span>
                  <span className="flex gap-2">
                    <Button type="button" size="sm" asChild>
                      <Link
                        href={{
                          pathname: "/dashboard/forms/[formId]/operator/scan",
                          params: { formId: f.formId },
                        }}
                      >
                        <QrCode className="mr-1 size-4" /> {operatorT("scanPage")}
                      </Link>
                    </Button>
                    <Button type="button" size="sm" variant="outline" asChild>
                      <Link
                        href={{
                          pathname: "/dashboard/forms/[formId]/operator",
                          params: { formId: f.formId },
                        }}
                      >
                        {operatorT("openConsole")}
                      </Link>
                    </Button>
                    {f.isLead ? (
                      <Button type="button" size="sm" variant="outline" asChild>
                        <Link
                          href={{
                            pathname: "/dashboard/forms/[formId]/operator/accounts",
                            params: { formId: f.formId },
                          }}
                        >
                          <Users className="mr-1 size-4" /> {operatorT("teamPage")}
                        </Link>
                      </Button>
                    ) : null}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      ) : null}
    </main>
  );
}
