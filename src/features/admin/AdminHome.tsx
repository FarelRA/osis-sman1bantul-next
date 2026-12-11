"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { useMutation, useQuery } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { api } from "@/convex/_generated/api";
import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { LanguageSwitcher } from "@/components/language-switcher";

export function AdminHome() {
  const t = useTranslations("Common");
  const pendingT = useTranslations("Pending");
  const me = useQuery(api.users.getMe);
  const claimRole = useMutation(api.users.claimRole);
  const { signOut } = useAuthActions();
  const router = useRouter();
  const claimedRef = useRef(false);

  useEffect(() => {
    if (me?.role === "pending" && !claimedRef.current) {
      claimedRef.current = true;
      void claimRole().catch(() => {});
    }
  }, [me?.role, claimRole]);

  if (me === undefined) {
    return <p className="p-6 text-sm text-muted-foreground">{t("loading")}</p>;
  }
  if (me === null) {
    return null; // proxy redirects signed-out users to /login
  }

  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Admin</h1>
        <div className="flex items-center gap-2">
          <LanguageSwitcher />
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              await signOut();
              router.push("/login");
            }}
          >
            {t("signOut")}
          </Button>
        </div>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-3">
            {me.name ?? me.email ?? "—"}
            <Badge variant="secondary">{me.role}</Badge>
          </CardTitle>
          <CardDescription>{me.email ?? ""}</CardDescription>
        </CardHeader>
        {me.role === "pending" ? (
          <CardContent>
            <p className="font-medium">{pendingT("title")}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {pendingT("body")}
            </p>
          </CardContent>
        ) : null}
      </Card>
    </main>
  );
}
