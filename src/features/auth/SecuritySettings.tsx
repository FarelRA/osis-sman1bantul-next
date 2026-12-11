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
import { KeyRound, Trash2 } from "lucide-react";
import { formatDateTime } from "@/lib/format";

function bytesToArrayBuffer(bytes: ArrayBuffer): Uint8Array<ArrayBuffer> {
  return new Uint8Array(bytes);
}

export function SecuritySettings({ locale }: { locale: "id" | "en" }) {
  const t = useTranslations("Auth");
  const passkeys = useQuery(api.passkeyEnroll.listMyPasskeys);
  const startEnroll = useMutation(api.passkeyEnroll.startEnrollPasskey);
  const finishEnroll = useMutation(api.passkeyEnroll.finishEnrollPasskey);
  const removePasskey = useMutation(api.passkeyEnroll.removeMyPasskey);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [isSchoolHost] = useState(
    () =>
      typeof window !== "undefined" &&
      window.location.hostname === "osis.sman1bantul.sch.id",
  );

  async function enroll() {
    setBusy(true);
    try {
      const opts = await startEnroll({ password });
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
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="size-5" /> {t("enrollTitle")}
          </CardTitle>
          <CardDescription>{t("enrolledNote")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {isSchoolHost ? (
            <p className="rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
              {t("canonicalHostNote")}
            </p>
          ) : null}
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
                        if (ok) toast.success(t("passkeyAdded"));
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
    </main>
  );
}
