"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useQuery } from "convex/react";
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
  const [codeInput, setCodeInput] = useState(initialCode ?? "");
  const [code, setCode] = useState<string | null>(initialCode ?? null);
  const result = useQuery(
    api.registrations.public.checkStatus,
    code ? { code } : "skip",
  );

  const statusLabel = (s: string) =>
    s === "verified"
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
            setCode(codeInput.trim().toUpperCase() || null);
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="status-code">{t("statusCodeLabel")}</Label>
            <Input
              id="status-code"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              placeholder="REG-XXXXXXXXXX"
              required
            />
          </div>
          <Button type="submit" className="w-full">{t("statusCheck")}</Button>
        </form>
        {code && result === null ? (
          <p className="text-sm text-muted-foreground">{t("statusNotFound")}</p>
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
