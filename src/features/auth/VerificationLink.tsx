"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useMutation } from "convex/react";
import { useCompleteSignUpWithEmailPassword } from "@convex-dev/auth/methods/email-password/react";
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
import { Loader2 } from "lucide-react";
import { Link } from "@/i18n/navigation";

import {
  CHANGE_EMAIL_SECRET_KEY,
  clearChangeEmailSecret,
  readChangeEmailSecret,
} from "./changeEmailSecret";

export { CHANGE_EMAIL_SECRET_KEY, clearChangeEmailSecret };

/** Landing page for validation and email-change links (?code=…). */
export function VerificationLink() {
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
    return <ErrorCard title={t("linkIncomplete")} body={null} />;
  }
  // Email-change links carry purpose=change-email; sign-up links carry
  // purpose=signup and always complete sign-up, even if a fresh
  // email-change secret exists in this browser. With no purpose marker,
  // a fresh stored secret routes to email-change completion.
  const purpose = params.get("purpose");
  const stored = readChangeEmailSecret();
  if (purpose === "signup") {
    return <CompleteWithCode emailCode={emailCode} />;
  }
  if (purpose === "change-email" || stored) {
    return (
      <CompleteEmailChange
        emailCode={emailCode}
        browserSecret={stored?.secret ?? null}
      />
    );
  }
  return <CompleteWithCode emailCode={emailCode} />;
}

function CompleteEmailChange({
  emailCode,
  browserSecret,
}: {
  emailCode: string;
  browserSecret: string | null;
}) {
  const t = useTranslations("Auth");
  const completeChangeEmail = useMutation(api.auth.completeChangeEmail);
  const ranRef = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const missingSecret = browserSecret === null;

  useEffect(() => {
    if (missingSecret || ranRef.current) return;
    ranRef.current = true;
    void (async () => {
      try {
        const res = await completeChangeEmail({
          emailCode,
          browserSecret: browserSecret as string,
        });
        if (res.success) {
          clearChangeEmailSecret();
          setDone(true);
          return;
        }
        const err = res.userError.error;
        // Terminal failures clear the stored secret so it cannot hijack
        // a later sign-up verification in this browser. INCORRECT_CODE
        // keeps the secret: the newest link may still work.
        if (err !== "INCORRECT_CODE") clearChangeEmailSecret();
        setErrorMessage(
          err === "INVALID_CHALLENGE"
            ? t("linkInvalid")
            : err === "INCORRECT_CODE"
              ? t("linkNotLatest")
              : err === "EMAIL_TAKEN"
                ? t("errEmailTaken")
                : err === "WRONG_USER" || err === "NOT_LOGGED_IN"
                  ? t("emailChangeWrongUser")
                  : t("genericError"),
        );
      } catch {
        setErrorMessage(t("genericError"));
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [completeChangeEmail, emailCode, browserSecret, t, attempt]);

  if (done) {
    return (
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>{t("emailChanged")}</CardTitle>
          <CardDescription>{t("emailChangedBody")}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline">
            <Link href="/dashboard/security">{t("backToSecurity")}</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }
  if (missingSecret) {
    return (
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>{t("title")}</CardTitle>
          <CardDescription>{t("linkWrongBrowser")}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline">
            <Link href="/dashboard/security">{t("backToSecurity")}</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }
  if (errorMessage) {
    return (
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>{t("title")}</CardTitle>
          <CardDescription>{errorMessage}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              ranRef.current = false;
              setErrorMessage(null);
              setAttempt((a) => a + 1);
            }}
          >
            {t("retry")}
          </Button>
          <Button asChild variant="outline">
            <Link href="/dashboard/security">{t("backToSecurity")}</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }
  return (
    <Card className="w-full max-w-md">
      <CardContent className="flex items-center gap-3 py-10">
        <Loader2 className="size-5 animate-spin" />
        <p>{t("completingChange")}</p>
      </CardContent>
    </Card>
  );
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

function CompleteWithCode({ emailCode }: { emailCode: string }) {
  const t = useTranslations("Auth");
  const router = useRouter();
  const claimRole = useMutation(api.users.claimRole);
  const claimedRef = useRef(false);
  const state = useCompleteSignUpWithEmailPassword(api.auth, { emailCode });

  useEffect(() => {
    if (state.status !== "complete" || claimedRef.current) return;
    claimedRef.current = true;
    claimRole()
      .then(() => router.replace("/dashboard"))
      .catch(() => router.replace("/dashboard"));
  }, [state.status, claimRole, router]);

  if (state.status === "loading" || state.status === "complete") {
    return (
      <Card className="w-full max-w-md">
        <CardContent className="flex items-center gap-3 py-10">
          <Loader2 className="size-5 animate-spin" />
          <p>{t("signingIn")}</p>
        </CardContent>
      </Card>
    );
  }

  const message = (() => {
    switch (state.userError.error) {
      case "MISSING_SECRET":
        return t("linkWrongBrowser");
      case "INVALID_CHALLENGE":
        return t("linkInvalid");
      case "INCORRECT_CODE":
        return t("linkNotLatest");
      case "EMAIL_TAKEN":
        return t("errEmailTaken");
      case "OTHER_ERROR":
        console.error("Complete sign-up failed:", state.userError.cause);
        return t("genericError");
      default:
        state.userError satisfies never;
        return t("genericError");
    }
  })();

  return <ErrorCard title={t("title")} body={message} />;
}
