"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { useMutation } from "convex/react";
import {
  useSignInWithEmailPassword,
  useSignUpWithEmailPassword,
  useStartPasswordRecovery,
} from "@convex-dev/auth/methods/email-password/react";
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
import { MailCheck } from "lucide-react";
import { clearChangeEmailSecret } from "./changeEmailSecret";

type Mode = "login" | "register";

export function LoginForm() {
  const t = useTranslations("Auth");
  const router = useRouter();
  const locale = useLocale();
  const { theme } = useTheme();
  const rememberPrefs = useMutation(api.email.rememberEmailPreferences);

  // Capture language/theme/domain BEFORE the auth mutation that sends mail,
  // so verification/reset emails are personalized to this session. Best
  // effort: personalization must never block authentication.
  async function capturePrefs(address: string) {
    try {
      await rememberPrefs({
        email: address,
        locale: locale === "en" ? "en" : "id",
        theme: theme === "light" || theme === "dark" ? theme : "system",
        origin: window.location.origin,
      });
    } catch {
      // ignore
    }
  }
  const { signIn, pending: signInPending } = useSignInWithEmailPassword(api.auth);
  const { signUp, pending: signUpPending } = useSignUpWithEmailPassword(api.auth);
  const { startPasswordRecovery, pending: recoveryPending } =
    useStartPasswordRecovery(api.auth);

  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const pending = signInPending || signUpPending || recoveryPending;

  function mapError(code: string, extra?: unknown): string {
    switch (code) {
      case "INVALID_CREDENTIALS":
        return t("errInvalidCredentials");
      case "EMAIL_TAKEN":
        return t("errEmailTaken");
      case "PASSWORD_TOO_SHORT": {
        const min =
          extra && typeof extra === "object" && "minimumLength" in extra
            ? String((extra as { minimumLength: unknown }).minimumLength)
            : "8";
        return t("errPasswordTooShort", { min });
      }
      case "RATE_LIMITED":
        return t("genericError");
      default:
        return t("genericError");
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    await capturePrefs(email);
    const result = await signIn({ email, password });
    if (result.status === "complete") {
      router.replace("/dashboard");
      return;
    }
    if (result.status === "error") {
      setError(mapError(result.userError.error, result.userError));
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError(t("passwordMismatch"));
      return;
    }
    // A stale email-change secret from an abandoned security flow must
    // never hijack this sign-up verification in the same browser.
    clearChangeEmailSecret();
    await capturePrefs(email);
    const result = await signUp({ email, password });
    if (result.success) {
      setSentTo(email);
      return;
    }
    setError(mapError(result.userError.error, result.userError));
  }

  async function handleForgot() {
    setError(null);
    if (!email.includes("@")) {
      setError(t("invalidEmail"));
      return;
    }
    await capturePrefs(email);
    const result = await startPasswordRecovery({ email });
    if (result.success) {
      setSentTo(email);
      return;
    }
    setError(mapError(result.userError.error, result.userError));
  }

  if (sentTo !== null) {
    return (
      <Card className="w-full max-w-md">
        <CardHeader>
          <MailCheck className="mb-2 size-8 text-navy-700 dark:text-navy-300" />
          <CardTitle>{t("sentTitle")}</CardTitle>
          <CardDescription>{t("sentBody", { email: sentTo })}</CardDescription>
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
        <div className="mb-2 flex gap-2">
          <Button
            type="button"
            size="sm"
            variant={mode === "login" ? "default" : "outline"}
            onClick={() => { setMode("login"); setError(null); }}
          >
            {t("loginTab")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={mode === "register" ? "default" : "outline"}
            onClick={() => { setMode("register"); setError(null); }}
          >
            {t("registerTab")}
          </Button>
        </div>
        <CardTitle>{mode === "login" ? t("title") : t("registerTab")}</CardTitle>
        <CardDescription>{t("subtitle")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={mode === "login" ? handleLogin : handleRegister}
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
          <div className="space-y-2">
            <Label htmlFor="login-password">{t("passwordLabel")}</Label>
            <Input
              id="login-password"
              name="password"
              type="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              required
              disabled={pending}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {mode === "register" ? (
              <p className="text-xs text-muted-foreground">{t("passwordMinHint")}</p>
            ) : null}
          </div>
          {mode === "register" ? (
            <div className="space-y-2">
              <Label htmlFor="login-confirm">{t("confirmPasswordLabel")}</Label>
              <Input
                id="login-confirm"
                name="confirm-password"
                type="password"
                autoComplete="new-password"
                required
                disabled={pending}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </div>
          ) : null}
          {error ? (
            <p role="alert" className="text-sm text-destructive">{error}</p>
          ) : null}
          <Button type="submit" className="w-full" disabled={pending}>
            {pending
              ? t("sending")
              : mode === "login"
                ? t("title")
                : t("registerSubmit")}
          </Button>
          {mode === "login" ? (
            <Button
              type="button"
              variant="link"
              className="w-full"
              onClick={handleForgot}
              disabled={pending}
            >
              {t("forgotPassword")}
            </Button>
          ) : null}
        </form>
      </CardContent>
    </Card>
  );
}
