"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useMutation } from "convex/react";
import { Loader2 } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { useRouter, Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function Restore({ token }: { token: string }) {
  const t = useTranslations("Register");
  const redeem = useMutation(api.registrations.public.redeemRestoreToken);
  const router = useRouter();
  const doneRef = useRef(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    redeem({ token })
      .then(async (res) => {
        localStorage.setItem(
          `osis:claim:${res.slug}`,
          JSON.stringify({ code: res.code, claimToken: res.claimToken }),
        );
        await fetch("/api/claim-cookie", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ value: res.claimCookie }),
        }).catch(() => undefined);
        // The pre-restore wizard attempt no longer matches the rotated
        // claim; drop it so the next start is a fresh attempt.
        localStorage.removeItem(`osis:attempt:${res.slug}`);
        router.replace({
          pathname: "/register/[formSlug]",
          params: { formSlug: res.slug },
        });
      })
      .catch(() => {
        setFailed(true);
      });
  }, [token, redeem, router]);

  if (failed) {
    return (
      <main className="flex min-h-svh items-center justify-center px-4">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>{t("invalidLink")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p role="alert" className="text-muted-foreground">
              {t("restoreFailed")}
            </p>
            <Button asChild>
              <Link href="/">{t("back")}</Link>
            </Button>
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main className="flex min-h-svh items-center justify-center px-4">
      <p className="flex items-center gap-2 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" /> {t("restoring")}
      </p>
    </main>
  );
}
