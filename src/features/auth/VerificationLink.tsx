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

export const CHANGE_EMAIL_SECRET_KEY = "osis:change-email-secret";

function readChangeEmailSecret(): string | null {
  try {
    return localStorage.getItem(CHANGE_EMAIL_SECRET_KEY);
  } catch {
    return null;
  }
}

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
  // A stored change-email secret means this code completes an email
  // change for the signed-in account; otherwise it is a sign-up code.
  const secret = readChangeEmailSecret();
  if (secret) {
    return <CompleteEmailChange emailCode={emailCode} browserSecret={secret} />;
  }
  return <CompleteWithCode emailCode={emailCode} />;
}

function CompleteEmailChange({
  emailCode,
  browserSecret,
}: {
  emailCode: string;
  browserSecret: string;
}) {
  const t = useTranslations("Auth");
  const completeChangeEmail = useMutation(api.auth.completeChangeEmail);
  const ranRef = useRef(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (ranRef.current) return;
    ranRef.current = true;
    void (async () => {
      try {
        const res = await completeChangeEmail({ emailCode, browserSecret });
        if (res.success) {
          try {
            localStorage.removeItem(CHANGE_EMAIL_SECRET_KEY);
          } catch {
            // Storage unavailable; secret is single-use server-side anyway.
          }
          setDone(true);
          return;
        }
        const err = res.userError.error;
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
  }, [completeChangeEmail, emailCode, browserSecret, t]);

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
  if (errorMessage) {
    return <ErrorCard title={t("title")} body={errorMessage} />;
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
