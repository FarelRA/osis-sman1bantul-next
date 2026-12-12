"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCompletePasswordRecovery } from "@convex-dev/auth/methods/email-password/react";
import { api } from "@/convex/_generated/api";
import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Loader2 } from "lucide-react";
import { Link } from "@/i18n/navigation";

export function ResetPassword() {
  return (
    <Suspense fallback={null}>
      <Inner />
    </Suspense>
  );
}

function Inner() {
  const params = useSearchParams();
  const emailCode = params.get("code");
  const t = useTranslations("Auth");
  if (emailCode === null) {
    return (
      <ErrorCard title={t("linkIncomplete")} body={null} />
    );
  }
  return <ResetForm emailCode={emailCode} />;
}

function ErrorCard({ title, body }: { title: string; body: string | null }) {
  const t = useTranslations("Auth");
  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {body ? <CardDescription>{body}</CardDescription> : null}
      </CardHeader>
      <CardContent>
        <Button asChild variant="outline">
          <Link href="/login">{t("backToLogin")}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}

function ResetForm({ emailCode }: { emailCode: string }) {
  const t = useTranslations("Auth");
  const router = useRouter();
  const state = useCompletePasswordRecovery(api.auth, { emailCode });
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (state.status === "complete") {
      router.replace("/dashboard");
    }
  }, [state.status, router]);

  if (state.status === "complete") {
    return null;
  }
  if (state.status === "loading") {
    return (
      <Card className="w-full max-w-md">
        <CardContent className="flex items-center gap-3 py-10">
          <Loader2 className="size-5 animate-spin" />
          <p>{t("signingIn")}</p>
        </CardContent>
      </Card>
    );
  }
  if (state.status === "error") {
    const msg =
      state.userError.error === "MISSING_SECRET"
        ? t("linkWrongBrowser")
        : state.userError.error === "INVALID_CHALLENGE"
          ? t("linkInvalid")
          : state.userError.error === "INCORRECT_CODE"
            ? t("linkNotLatest")
            : t("genericError");
    return <ErrorCard title={t("resetTitle")} body={msg} />;
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle>{t("resetTitle")}</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            if (password !== confirm) {
              setError(t("passwordMismatch"));
              return;
            }
            const result = await state.completePasswordRecovery({ newPassword: password });
            if (result.status === "complete") {
              router.replace("/dashboard");
              return;
            }
            if (result.status === "error") {
              setError(
                result.userError.error === "PASSWORD_TOO_SHORT"
                  ? t("errPasswordTooShort", { min: "8" })
                  : t("genericError"),
              );
            }
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="reset-new">{t("newPasswordLabel")}</Label>
            <Input
              id="reset-new"
              type="password"
              autoComplete="new-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">{t("passwordMinHint")}</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="reset-confirm">{t("confirmPasswordLabel")}</Label>
            <Input
              id="reset-confirm"
              type="password"
              autoComplete="new-password"
              required
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </div>
          {error ? (
            <p role="alert" className="text-sm text-destructive">{error}</p>
          ) : null}
          <Button type="submit" className="w-full">
            {t("resetSubmit")}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
