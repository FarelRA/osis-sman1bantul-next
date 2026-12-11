"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { useAuthActions } from "@convex-dev/auth/react";
import { ConvexHttpClient } from "convex/browser";
import { useConvex, useConvexAuth, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { KeyRound } from "lucide-react";
import {
  authenticatePasskey,
  isPasskeyCancelled,
} from "./passkeyCeremonies";

/**
 * Passkey sign-in on every host: ceremonies run against the multi-origin
 * mutations (convex/passkeyMultiOrigin.ts), which derive the RP ID from
 * this page's origin. The same account sign-in therefore works on the
 * canonical domain, the school domain, and localhost. There is deliberately no
 * passkey registration here: accounts are created by email+password
 * registration first, then enrol a passkey while signed in.
 */
export function PasskeyLogin() {
  const t = useTranslations("Auth");
  const router = useRouter();
  const convex = useConvex();
  const { isAuthenticated } = useConvexAuth();
  const { setSession } = useAuthActions();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [unsupported] = useState(
    () =>
      typeof window !== "undefined" && !("PublicKeyCredential" in window),
  );
  const pageLocale = useLocale();
  const { theme } = useTheme();
  const rememberPrefs = useMutation(api.email.rememberEmailPreferences);
  // Finish mutations go through the SSR auth proxy (same pattern the
  // library hooks use): it moves the minted refresh token into an
  // httpOnly cookie and returns a slim bundle, which setSession accepts.
  // Calling the finish mutations directly would leak the refresh token
  // to browser storage, which setSession refuses in SSR mode.
  const signInClient = useMemo(
    () =>
      new ConvexHttpClient("/auth/signin?path=", {
        skipConvexDeploymentUrlCheck: true,
      }),
    [],
  );

  useEffect(() => {
    if (isAuthenticated) router.replace("/dashboard");
  }, [isAuthenticated, router]);

  const completeWithTokens = useCallback(
    async (
      result:
        | { status: "complete"; tokens: Parameters<typeof setSession>[0] }
        | { status: "error"; userError: { error: string } },
    ) => {
      if (result.status === "complete") {
        await setSession(result.tokens);
        router.replace("/dashboard");
        return true;
      }
      console.error("Passkey sign-in failed:", result.userError.error);
      setError(t("genericError"));
      return false;
    },
    [router, setSession, t],
  );

  // Passkey autofill (conditional mediation) when the browser offers it.
  useEffect(() => {
    if (isAuthenticated || unsupported) return;
    const PublicKey = window.PublicKeyCredential as
      | (typeof PublicKeyCredential & {
          isConditionalMediationAvailable?: () => Promise<boolean>;
        })
      | undefined;
    if (!PublicKey?.isConditionalMediationAvailable) return;
    let cancelled = false;
    const controller = new AbortController();
    void (async () => {
      try {
        const available = await PublicKey.isConditionalMediationAvailable();
        if (!available || cancelled) return;
        const origin = window.location.origin;
        const start = await convex.mutation(api.passkeyMultiOrigin.startPasskeyAutofill, {
          origin,
        });
        const response = await authenticatePasskey(start.options, {
          mediation: "conditional",
          signal: controller.signal,
        });
        if (cancelled) return;
        const result = await signInClient.mutation(api.auth.finishPasskeySignIn, {
          origin,
          response: response as never,
        });
        if (!cancelled && result.status === "complete") {
          await setSession(result.tokens);
          router.replace("/dashboard");
        }
      } catch {
        // Aborted/unavailable autofill is normal; the button still works.
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [convex, isAuthenticated, router, setSession, signInClient, unsupported]);

  if (unsupported) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    const origin = window.location.origin;
    try {
      await rememberPrefs({
        email,
        locale: pageLocale === "en" ? "en" : "id",
        theme: theme === "light" || theme === "dark" ? theme : "system",
        origin,
      }).catch(() => {});
      const start = await convex.mutation(api.passkeyMultiOrigin.startPasskeySignIn, {
        email,
        origin,
      });
      if (!start.success) {
        console.error("Passkey sign-in failed:", start.userError.error);
        setError(t("genericError"));
        return;
      }
      const response = await authenticatePasskey(start.options);
      const result = await signInClient.mutation(api.auth.finishPasskeySignIn, {
        origin,
        response: response as never,
      });
      await completeWithTokens(result);
    } catch (err) {
      if (!isPasskeyCancelled(err)) {
        console.error("Passkey sign-in failed:", err);
        setError(t("genericError"));
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="w-full max-w-md space-y-3">
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        {t("passkeyTitle")}
        <span className="h-px flex-1 bg-border" />
      </div>
      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="space-y-2">
          <Label htmlFor="passkey-email">{t("passkeyUsername")}</Label>
          <Input
            id="passkey-email"
            name="email"
            type="email"
            autoComplete="email webauthn"
            required
            disabled={pending}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        {error ? (
          <p role="alert" className="text-sm text-destructive">{error}</p>
        ) : null}
        <Button type="submit" variant="secondary" className="w-full" disabled={pending}>
          <KeyRound className="mr-2 size-4" />
          {pending ? t("passkeyWaiting") : t("passkeyContinue")}
        </Button>
      </form>
      <p className="text-center text-xs text-muted-foreground">
        {t("passkeyNote")}
      </p>
    </div>
  );
}
