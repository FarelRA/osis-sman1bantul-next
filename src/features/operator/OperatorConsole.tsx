"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { QrCode, Search, MapPin, CheckCircle2, Gift, Wallet, XCircle } from "lucide-react";
import { StaffAndLocations } from "@/features/operator/StaffManager";

type Participant = {
  id: Id<"registrations">;
  code: string;
  status: string;
  name: string;
  phone: string | null;
  studentNumber: string | null;
  paymentMethod: string | null;
  assignedClass: string | null;
  assignedGate: string | null;
  hasPaymentProof: boolean;
  paymentProofUrl: string | null;
  checkedInAt: number | null;
  merchGivenAt: number | null;
  currentLocationId: Id<"formLocations"> | null;
  currentLocationName: string | null;
};

export function OperatorConsole({ formSlug }: { formSlug: string }) {
  const t = useTranslations("Operator");
  const myForms = useQuery(api.operator.operator.myForms);
  const me = useQuery(api.users.getMe);
  const meRole = me?.role;
  const formEntry = myForms?.find((f) => f.slug === formSlug);
  const formId = formEntry?.formId;
  const isLead = formEntry?.isLead ?? false;

  const stats = useQuery(
    api.operator.operator.getStats,
    formId ? { formId } : "skip",
  );
  const locations = useQuery(
    api.operator.operator.listLocations,
    formId ? { formId } : "skip",
  );
  const broadcasts = useQuery(
    api.operator.operator.listBroadcasts,
    formId ? { formId } : "skip",
  );

  const [codeInput, setCodeInput] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [participantOverride, setParticipantOverride] = useState<Participant | null>(null);
  const [searched, setSearched] = useState(false);
  const [note, setNote] = useState("");
  const [broadcastText, setBroadcastText] = useState("");
  const [scanning, setScanning] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const readerRef = useRef<{ stop: () => void } | null>(null);

  const lookupQuery = useQuery(
    api.operator.operator.lookup,
    formId && codeInput.trim().length >= 4 && searched
      ? { formSlug, code: codeInput.trim() }
      : "skip",
  );
  const searchQuery = useQuery(
    api.operator.operator.searchParticipants,
    formId && searchInput.trim().length >= 2 && searched
      ? { formSlug, query: searchInput.trim() }
      : "skip",
  );

  const participant: Participant | null =
    participantOverride ?? lookupQuery ?? null;
  const results: Participant[] =
    participantOverride === null && lookupQuery ? [] : (searchQuery ?? []);

  const checkIn = useMutation(api.operator.operator.checkIn);
  const giveMerch = useMutation(api.operator.operator.giveMerch);
  const setLocation = useMutation(api.operator.operator.setLocation);
  const verifyPayment = useMutation(api.operator.operator.verifyPaymentManually);
  const denyPayment = useMutation(api.operator.operator.denyPayment);
  const postBroadcast = useMutation(api.operator.operator.postBroadcast);

  async function startScan() {
    try {
      const { BrowserMultiFormatReader } = await import("@zxing/browser");
      const reader = new BrowserMultiFormatReader();
      readerRef.current = reader as unknown as { stop: () => void };
      setScanning(true);
      const devices = await BrowserMultiFormatReader.listVideoInputDevices();
      const deviceId = devices[devices.length - 1]?.deviceId;
      await reader.decodeFromVideoDevice(deviceId, videoRef.current ?? undefined, (result) => {
        if (result) {
          const text = result.getText();
          const match = text.match(/REG-[A-Z0-9]+/i);
          const code = (match?.[0] ?? text).trim();
          setCodeInput(code);
          setSearched(true);
          stopScan();
        }
      });
    } catch {
      toast.error(t("cameraError"));
      setScanning(false);
    }
  }

  function stopScan() {
    try {
      readerRef.current?.stop();
    } catch {
      // already stopped
    }
    readerRef.current = null;
    setScanning(false);
  }

  useEffect(() => () => stopScan(), []);

  function downloadCsv(filename: string, rows: string[][]) {
    const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const csv = "\uFEFF" + rows.map((r) => r.map(escape).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  const attendees = useQuery(
    api.operator.operator.exportAttendees,
    formId ? { formId } : "skip",
  );
  const opEvents = useQuery(
    api.operator.operator.exportOperatorEvents,
    formId ? { formId } : "skip",
  );

  if (myForms === undefined) return <p className="p-6 text-muted-foreground">…</p>;
  if (!formId) {
    return (
      <main className="mx-auto max-w-lg px-4 py-16 text-center">
        <p className="text-muted-foreground">{t("noAccess")}</p>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-8">
      <h1 className="text-2xl font-bold">{t("title")}</h1>

      {broadcasts && broadcasts.length > 0 ? (
        <div className="space-y-2">
          {broadcasts.map((b) => (
            <p key={b._id} className="rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
              {b.message}
            </p>
          ))}
        </div>
      ) : null}

      {isLead ? (
        <form
          className="flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!broadcastText.trim()) return;
            await postBroadcast({ formId, message: broadcastText });
            setBroadcastText("");
          }}
        >
          <Input
            value={broadcastText}
            onChange={(e) => setBroadcastText(e.target.value)}
            placeholder={t("broadcastPlaceholder")}
          />
          <Button type="submit" size="sm">{t("postBroadcast")}</Button>
        </form>
      ) : null}

      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><QrCode className="size-5" /> {t("scan")}</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {scanning ? (
            <div className="space-y-3">
              <video ref={videoRef} className="w-full rounded-lg bg-black" muted playsInline />
              <Button type="button" variant="outline" onClick={stopScan}>{t("stopScan")}</Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={startScan}>
                <QrCode className="mr-2 size-4" /> {t("startScan")}
              </Button>
              <label className="inline-flex cursor-pointer items-center rounded-md border px-3 py-2 text-sm font-medium hover:bg-muted">
                {t("scan")}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  aria-label={t("scan")}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    try {
                      const { BrowserMultiFormatReader } = await import(
                        "@zxing/browser"
                      );
                      const reader = new BrowserMultiFormatReader();
                      const url = URL.createObjectURL(file);
                      const result = await reader.decodeFromImageUrl(url);
                      URL.revokeObjectURL(url);
                      const text = result.getText();
                      const match = text.match(/REG-[A-Z0-9]+/i);
                      setParticipantOverride(null);
                      setCodeInput((match?.[0] ?? text).trim());
                      setSearched(true);
                    } catch {
                      toast.error(t("cameraError"));
                    }
                  }}
                />
              </label>
            </div>
          )}
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setParticipantOverride(null);
              setSearched(true);
            }}
          >
            <div className="flex-1 space-y-2">
              <Label htmlFor="op-code">{t("codeLabel")}</Label>
              <Input
                id="op-code"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value)}
                placeholder="REG-…"
              />
            </div>
            <Button type="submit" className="self-end"><Search className="mr-1 size-4" /> {t("lookup")}</Button>
          </form>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setParticipantOverride(null);
              setSearched(true);
            }}
          >
            <div className="flex-1 space-y-2">
              <Label htmlFor="op-search">{t("manual")}</Label>
              <Input
                id="op-search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t("searchPlaceholder")}
              />
            </div>
            <Button type="submit" variant="secondary" className="self-end"><Search className="mr-1 size-4" /> {t("lookup")}</Button>
          </form>
        </CardContent>
      </Card>

      {searched && !participant && results.length === 0 ? (
        <p className="text-muted-foreground">{t("notFound")}</p>
      ) : null}

      {results.length > 0 && !participant ? (
        <div className="space-y-2">
          {results.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setParticipantOverride(r)}
              className="flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-sm hover:bg-muted"
            >
              <span>{r.name} <span className="text-muted-foreground">· {r.code}</span></span>
              <Badge variant="secondary">{r.status}</Badge>
            </button>
          ))}
        </div>
      ) : null}

      {participant ? (
        <ParticipantCard
          participant={participant}
          locations={locations ?? []}
          note={note}
          setNote={setNote}
          onAction={async (action) => {
            try {
              if (action === "checkIn") setParticipantOverride(await checkIn({ registrationId: participant.id }));
              if (action === "merch") setParticipantOverride(await giveMerch({ registrationId: participant.id }));
              if (action === "verifyPayment") setParticipantOverride(await verifyPayment({ registrationId: participant.id }));
              if (action === "denyPayment") setParticipantOverride(await denyPayment({ registrationId: participant.id, note: note || undefined }));
              toast.success("OK");
            } catch (e) {
              toast.error(e instanceof Error ? e.message : "Failed");
            }
          }}
          onSetLocation={async (locationId) => {
            try {
              setParticipantOverride(await setLocation({ registrationId: participant.id, locationId }));
            } catch (e) {
              toast.error(e instanceof Error ? e.message : "Failed");
            }
          }}
        />
      ) : null}

      {stats ? (
        <Card>
          <CardHeader><CardTitle>{t("stats")}</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-3 gap-3 text-center">
              <Stat label={t("total")} value={stats.total} />
              <Stat label={t("checkedIn")} value={stats.checkedIn} />
              <Stat label={t("merchGiven")} value={stats.merchGiven} />
            </div>
            {stats.locations.length > 0 ? (
              <ul className="space-y-1 text-sm">
                {stats.locations.map((l) => (
                  <li key={l.locationId} className="flex justify-between">
                    <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" /> {l.name}</span>
                    <span className="font-medium">{l.count}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="flex flex-wrap gap-2 pt-2">
              <Button
                type="button" variant="outline" size="sm"
                disabled={!attendees}
                onClick={() => attendees && downloadCsv("attendees.csv", [
                  Object.keys(attendees[0] ?? {}).length ? Object.keys(attendees[0] as object) : ["code"],
                  ...attendees.map((a) => Object.values(a).map((v) => (v === null ? "" : String(v)))),
                ])}
              >
                {t("exportAttendees")}
              </Button>
              <Button
                type="button" variant="outline" size="sm"
                disabled={!opEvents}
                onClick={() => opEvents && downloadCsv("operator-events.csv", [
                  ["timestamp", "type", "code", "name", "operator", "location"],
                  ...opEvents.map((e) => [
                    new Date(e.timestamp).toISOString(), e.type, e.code, e.name, e.operator, e.location,
                  ]),
                ])}
              >
                {t("exportEvents")}
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {isLead ? (
        <StaffAndLocations
          formId={formId}
          canManageStaff={meRole === "site_admin" || meRole === "form_admin"}
        />
      ) : null}
    </main>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg bg-muted px-2 py-3">
      <div className="text-xl font-bold tabular-nums">{value}</div>
      <div className="text-[11px] text-muted-foreground">{label}</div>
    </div>
  );
}

function ParticipantCard({
  participant,
  locations,
  note,
  setNote,
  onAction,
  onSetLocation,
}: {
  participant: Participant;
  locations: Array<{ _id: Id<"formLocations">; name: string }>;
  note: string;
  setNote: (v: string) => void;
  onAction: (a: "checkIn" | "merch" | "verifyPayment" | "denyPayment") => void;
  onSetLocation: (id: Id<"formLocations"> | null) => void;
}) {
  const t = useTranslations("Operator");
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {participant.name}
          <Badge>{participant.status}</Badge>
          <span className="font-mono text-sm">{participant.code}</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-1 text-sm text-muted-foreground sm:grid-cols-2">
          {participant.phone ? <p>WhatsApp: {participant.phone}</p> : null}
          {participant.studentNumber ? <p>No. induk: {participant.studentNumber}</p> : null}
          {participant.assignedClass ? <p>Kelas: {participant.assignedClass}</p> : null}
          {participant.assignedGate ? <p>Gerbang: {participant.assignedGate}</p> : null}
          <p>{t("currentLocation")}: {participant.currentLocationName ?? t("noLocation")}</p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button type="button" onClick={() => onAction("checkIn")} disabled={Boolean(participant.checkedInAt)}>
            <CheckCircle2 className="mr-1 size-4" /> {t("checkIn")}
          </Button>
          <Button type="button" variant="secondary" onClick={() => onAction("merch")} disabled={Boolean(participant.merchGivenAt)}>
            <Gift className="mr-1 size-4" /> {t("merch")}
          </Button>
        </div>

        <div className="space-y-2">
          <Label>{t("setLocation")}</Label>
          <div className="flex gap-2">
            <Select
              value={participant.currentLocationId ?? ""}
              onValueChange={(v) => onSetLocation(v ? (v as Id<"formLocations">) : null)}
            >
              <SelectTrigger className="flex-1"><SelectValue placeholder={t("noLocation")} /></SelectTrigger>
              <SelectContent>
                {locations.map((l) => (
                  <SelectItem key={l._id} value={l._id}>{l.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button type="button" variant="outline" size="sm" onClick={() => onSetLocation(null)}>
              {t("clearLocation")}
            </Button>
          </div>
        </div>

        {participant.hasPaymentProof ? (
          <div className="space-y-2">
            {participant.paymentProofUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={participant.paymentProofUrl} alt="Payment proof" className="max-h-56 rounded-lg object-contain" />
            ) : (
              <p className="text-sm text-muted-foreground">✓ {t("verifyPayment")}</p>
            )}
            <div className="flex gap-2">
              <Button type="button" onClick={() => onAction("verifyPayment")}>
                <Wallet className="mr-1 size-4" /> {t("verifyPayment")}
              </Button>
              <Button type="button" variant="destructive" onClick={() => onAction("denyPayment")}>
                <XCircle className="mr-1 size-4" /> {t("denyPayment")}
              </Button>
            </div>
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("paymentNote")} />
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
