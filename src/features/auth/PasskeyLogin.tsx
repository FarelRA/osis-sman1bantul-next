"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { useSignInWithUsernamePasskey } from "@convex-dev/auth/methods/username-passkey/react";
import { useConvexAuth } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { KeyRound } from "lucide-react";

export function PasskeyLogin() {
  const t = useTranslations("Auth");
  const router = useRouter();
  const { isAuthenticated } = useConvexAuth();
  const { signIn, pending, autofill } = useSignInWithUsernamePasskey(api.auth);
  const [username, setUsername] = useState("");
  const [error, setError] = useState<string | null>(null);
  const isSchoolHost = useSyncExternalStore(
    () => () => {},
    () => window.location.hostname === "osis.sman1bantul.sch.id",
    () => false,
  );

  useEffect(() => {
    if (isAuthenticated) router.replace("/dashboard");
  }, [isAuthenticated, router]);

  return (
    <div className="w-full max-w-md space-y-3">
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        {t("passkeyTitle")}
        <span className="h-px flex-1 bg-border" />
      </div>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          const result = await signIn({ username });
          if (result.status === "complete") {
            router.replace("/dashboard");
            return;
          }
          if (result.status === "error") {
            const code: string = result.userError.error;
            console.error("Passkey sign-in failed:", code, result.userError);
            setError(t("genericError"));
          }
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="passkey-username">{t("passkeyUsername")}</Label>
          <Input
            id="passkey-username"
            name="username"
            type="text"
            autoComplete="username webauthn"
            required
            disabled={pending}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
        </div>
        {error ? (
          <p role="alert" className="text-sm text-destructive">{error}</p>
        ) : null}
        {autofill.lastError ? (
          <p role="alert" className="text-sm text-destructive">
            {t("genericError")}
          </p>
        ) : null}
        <Button type="submit" variant="secondary" className="w-full" disabled={pending}>
          <KeyRound className="mr-2 size-4" />
          {pending ? t("passkeyWaiting") : t("passkeyContinue")}
        </Button>
      </form>
      <p className="text-center text-xs text-muted-foreground">
        {isSchoolHost ? t("passkeySchoolNote") : t("passkeyNote")}
      </p>
    </div>
  );
}
