"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { pickLocalized } from "@/convex/lib/validators";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export function StatusCheck({
  locale,
  initialCode,
}: {
  locale: "id" | "en";
  initialCode?: string;
}) {
  const t = useTranslations("Register");
  const checkStatus = useMutation(api.registrations.public.checkStatus);
  const [codeInput, setCodeInput] = useState(initialCode ?? "");
  const [result, setResult] = useState<{
    status: string;
    formTitle: { id: string; en?: string };
  } | null>(null);
  const [searched, setSearched] = useState(false);
  const [lookupFailed, setLookupFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const ranInitial = useRef(false);

  async function run(rawCode: string) {
    const normalized = rawCode.trim().toUpperCase();
    if (!normalized) return;
    setBusy(true);
    setLookupFailed(false);
    try {
      setResult(await checkStatus({ code: normalized }));
    } catch {
      setResult(null);
      setLookupFailed(true);
    } finally {
      setSearched(true);
      setBusy(false);
    }
  }

  useEffect(() => {
    if (ranInitial.current || !initialCode) return;
    ranInitial.current = true;
    void run(initialCode);
    // Run once on mount for deep-linked codes; submit handles the rest.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCode]);

  const statusLabel = (s: string) =>
    s === "pending_review"
      ? t("awaitingReview")
      : s === "verified"
      ? t("verified")
      : s === "rejected"
        ? t("rejected")
        : s === "expired"
          ? t("expired")
          : s === "failed"
            ? t("failed")
            : s === "awaiting_document"
              ? t("awaitingDocument")
              : s === "awaiting_payment_online"
                ? t("awaitingOnline")
                : s === "awaiting_payment_offline"
                  ? t("awaitingOffline")
                  : t("inProgress");

  return (
    <Card className="mx-auto w-full max-w-md">
      <CardHeader><CardTitle>{t("statusTitle")}</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run(codeInput);
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="status-code">{t("statusCodeLabel")}</Label>
            <Input
              id="status-code"
              value={codeInput}
              onChange={(e) => {
                setCodeInput(e.target.value);
                setResult(null);
                setSearched(false);
                setLookupFailed(false);
              }}
              placeholder="REG-XXXXXXXXXX"
              required
            />
          </div>
          <Button type="submit" className="w-full" disabled={busy}>{t("statusCheck")}</Button>
        </form>
        {searched && result === null && !lookupFailed ? (
          <p className="text-sm text-muted-foreground">{t("statusNotFound")}</p>
        ) : null}
        {lookupFailed ? (
          <p role="alert" className="text-sm text-destructive">
            {t("genericError")}
          </p>
        ) : null}
        {result ? (
          <div className="flex items-center justify-between rounded-lg border px-3 py-2">
            <span className="text-sm">{pickLocalized(result.formTitle, locale)}</span>
            <Badge>{statusLabel(result.status)}</Badge>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
