"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useSendEmailMagicLink } from "@convex-dev/auth/methods/email-magic-link/react";
import { api } from "@/convex/_generated/api";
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
import { MailCheck } from "lucide-react";

export function LoginForm() {
  const t = useTranslations("Auth");
  const { sendMagicLink, pending } = useSendEmailMagicLink(api.auth);
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  if (sentTo !== null) {
    return (
      <Card className="w-full max-w-md">
        <CardHeader>
          <MailCheck className="mb-2 size-8 text-navy-700 dark:text-navy-300" />
          <CardTitle>{t("sentTitle")}</CardTitle>
          <CardDescription>
            {t("sentBody", { email: sentTo })}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">{t("sameBrowser")}</p>
          <Button variant="outline" onClick={() => setSentTo(null)}>
            {t("useAnother")}
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>{t("subtitle")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            const result = await sendMagicLink({ email });
            if (result.success) {
              setSentTo(email);
              return;
            }
            setError(() => {
              switch (result.userError.error) {
                case "INVALID_EMAIL":
                  return t("invalidEmail");
                case "RATE_LIMITED":
                  return t("rateLimited", {
                    minutes: Math.ceil(result.userError.retryAfterMs / 60_000),
                  });
                case "OTHER_ERROR":
                  console.error("Sign-in failed:", result.userError.cause);
                  return t("genericError");
                default:
                  result.userError satisfies never;
                  return t("genericError");
              }
            });
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="login-email">{t("emailLabel")}</Label>
            <Input
              id="login-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              disabled={pending}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t("emailPlaceholder")}
            />
          </div>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <Button type="submit" className="w-full" disabled={pending}>
            {pending ? t("sending") : t("sendLink")}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
