"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { KeyRound, Mail, Trash2 } from "lucide-react";
import { formatDateTime } from "@/lib/format";
import { useTheme } from "next-themes";
import { storeChangeEmailSecret } from "./changeEmailSecret";

function bytesToArrayBuffer(bytes: ArrayBuffer): Uint8Array<ArrayBuffer> {
  return new Uint8Array(bytes);
}

export function SecuritySettings({ locale }: { locale: "id" | "en" }) {
  const t = useTranslations("Auth");
  const passkeys = useQuery(api.passkeyEnroll.listMyPasskeys);
  const startEnroll = useMutation(api.passkeyEnroll.startEnrollPasskey);
  const finishEnroll = useMutation(api.passkeyEnroll.finishEnrollPasskey);
  const removePasskey = useMutation(api.passkeyEnroll.removeMyPasskey);
  const changePassword = useMutation(api.auth.changePassword);
  const startChangeEmail = useMutation(api.auth.startChangeEmail);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [emailPw, setEmailPw] = useState("");
  const [emailSent, setEmailSent] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);
  const [emailBusy, setEmailBusy] = useState(false);
  const rememberPrefs = useMutation(api.email.rememberEmailPreferences);
  const me = useQuery(api.users.getMe);
  const setMyName = useMutation(api.users.setMyName);
  const [displayName, setDisplayName] = useState("");
  const [nameLoadedFor, setNameLoadedFor] = useState<string | null>(null);
  if (me && nameLoadedFor !== me._id) {
    setNameLoadedFor(me._id);
    setDisplayName(me.name ?? "");
  }
  const [nameBusy, setNameBusy] = useState(false);
  const { theme } = useTheme();

  async function submitChangePassword() {
    if (pwBusy) return;
    setPwBusy(true);
    if (newPw !== confirmPw) {
      setPwBusy(false);
      toast.error(t("passwordMismatch"));
      return;
    }
    try {
      const res = await changePassword({
        currentPassword: currentPw,
        newPassword: newPw,
        signOutOtherSessions: true,
      });
      if (res.success) {
        toast.success(t("passwordChanged"));
        setCurrentPw("");
        setNewPw("");
        setConfirmPw("");
        return;
      }
      const err = res.userError;
      if (err.error === "INVALID_CREDENTIALS") toast.error(t("errWrongPassword"));
      else if (err.error === "RATE_LIMITED") toast.error(t("rateLimited"));
      else if (err.error === "PASSWORD_TOO_SHORT")
        toast.error(t("errPasswordTooShort", { min: String(err.minimumLength ?? 8) }));
      else toast.error(t("genericError"));
    } catch {
      toast.error(t("genericError"));
    } finally {
      setPwBusy(false);
    }
  }

  async function submitChangeEmail() {
    if (emailBusy) return;
    setEmailBusy(true);
    try {
      // Capture recipient preferences for the NEW address first, so the
      // branded mail resolves this session's locale/theme/origin and the
      // CTA lands back on the host the change was started from.
      try {
        await rememberPrefs({
          email: newEmail,
          locale: locale === "en" ? "en" : "id",
          theme: theme === "light" || theme === "dark" ? theme : "system",
          origin: window.location.origin,
        });
      } catch {
        // Personalization is best-effort; the change itself still proceeds.
      }
      const res = await startChangeEmail({ newEmail, currentPassword: emailPw });
      if (res.success) {
        // Completion happens from the emailed link in this same browser;
        // the library binds the challenge to this stored secret.
        storeChangeEmailSecret(res.browserSecret, newEmail);
        setEmailSent(true);
        setEmailPw("");
        return;
      }
      const err = res.userError;
      if (err.error === "INVALID_CREDENTIALS") toast.error(t("errWrongPassword"));
      else if (err.error === "RATE_LIMITED") toast.error(t("rateLimited"));
      else if (err.error === "EMAIL_TAKEN") toast.error(t("errEmailTaken"));
      else if (err.error === "INVALID_EMAIL") toast.error(t("invalidEmail"));
      else toast.error(t("genericError"));
    } catch {
      toast.error(t("genericError"));
    } finally {
      setEmailBusy(false);
    }
  }

  async function enroll() {
    setBusy(true);
    try {
      const origin = window.location.origin;
      const opts = await startEnroll({ password, origin });
      const credential = await navigator.credentials.create({
        publicKey: {
          challenge: bytesToArrayBuffer(opts.challenge),
          rp: { id: opts.rpId, name: opts.rpName },
          user: {
            id: bytesToArrayBuffer(opts.userHandle),
            name: opts.userName,
            displayName: opts.userName,
          },
          pubKeyCredParams: [
            { type: "public-key", alg: -7 },
            { type: "public-key", alg: -257 },
          ],
          authenticatorSelection: {
            residentKey: "required",
            requireResidentKey: true,
            userVerification: "required",
          },
          timeout: 540000,
          attestation: "none",
          extensions: {},
          excludeCredentials: opts.excludeCredentials.map((c) => ({
            id: bytesToArrayBuffer(c.id),
            type: "public-key" as const,
            transports: c.transports as AuthenticatorTransport[] | undefined,
          })),
        },
      });
      if (!credential) throw new Error("Passkey creation was cancelled");
      const response = (
        credential as PublicKeyCredential & {
          toJSON: () => unknown;
        }
      ).toJSON();
      const result = await finishEnroll({
        response: response as never,
        origin,
      });
      if (!result.success) {
        toast.error(result.error ?? t("genericError"));
        return;
      }
      toast.success(t("passkeyAdded"));
      setPassword("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("genericError"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-2xl space-y-6 px-4 py-8">
      <h1 className="text-2xl font-bold">{t("securityTitle")}</h1>
      <Card>
        <CardHeader>
          <CardTitle>{t("displayName")}</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            className="flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (nameBusy || !displayName.trim()) return;
              setNameBusy(true);
              try {
                await setMyName({ name: displayName });
                toast.success(t("displayNameSaved"));
              } catch {
                toast.error(t("genericError"));
              } finally {
                setNameBusy(false);
              }
            }}
          >
            <Input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              aria-label={t("displayName")}
              className="max-w-sm"
            />
            <Button type="submit" size="sm" disabled={nameBusy || !displayName.trim()}>
              {t("displayName")}
            </Button>
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="size-5" /> {t("enrollTitle")}
          </CardTitle>
          <CardDescription>{t("enrolledNote")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {passkeys === undefined ? (
            <p className="text-sm text-muted-foreground">…</p>
          ) : passkeys.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noPasskeysYet")}</p>
          ) : (
            <ul className="space-y-2">
              {passkeys.map((p) => (
                <li
                  key={p.passkeyId}
                  className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm"
                >
                  <span>
                    {p.name ?? "Passkey"} · {formatDateTime(p.createdAt, locale)}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-destructive"
                    disabled={!password}
                    title={t("enrollPasswordLabel")}
                    onClick={async () => {
                      try {
                        const ok = await removePasskey({
                          passkeyId: p.passkeyId,
                          password,
                        });
                        if (ok) toast.success(t("passkeyRemoved"));
                      } catch (e) {
                        toast.error(
                          e instanceof Error ? e.message : t("errWrongPassword"),
                        );
                      }
                    }}
                  >
                    <Trash2 className="mr-1 size-4" /> {t("removePasskey")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="space-y-2">
            <Label htmlFor="enroll-password">{t("enrollPasswordLabel")}</Label>
            <Input
              id="enroll-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <Button type="button" onClick={enroll} disabled={busy || !password}>
            <KeyRound className="mr-2 size-4" /> {t("enrollButton")}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="size-5" /> {t("changePasswordTitle")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void submitChangePassword();
            }}
          >
          <div className="space-y-2">
            <Label htmlFor="chg-current">{t("currentPasswordLabel")}</Label>
            <Input
              id="chg-current"
              type="password"
              autoComplete="current-password"
              value={currentPw}
              onChange={(e) => setCurrentPw(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="chg-new">{t("newPasswordLabel")}</Label>
            <Input
              id="chg-new"
              type="password"
              autoComplete="new-password"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="chg-confirm">{t("confirmPasswordLabel")}</Label>
            <Input
              id="chg-confirm"
              type="password"
              autoComplete="new-password"
              value={confirmPw}
              onChange={(e) => setConfirmPw(e.target.value)}
            />
          </div>
          <p className="text-xs text-muted-foreground">{t("passwordMinHint")}</p>
          <Button
            type="submit"
            disabled={pwBusy || !currentPw || !newPw || !confirmPw}
          >
            {t("changePasswordButton")}
          </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Mail className="size-5" /> {t("changeEmailTitle")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void submitChangeEmail();
            }}
          >
          <div className="space-y-2">
            <Label htmlFor="chg-email">{t("newEmailLabel")}</Label>
            <Input
              id="chg-email"
              type="email"
              autoComplete="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="chg-email-pw">{t("currentPasswordLabel")}</Label>
            <Input
              id="chg-email-pw"
              type="password"
              autoComplete="current-password"
              value={emailPw}
              onChange={(e) => setEmailPw(e.target.value)}
            />
          </div>
          {emailSent ? (
            <p role="status" className="text-sm text-muted-foreground">
              {t("changeEmailSent")}
            </p>
          ) : null}
          <Button
            type="submit"
            disabled={emailBusy || !newEmail || !emailPw}
          >
            {t("changeEmailButton")}
          </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
