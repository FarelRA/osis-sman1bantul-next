"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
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
  const stats = useQuery(
    api.analytics.getDashboardStats,
    me?.role === "site_admin" ? {} : "skip",
  );
  const adminT = useTranslations("Admin");
  const claimRole = useMutation(api.users.claimRole);
  const claimedRef = useRef(false);

  useEffect(() => {
    // claimRole is a no-op for settled roles except operator invites,
    // which existing operators must be able to claim after sign-in.
    if (me && !claimedRef.current) {
      claimedRef.current = true;
      void claimRole().catch((e: unknown) => {
        toast.error(e instanceof Error ? e.message : "Failed");
      });
    }
  }, [me, claimRole]);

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

      {me.role === "site_admin" && stats ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            { label: adminT("viewsToday"), value: stats.viewsToday },
            { label: adminT("registrationsToday"), value: stats.registrationsToday },
            { label: adminT("pendingVerification"), value: stats.pendingVerification },
            { label: adminT("upcomingEvents"), value: stats.upcomingEvents },
          ].map((s) => (
            <Card key={s.label}>
              <CardContent className="pt-6 text-center">
                <p className="text-2xl font-bold tabular-nums">{s.value}</p>
                <p className="mt-1 text-xs text-muted-foreground">{s.label}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : null}

      {me.role === "site_admin" || me.role === "form_admin" ? (
        <Card>
          <CardHeader>
            <CardTitle>{adminT("actions")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {me.role === "site_admin"
              ? (
                  <>
                    <Button size="sm" variant="outline" asChild><Link href="/dashboard/events">{adminT("events")}</Link></Button>
                    <Button size="sm" variant="outline" asChild><Link href="/dashboard/blog">{adminT("blog")}</Link></Button>
                    <Button size="sm" variant="outline" asChild><Link href="/dashboard/organizations">{adminT("organizations")}</Link></Button>
                    <Button size="sm" variant="outline" asChild><Link href="/dashboard/divisions">{adminT("divisions")}</Link></Button>
                    <Button size="sm" variant="outline" asChild><Link href="/dashboard/twibbons">{adminT("twibbons")}</Link></Button>
                    <Button size="sm" variant="outline" asChild><Link href="/dashboard/about">{adminT("about")}</Link></Button>
                    <Button size="sm" variant="outline" asChild><Link href="/dashboard/media">{adminT("media")}</Link></Button>
                    <Button size="sm" variant="outline" asChild><Link href="/dashboard/users">{adminT("users")}</Link></Button>
                    <Button size="sm" variant="outline" asChild><Link href="/dashboard/analytics">{adminT("analytics")}</Link></Button>
                  </>
                )
              : null}
            <Button size="sm" variant="outline" asChild><Link href="/dashboard/forms">{adminT("forms")}</Link></Button>
          </CardContent>
        </Card>
      ) : null}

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
