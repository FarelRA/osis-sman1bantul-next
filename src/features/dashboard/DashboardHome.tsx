"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export function DashboardHome() {
  const common = useTranslations("Common");
  const pendingT = useTranslations("Pending");
  const me = useQuery(api.users.getMe);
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
    </main>
  );
}
