"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useAction, useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Link } from "@/i18n/navigation";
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
import { CheckCircle2, Gift, QrCode, Search, ScanLine, Wallet, XCircle } from "lucide-react";
import { formatDateTime } from "@/lib/format";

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
  deskNumber: string | null;
  externalParticipantNumber: string | null;
  values: Array<{ key: string; label: string; value: string; hasFile: boolean }>;
  updatedAt: number;
};

export function OperatorScanner({ formId }: { formId: Id<"forms"> }) {
  const t = useTranslations("Operator");
  const adminT = useTranslations("Admin");
  const locale = useLocale();
  const staff = useQuery(api.operator.operator.myStaff, { formId });
  const broadcasts = useQuery(
    api.operator.operator.listBroadcasts,
    staff ? { formId } : "skip",
  );
  const [dismissedBroadcasts, setDismissedBroadcasts] = useState<string[]>([]);
  const locations = useQuery(
    api.operator.operator.listLocations,
    staff ? { formId } : "skip",
  );

  const [stationId, setStationId] = useState("");
  const [stationLoadedFor, setStationLoadedFor] = useState<string | null>(null);
  // Load the remembered station once the signed-in operator is known
  // (render-phase adjustment, the pattern used across this codebase).
  if (staff?.userId && stationLoadedFor !== staff.userId) {
    setStationLoadedFor(staff.userId);
    try {
      setStationId(
        localStorage.getItem(`osis:station:${staff.userId}:${formId}`) ??
          localStorage.getItem(`osis:station:${formId}`) ??
          "",
      );
    } catch {
      setStationId("");
    }
  }
  const [codeInput, setCodeInput] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [participantOverride, setParticipantOverride] = useState<Participant | null>(null);
  const [codeSearched, setCodeSearched] = useState(false);
  const [searchSearched, setSearchSearched] = useState(false);
  const recentKey = staff?.userId
    ? `osis:recent-scans:${staff.userId}:${formId}`
    : `osis:recent-scans:${formId}`;
  type RecentScan = { code: string; name: string; action: string; at: number };
  const [recentScans, setRecentScans] = useState<RecentScan[]>(() => {
    try {
      const raw = localStorage.getItem(recentKey);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? (parsed as RecentScan[]) : [];
    } catch {
      return [];
    }
  });
  const [note, setNote] = useState("");
  const [scanning, setScanning] = useState(false);
  const [ocrBusy, setOcrBusy] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const ocrInputRef = useRef<HTMLInputElement>(null);
  const readerRef = useRef<{ stop: () => void } | null>(null);
  const scanSessionRef = useRef(0);

  // Normal operators only see their allowed stations when restricted.
  const visibleLocations = (locations ?? []).filter(
    (l) =>
      staff?.isLead ||
      !staff ||
      staff.allowedLocationIds.length === 0 ||
      staff.allowedLocationIds.includes(l._id),
  );
  const visibleIdsKey = visibleLocations.map((l) => l._id).join(",");
  const [stationValidatedFor, setStationValidatedFor] = useState("");
  if (
    locations !== undefined &&
    stationId &&
    stationValidatedFor !== `${stationId}|${visibleIdsKey}`
  ) {
    setStationValidatedFor(`${stationId}|${visibleIdsKey}`);
    if (!visibleLocations.some((l) => l._id === stationId)) {
      setStationId("");
      try {
        if (staff?.userId) {
          localStorage.removeItem(`osis:station:${staff.userId}:${formId}`);
        }
      } catch {
        // storage unavailable
      }
    }
  }

  const station = stationId ? (stationId as Id<"formLocations">) : undefined;
  const canAct = staff !== null && staff !== undefined;

  const lookupQuery = useQuery(
    api.operator.operator.lookup,
    formId && codeInput.trim().length >= 4 && codeSearched
      ? { formId, code: codeInput.trim() }
      : "skip",
  );
  const searchQuery = useQuery(
    api.operator.operator.searchParticipants,
    formId && searchInput.trim().length >= 2 && searchSearched
      ? { formId, query: searchInput.trim() }
      : "skip",
  );

  const participant: Participant | null =
    participantOverride ?? lookupQuery ?? null;

  const autoOpenedFor = useRef<string | null>(null);
  if (
    !participantOverride &&
    !lookupQuery &&
    searchSearched &&
    searchQuery &&
    searchQuery.length === 1 &&
    autoOpenedFor.current !== searchQuery[0]?.id
  ) {
    autoOpenedFor.current = searchQuery[0]?.id ?? null;
    setParticipantOverride(searchQuery[0] ?? null);
  }
  const results: Participant[] =
    participantOverride === null && lookupQuery ? [] : (searchQuery ?? []);


  const selectedId = participant?.id;
  const participantInfo = useQuery(
    api.operator.operator.getParticipantInfo,
    selectedId && staff ? { formId, registrationId: selectedId } : "skip",
  );
  // Another operator's change must surface: drop the override once a
  // reactive source (code lookup or the timeline query, which also
  // reflects search-selected participants) is newer than the override.
  if (
    participantOverride &&
    ((lookupQuery && lookupQuery.updatedAt > participantOverride.updatedAt) ||
      (participantInfo?.participant &&
        participantInfo.participant.id === participantOverride.id &&
        participantInfo.participant.updatedAt > participantOverride.updatedAt))
  ) {
    setParticipantOverride(null);
  }


  const [prevSelectedId, setPrevSelectedId] = useState(selectedId);
  if (selectedId !== prevSelectedId) {
    setPrevSelectedId(selectedId);
    setNote("");
  }

  const checkIn = useMutation(api.operator.operator.checkIn);
  const giveMerch = useMutation(api.operator.operator.giveMerch);
  const setLocation = useMutation(api.operator.operator.setLocation);
  const verifyPayment = useMutation(api.operator.operator.verifyPaymentManually);
  const denyPayment = useMutation(api.operator.operator.denyPayment);
  const generateOcrUrl = useMutation(api.operator.operator.generateOcrUploadUrl);
  const registerOcrIntent = useMutation(api.operator.operator.registerOcrIntent);
  const extractIdText = useAction(api.operator.ocr.extractIdText);

  async function startScan() {
    try {
      const { BrowserMultiFormatReader } = await import("@zxing/browser");
      const reader = new BrowserMultiFormatReader();
      const session = ++scanSessionRef.current;
      setScanning(true);
      // Let React mount the <video> element before ZXing reads the ref;
      // passing undefined would decode invisibly with no preview.
      await new Promise((resolve) => setTimeout(resolve, 80));
      const onResult = (result: { getText: () => string } | null) => {
        if (result) {
          try {
            navigator.vibrate?.(150);
          } catch {
            // vibration unsupported
          }
          try {
            const AudioCtx =
              window.AudioContext ??
              (window as unknown as { webkitAudioContext?: typeof AudioContext })
                .webkitAudioContext;
            if (AudioCtx) {
              const audio = new AudioCtx();
              const osc = audio.createOscillator();
              osc.frequency.value = 1000;
              osc.connect(audio.destination);
              osc.start();
              osc.stop(audio.currentTime + 0.1);
            }
          } catch {
            // audio feedback unsupported
          }
          const text = result.getText();
          const match = text.match(/REG-[A-Z0-9]+/i);
          setParticipantOverride(null);
          setCodeInput((match?.[0] ?? text).trim());
          setSearchSearched(false);
          setCodeSearched(true);
          stopScan();
        }
      };
      const constraintsReader = reader as unknown as {
        decodeFromConstraints?: (
          constraints: MediaStreamConstraints,
          video: HTMLVideoElement | undefined,
          cb: typeof onResult,
        ) => Promise<{ stop: () => void }>;
        decodeFromVideoDevice: (
          deviceId: string | undefined,
          video: HTMLVideoElement | undefined,
          cb: typeof onResult,
        ) => Promise<{ stop: () => void }>;
      };
      // The decode methods return the scanner controls that own stop();
      // the reader instance itself has no stop method.
      const controls = constraintsReader.decodeFromConstraints
        ? await constraintsReader.decodeFromConstraints(
            { video: { facingMode: { ideal: "environment" } } },
            videoRef.current ?? undefined,
            onResult,
          )
        : await constraintsReader.decodeFromVideoDevice(
            (
              await BrowserMultiFormatReader.listVideoInputDevices()
            ).at(-1)?.deviceId,
            videoRef.current ?? undefined,
            onResult,
          );
      if (scanSessionRef.current !== session) {
        // Stopped or unmounted while the camera was starting: release
        // the stream immediately instead of leaking it.
        controls.stop();
        return;
      }
      readerRef.current = controls;
    } catch {
      toast.error(t("cameraError"));
      setScanning(false);
    }
  }

  function stopScan() {
    scanSessionRef.current += 1;
    try {
      readerRef.current?.stop();
    } catch {
      // already stopped
    }
    readerRef.current = null;
    setScanning(false);
  }

  useEffect(() => () => stopScan(), []);

  async function onPhotoQr(file: File | undefined) {
    if (!file) return;
    try {
      const decoded = await decodePhotoQr(file);
      if (decoded) {
        setParticipantOverride(null);
        setSearchSearched(false);
        setCodeInput(decoded);
        setCodeSearched(true);
        return;
      }
      // No QR in the image: fall back to AI OCR on the same photo.
      await onOcrPhoto(file);
    } catch {
      await onOcrPhoto(file).catch(() => toast.error(t("cameraError")));
    }
  }

  async function decodePhotoQr(file: File): Promise<string | null> {
    try {
      const { BrowserMultiFormatReader } = await import("@zxing/browser");
      const reader = new BrowserMultiFormatReader();
      const url = URL.createObjectURL(file);
      const result = await reader.decodeFromImageUrl(url);
      URL.revokeObjectURL(url);
      const text = result.getText();
      const match = text.match(/REG-[A-Z0-9]+/i);
      return (match?.[0] ?? text).trim() || null;
    } catch {
      return null;
    }
  }

  async function onOcrPhoto(file: File | undefined) {
    if (!file) return;
    setOcrBusy(true);
    try {
      const url = await generateOcrUrl({ formId });
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": file.type || "image/jpeg" },
        body: file,
      });
      if (!res.ok) throw new Error(`Upload failed (${res.status})`);
      const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
      await registerOcrIntent({ formId, storageId });
      const out = await extractIdText({ formId, storageId });
      setParticipantOverride(null);
      if (out.code) {
        setCodeInput(out.code);
        setSearchSearched(false);
        setCodeSearched(true);
      } else if (out.studentNumber) {
        setSearchInput(out.studentNumber);
        setCodeSearched(false);
        setSearchSearched(true);
      } else {
        toast.error(t("ocrFailed"));
      }
    } catch {
      toast.error(t("ocrFailed"));
    } finally {
      setOcrBusy(false);
    }
  }

  function chooseStation(v: string) {
    setStationId(v);
    try {
      const uid = staff?.userId;
      if (!uid) return;
      if (v) localStorage.setItem(`osis:station:${uid}:${formId}`, v);
      else localStorage.removeItem(`osis:station:${uid}:${formId}`);
    } catch {
      // storage unavailable; selection still applies for this session
    }
  }

  async function act(
    action: "checkIn" | "merch" | "verifyPayment" | "denyPayment",
  ): Promise<boolean> {
    if (!participant) return false;
    if (!station && visibleLocations.length > 0) {
      toast.error(t("chooseStation"));
      return false;
    }
    try {
      let updated: Participant;
      if (action === "checkIn") {
        updated = await checkIn({ registrationId: participant.id, stationId: station });
      } else if (action === "merch") {
        updated = await giveMerch({ registrationId: participant.id, stationId: station });
      } else if (action === "verifyPayment") {
        updated = await verifyPayment({ registrationId: participant.id, stationId: station });
      } else {
        updated = await denyPayment({
          registrationId: participant.id,
          note: note || undefined,
          stationId: station,
        });
      }
      setParticipantOverride(updated);
      if (action === "denyPayment") setNote("");
      setRecentScans((prev) => {
        const next = [
          {
            code: participant.code,
            name: participant.name,
            action:
              action === "checkIn"
                ? t("checkIn")
                : action === "merch"
                  ? t("merch")
                  : action === "verifyPayment"
                    ? t("verifyPayment")
                    : t("denyPayment"),
            at: Date.now(),
          },
          ...prev.filter((r) => r.code !== participant.code),
        ].slice(0, 20);
        try {
          localStorage.setItem(recentKey, JSON.stringify(next));
        } catch {
          // storage unavailable; list still works in-memory
        }
        return next;
      });
      toast.success(adminT("saved"));
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
      return false;
    }
  }

  async function actBoth() {
    if (!participant) return;
    // Merch only follows a successful check-in; a failed check-in must
    // never silently still hand out merchandise.
    if (await act("checkIn")) {
      await act("merch");
    }
  }

  if (staff === undefined) {
    return <p className="p-6 text-sm text-muted-foreground">{adminT("loading")}</p>;
  }
  if (staff === null) {
    return (
      <main className="mx-auto max-w-lg px-4 py-16 text-center">
        <p className="text-muted-foreground">{t("noAccess")}</p>
      </main>
    );
  }

  const allowed = staff.allowedActions;
  const can = (action: string) => staff.isLead || allowed.includes(action as never);

  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{t("scanPage")}</h1>
        <Button type="button" size="sm" variant="outline" asChild>
          <Link href={{ pathname: "/dashboard/forms/[formId]/operator", params: { formId } }}>
            {t("console")}
          </Link>
        </Button>
      </div>

      {broadcasts && broadcasts.length > 0 ? (
        <div className="space-y-2">
          {broadcasts
            .filter((b) => !dismissedBroadcasts.includes(b._id))
            .map((b) => (
              <div
                key={b._id}
                className="flex items-center justify-between gap-2 rounded-lg bg-red-100 px-3 py-2 text-sm text-red-900 dark:bg-red-950 dark:text-red-200"
                role="alert"
              >
                <span>{b.message}</span>
                <button
                  type="button"
                  className="shrink-0 underline"
                  onClick={() =>
                    setDismissedBroadcasts((prev) => [...prev, b._id])
                  }
                >
                  {t("dismiss")}
                </button>
              </div>
            ))}
        </div>
      ) : null}

      {visibleLocations.length > 0 ? (
        <div className="space-y-2">
          <Label htmlFor="op-station">{t("station")}</Label>
          <Select value={stationId} onValueChange={chooseStation}>
            <SelectTrigger id="op-station">
              <SelectValue placeholder={t("chooseStation")} />
            </SelectTrigger>
            <SelectContent>
              {visibleLocations.map((l) => (
                <SelectItem key={l._id} value={l._id}>
                  {l.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : locations !== undefined && visibleLocations.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {t("noStationsHint")}{" "}
          {staff.isLead ? (
            <Link
              href={{ pathname: "/dashboard/forms/[formId]/operator/accounts", params: { formId } }}
              className="underline"
            >
              {t("teamPage")}
            </Link>
          ) : null}
        </p>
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
              <Button type="button" variant="outline" onClick={() => void startScan()}>
                <QrCode className="mr-2 size-4" /> {t("startScan")}
              </Button>
              <Button
                type="button" variant="outline"
                onClick={() => photoInputRef.current?.click()}
              >
                {t("scan")}
              </Button>
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                aria-label={t("scan")}
                onChange={(e) => {
                  void onPhotoQr(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <Button
                type="button" variant="outline"
                disabled={ocrBusy}
                onClick={() => ocrInputRef.current?.click()}
              >
                <ScanLine className="mr-2 size-4" /> {ocrBusy ? "…" : t("ocrPhoto")}
              </Button>
              <input
                ref={ocrInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                aria-label={t("ocrPhoto")}
                disabled={ocrBusy}
                onChange={(e) => {
                  void onOcrPhoto(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </div>
          )}
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setParticipantOverride(null);
              setSearchSearched(false);
              setCodeSearched(true);
            }}
          >
            <div className="flex-1 space-y-2">
              <Label htmlFor="op-code">{t("codeLabel")}</Label>
              <Input
                id="op-code"
                value={codeInput}
                onChange={(e) => {
                  setCodeInput(e.target.value);
                  setParticipantOverride(null);
                }}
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
              setCodeSearched(false);
              setSearchSearched(true);
            }}
          >
            <div className="flex-1 space-y-2">
              <Label htmlFor="op-search">{t("manual")}</Label>
              <Input
                id="op-search"
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  setParticipantOverride(null);
                }}
                placeholder={t("searchPlaceholder")}
              />
            </div>
            <Button type="submit" variant="secondary" className="self-end"><Search className="mr-1 size-4" /> {t("lookup")}</Button>
          </form>
        </CardContent>
      </Card>

      {(codeSearched || searchSearched) && !participant && results.length === 0 ? (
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
              {participant.phone ? <p>{t("whatsappLabel")}: {participant.phone}</p> : null}
              {participant.studentNumber ? (
                <p>{t("studentNumberLabel")}: {participant.studentNumber}</p>
              ) : null}
              {participant.assignedClass ? (
                <p>{t("classLabel")}: {participant.assignedClass}</p>
              ) : null}
              {participant.assignedGate ? (
                <p>{t("gateLabel")}: {participant.assignedGate}</p>
              ) : null}
              {participant.deskNumber ? <p>{t("deskNumber")}: {participant.deskNumber}</p> : null}
              {participant.externalParticipantNumber ? (
                <p>{t("externalParticipantNumber")}: {participant.externalParticipantNumber}</p>
              ) : null}
              <p>{t("currentLocation")}: {participant.currentLocationName ?? t("noLocation")}</p>
              {participant.checkedInAt ? (
                <p>{t("checkedIn")}: {formatDateTime(participant.checkedInAt, locale)}</p>
              ) : null}
              {participant.merchGivenAt ? (
                <p>{t("merchGiven")}: {formatDateTime(participant.merchGivenAt, locale)}</p>
              ) : null}
            </div>

            {participant.values && participant.values.length > 0 ? (
              <div className="space-y-1">
                <p className="text-sm font-medium">{t("participantData")}</p>
                <dl className="grid gap-1 text-sm text-muted-foreground sm:grid-cols-2">
                  {participant.values.map((v) => (
                    <div key={v.key} className="flex gap-2">
                      <dt className="shrink-0 font-medium text-foreground">{v.label}:</dt>
                      <dd>{v.hasFile ? t("fileUploaded") : v.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ) : null}

            {participantInfo && participantInfo.operatorEvents.length > 0 ? (
              <div className="space-y-1">
                <p className="text-sm font-medium">{t("timeline")}</p>
                <ul className="space-y-1 text-sm text-muted-foreground">
                  {participantInfo.operatorEvents.map((ev, i) => (
                    <li key={i}>
                      {formatDateTime(ev.createdAt, locale)} · {ev.type}
                      {ev.locationName ? ` · ${ev.locationName}` : ""}
                      {ev.operatorName ? ` · ${ev.operatorName}` : ""}
                      {ev.note ? ` · ${ev.note}` : ""}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                onClick={() => void act("checkIn")}
                disabled={!canAct || !can("check_in") || Boolean(participant.checkedInAt)}
              >
                <CheckCircle2 className="mr-1 size-4" /> {t("checkIn")}
              </Button>
              {staff.merchEnabled !== false ? (
                <Button
                  type="button" variant="secondary"
                  onClick={() => void act("merch")}
                  disabled={!canAct || !can("merch") || Boolean(participant.merchGivenAt)}
                >
                  <Gift className="mr-1 size-4" /> {t("merch")}
                </Button>
              ) : (
                <p className="self-center text-sm text-muted-foreground">{t("merchDisabled")}</p>
              )}
            </div>
            {staff.merchEnabled !== false &&
            can("check_in") &&
            can("merch") &&
            !participant.checkedInAt &&
            !participant.merchGivenAt ? (
              <Button
                type="button" variant="outline"
                onClick={() => void actBoth()}
                disabled={!canAct}
              >
                <CheckCircle2 className="mr-1 size-4" /> {t("checkInAndMerch")}
              </Button>
            ) : null}

            <div className="space-y-2">
              <Label>{t("setLocation")}</Label>
              <div className="flex gap-2">
                <Select
                  value={participant.currentLocationId ?? ""}
                  onValueChange={async (v) => {
                    try {
                      setParticipantOverride(
                        await setLocation({
                          registrationId: participant.id,
                          locationId: v ? (v as Id<"formLocations">) : null,
                        }),
                      );
                    } catch (e) {
                      toast.error(e instanceof Error ? e.message : "Failed");
                    }
                  }}
                >
                  <SelectTrigger disabled={!can("location")} className="flex-1" aria-label={t("setLocation")}>
                    <SelectValue placeholder={t("noLocation")} />
                  </SelectTrigger>
                  <SelectContent>
                    {visibleLocations.map((l) => (
                      <SelectItem key={l._id} value={l._id}>{l.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  type="button" variant="outline" size="sm"
                  disabled={!can("location")}
                  onClick={async () => {
                    try {
                      setParticipantOverride(
                        await setLocation({ registrationId: participant.id, locationId: null }),
                      );
                    } catch (e) {
                      toast.error(e instanceof Error ? e.message : "Failed");
                    }
                  }}
                >
                  {t("clearLocation")}
                </Button>
              </div>
            </div>

            {participant.status === "awaiting_payment_online" ||
            participant.status === "awaiting_payment_offline" ? (
              <div className="space-y-2">
                {participant.paymentProofUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={participant.paymentProofUrl} alt={t("paymentProofAlt")} className="max-h-56 rounded-lg object-contain" />
                ) : participant.hasPaymentProof ? (
                  <p className="text-sm text-muted-foreground">{t("verifyPayment")}</p>
                ) : null}
                <Input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={t("paymentNote")}
                  aria-label={t("paymentNote")}
                />
                <div className="flex gap-2">
                  <Button
                    type="button"
                    disabled={!canAct || !can("payment")}
                    onClick={() => void act("verifyPayment")}
                  >
                    <Wallet className="mr-1 size-4" /> {t("verifyPayment")}
                  </Button>
                  <Button
                    type="button" variant="destructive"
                    disabled={!canAct || !can("payment")}
                    onClick={async () => {
                      if (!window.confirm(t("denyConfirm"))) return;
                      await act("denyPayment");
                    }}
                  >
                    <XCircle className="mr-1 size-4" /> {t("denyPayment")}
                  </Button>
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {recentScans.length > 0 ? (
        <div className="space-y-2">
          <p className="text-sm font-medium">{t("recentScans")}</p>
          <ul className="space-y-1 text-sm text-muted-foreground">
            {recentScans.map((r, i) => (
              <li key={`${r.code}-${r.at}-${i}`}>
                <button
                  type="button"
                  className="underline-offset-2 hover:underline"
                  onClick={() => {
                    setParticipantOverride(null);
                    setSearchSearched(false);
                    setCodeInput(r.code);
                    setCodeSearched(true);
                  }}
                >
                  {formatDateTime(r.at, locale)} · {r.action} · {r.name} ({r.code})
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </main>
  );
}
