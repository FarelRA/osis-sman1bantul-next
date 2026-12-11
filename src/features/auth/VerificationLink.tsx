"use client";

import { Suspense, useEffect, useRef } from "react";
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

/** Landing page for the registration validation email (?code=…). */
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
  return <CompleteWithCode emailCode={emailCode} />;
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
