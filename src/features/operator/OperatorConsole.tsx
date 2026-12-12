"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useConvex, useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ClipboardList,
  MapPin,
  Megaphone,
  QrCode,
  Users,
} from "lucide-react";
import { formatDateTime } from "@/lib/format";
import { downloadCsv } from "@/lib/csv";
import { ConfirmDeleteButton } from "@/features/dashboard/fields";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLocale } from "next-intl";

const EVENT_TYPES = [
  "check_in",
  "payment_verified",
  "payment_denied",
  "merch_given",
  "location_enter",
  "location_exit",
] as const;
type EventType = (typeof EVENT_TYPES)[number];

/** Full CSV parser: handles quoted cells, doubled quotes, embedded commas/newlines. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] as string;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      row.push(cur.trim());
      cur = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i += 1;
      row.push(cur.trim());
      cur = "";
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
    } else {
      cur += ch;
    }
  }
  if (cur !== "" || row.length > 0) {
    row.push(cur.trim());
    if (row.some((c) => c !== "")) rows.push(row);
  }
  return rows;
}

export function OperatorConsole({ formId }: { formId: Id<"forms"> }) {
  const t = useTranslations("Operator");
  const adminT = useTranslations("Admin");
  const locale = useLocale();
  const staff = useQuery(api.operator.operator.myStaff, { formId });
  const isLead = staff?.isLead ?? false;

  const [broadcastText, setBroadcastText] = useState("");
  const [feedType, setFeedType] = useState<EventType | "all">("all");
  const [feedOperator, setFeedOperator] = useState("");
  const [rosterLoc, setRosterLoc] = useState<{ id: string; name: string } | null>(null);
  const [participantSearch, setParticipantSearch] = useState("");
  const participantHits = useQuery(
    api.operator.operator.searchParticipants,
    staff && participantSearch.trim().length >= 2
      ? { formId, query: participantSearch.trim() }
      : "skip",
  );
  const [infoRegistrationId, setInfoRegistrationId] = useState<string | null>(null);
  const participantInfo = useQuery(
    api.operator.operator.getParticipantInfo,
    staff && infoRegistrationId
      ? { formId, registrationId: infoRegistrationId as Id<"registrations"> }
      : "skip",
  );
  const occupants = useQuery(
    api.operator.operator.listOccupants,
    rosterLoc ? { formId, locationId: rosterLoc.id as Id<"formLocations"> } : "skip",
  );
  const [feedLocationId, setFeedLocationId] = useState<string | null>(null);
  const convex = useConvex();
  const deskInputRef = useRef<HTMLInputElement>(null);

  const stats = useQuery(
    api.operator.operator.getStats,
    staff ? { formId, recentType: feedType === "all" ? undefined : feedType } : "skip",
  );
  const broadcasts = useQuery(
    api.operator.operator.listBroadcasts,
    staff ? { formId } : "skip",
  );
  const deskCount = useQuery(
    api.operator.operator.deskNumberCount,
    staff ? { formId } : "skip",
  );
  const deleteBroadcast = useMutation(api.operator.operator.deleteBroadcast);
  const postBroadcast = useMutation(api.operator.operator.postBroadcast);
  const importDesk = useMutation(api.operator.operator.importDeskNumbers);
  const [exportBusy, setExportBusy] = useState(false);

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

  const typeLabel = (type: string) =>
    type === "check_in"
      ? t("checkIn")
      : type === "merch_given"
        ? t("merch")
        : type === "payment_verified"
          ? t("verifyPayment")
          : type === "payment_denied"
            ? t("denyPayment")
            : type === "location_enter"
              ? t("setLocation")
              : t("clearLocation");

  async function onDeskFile(file: File | undefined) {
    if (!file) return;
    try {
      const text = await file.text();
      const isHeader = (cells: string[]) =>
        /(nama|name)/i.test(cells[1] ?? "") ||
        /(nomor|number|participant)/i.test(cells[0] ?? "");
      const rows = parseCsv(text)
        .filter((cells) => cells.length >= 2)
        .filter((cells, idx) => idx > 0 || !isHeader(cells))
        .filter((cells) => !/^(nama|name)$/i.test(cells[1] ?? ""))
        .map((cells) => ({
          participantNumber: cells[0] ?? "",
          name: cells[1] ?? "",
          // Blank column 5 falls back to column 3 (not nullish-only).
          deskNumber: cells[4]?.trim() || cells[2]?.trim() || "",
        }))
        .filter((r) => r.name.trim() !== "");
      if (rows.length === 0) {
        toast.error(t("notFound"));
        return;
      }
      const res = await importDesk({ formId, rows });
      toast.success(`${t("deskImported")} (${res.imported})`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  }

  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{t("console")}</h1>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" asChild>
            <Link href={{ pathname: "/dashboard/forms/[formId]/operator/scan", params: { formId } }}>
              <QrCode className="mr-1 size-4" /> {t("openScanner")}
            </Link>
          </Button>
          {staff.isLead ? (
            <Button type="button" size="sm" variant="outline" asChild>
              <Link href={{ pathname: "/dashboard/forms/[formId]/operator/accounts", params: { formId } }}>
                <Users className="mr-1 size-4" /> {t("teamPage")}
              </Link>
            </Button>
          ) : null}
          {staff.isAdminScope ? (
            <Button type="button" size="sm" variant="outline" asChild>
              <Link href={{ pathname: "/dashboard/forms/[formId]/registrations", params: { formId } }}>
                <ClipboardList className="mr-1 size-4" /> {adminT("registrationsTitle")}
              </Link>
            </Button>
          ) : null}
        </div>
      </div>

      {broadcasts && broadcasts.length > 0 ? (
        <div className="space-y-2">
          {broadcasts.map((b) => (
            <div
              key={b._id}
              className="flex items-center justify-between rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200"
            >
              <span>{b.message}</span>
              {isLead ? (
                <ConfirmDeleteButton
                  label={t("deleteBroadcast")}
                  confirmLabel={adminT("confirmDelete")}
                  onConfirm={async () => {
                    try {
                      await deleteBroadcast({ id: b._id });
                    } catch (e) {
                      toast.error(e instanceof Error ? e.message : "Failed");
                    }
                  }}
                />
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      {staff ? (
        <form
          className="flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!broadcastText.trim()) return;
            try {
              await postBroadcast({ formId, message: broadcastText });
              setBroadcastText("");
            } catch (err) {
              toast.error(err instanceof Error ? err.message : "Failed");
            }
          }}
        >
          <Input
            value={broadcastText}
            onChange={(e) => setBroadcastText(e.target.value)}
            placeholder={t("broadcastPlaceholder")}
            aria-label={t("broadcasts")}
            maxLength={500}
          />
          <span className="self-center text-xs text-muted-foreground">
            {broadcastText.length}/500
          </span>
          <Button type="submit" size="sm">
            <Megaphone className="mr-1 size-4" /> {t("postBroadcast")}
          </Button>
        </form>
      ) : null}

      <div className="space-y-2">
        <Input
          value={participantSearch}
          onChange={(e) => setParticipantSearch(e.target.value)}
          placeholder={t("searchPlaceholder")}
          aria-label={t("manual")}
          className="max-w-sm"
        />
        {participantHits && participantHits.length > 0 ? (
          <ul className="space-y-1 text-sm">
            {participantHits.map((hit) => (
              <li key={hit.id}>
                <button
                  type="button"
                  className="flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left hover:bg-muted"
                  onClick={() => setInfoRegistrationId(hit.id)}
                >
                  <span>
                    {hit.name}{" "}
                    <span className="font-mono text-xs text-muted-foreground">{hit.code}</span>
                  </span>
                  <Badge variant="secondary">{hit.status}</Badge>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <Dialog
        open={infoRegistrationId !== null}
        onOpenChange={(o) => !o && setInfoRegistrationId(null)}
      >
        <DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {participantInfo?.participant.name ?? "…"}
            </DialogTitle>
          </DialogHeader>
          {participantInfo ? (
            <div className="space-y-3 text-sm">
              <p className="text-muted-foreground">
                {participantInfo.participant.code} · {participantInfo.participant.status}
              </p>
              <dl className="grid gap-1 sm:grid-cols-2">
                {participantInfo.participant.values.map((v) => (
                  <div key={v.key} className="flex gap-2">
                    <dt className="shrink-0 font-medium">{v.label}:</dt>
                    <dd className="text-muted-foreground">
                      {v.hasFile ? t("fileUploaded") : v.value}
                    </dd>
                  </div>
                ))}
              </dl>
              {participantInfo.operatorEvents.length > 0 ? (
                <div className="space-y-1">
                  <p className="font-medium">{t("timeline")}</p>
                  <ul className="space-y-1 text-muted-foreground">
                    {participantInfo.operatorEvents.map((ev, i) => (
                      <li key={i}>
                        {formatDateTime(ev.createdAt, locale)} · {ev.type}
                        {ev.locationName ? ` · ${ev.locationName}` : ""}
                        {ev.operatorName ? ` · ${ev.operatorName}` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{adminT("loading")}</p>
          )}
        </DialogContent>
      </Dialog>

      {stats ? (
        <Card>
          <CardHeader><CardTitle>{t("stats")}</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-center sm:grid-cols-4">
              <Stat label={t("total")} value={stats.total} />
              <Stat label={t("verifiedCount")} value={stats.byStatus["verified"] ?? 0} />
              <Stat label={t("checkedIn")} value={stats.checkedIn} />
              <Stat label={t("merchGiven")} value={stats.merchGiven} />
            </div>
            {stats.locations.length > 0 ? (
              <div className="space-y-2">
                <p className="text-sm font-medium">{t("occupancy")}</p>
                <ul className="space-y-1 text-sm">
                  {stats.locations.map((l) => (
                    <li key={l.locationId} className="flex items-center gap-2">
                      <button
                        type="button"
                        className="flex flex-1 items-center gap-1 rounded px-1 py-0.5 text-left hover:bg-muted"
                        onClick={() => setRosterLoc({ id: l.locationId, name: l.name })}
                      >
                        <MapPin className="size-3.5" /> {l.name}
                      </button>
                      <button
                        type="button"
                        className="rounded px-1 py-0.5 font-medium hover:bg-muted"
                        aria-pressed={feedLocationId === l.locationId}
                        aria-label={`${t("occupancy")}: ${l.name}`}
                        onClick={() =>
                          setFeedLocationId(
                            feedLocationId === l.locationId ? null : l.locationId,
                          )
                        }
                      >
                        {l.count}
                      </button>
                    </li>
                  ))}
                </ul>
                {feedLocationId ? (
                  <button
                    type="button"
                    className="text-xs underline"
                    onClick={() => setFeedLocationId(null)}
                  >
                    {t("clearFilter")}
                  </button>
                ) : null}
              </div>
            ) : null}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium">{t("feed")}</p>
                <Select
                  value={feedType}
                  onValueChange={(v) => setFeedType(v as EventType | "all")}
                >
                  <SelectTrigger aria-label={t("feed")} className="w-44">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("allTypes")}</SelectItem>
                    {EVENT_TYPES.map((type) => (
                      <SelectItem key={type} value={type}>
                        {typeLabel(type)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Input
                value={feedOperator}
                onChange={(e) => setFeedOperator(e.target.value)}
                placeholder={t("feedOperatorPlaceholder")}
                aria-label={t("feedOperatorPlaceholder")}
                className="max-w-xs"
              />
              <ul className="space-y-1 text-sm">
                {stats.recentEvents
                  .filter(
                    (e) =>
                      (!feedLocationId || e.locationId === feedLocationId) &&
                      (!feedOperator.trim() ||
                        (e.operatorName ?? "")
                          .toLowerCase()
                          .includes(feedOperator.trim().toLowerCase())),
                  )
                  .map((e) => (
                  <li key={e._id} className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2">
                    <Badge variant="secondary">{typeLabel(e.type)}</Badge>
                    <span className="font-medium">{e.name}</span>
                    <span className="font-mono text-xs text-muted-foreground">{e.code}</span>
                    {e.locationName ? <span className="text-xs text-muted-foreground">{e.locationName}</span> : null}
                    <span className="ml-auto text-xs text-muted-foreground">
                      {formatDateTime(e.createdAt, locale)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            {isLead ? (
              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  type="button" variant="outline" size="sm"
                  disabled={exportBusy}
                  onClick={async () => {
                    setExportBusy(true);
                    try {
                      const attendees = await convex.query(
                        api.operator.operator.exportAttendees,
                        { formId },
                      );
                      if (attendees.length >= 5000) toast.warning(t("exportTruncated"));
                      downloadCsv("attendees.csv", [
                        ["code", "name", "studentNumber", "phone", "status", "assignedClass", "assignedGate", "paymentMethod", "checkedInAt", "merchGivenAt", "deskNumber", "externalParticipantNumber"],
                        ...attendees.map((a) => [
                          a.code, a.name, a.studentNumber ?? "", a.phone ?? "", a.status,
                          a.assignedClass ?? "", a.assignedGate ?? "", a.paymentMethod ?? "",
                          a.checkedInAt ? new Date(a.checkedInAt).toISOString() : "",
                          a.merchGivenAt ? new Date(a.merchGivenAt).toISOString() : "",
                          a.deskNumber ?? "", a.externalParticipantNumber ?? "",
                        ]),
                      ]);
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : "Failed");
                    } finally {
                      setExportBusy(false);
                    }
                  }}
                >
                  {t("exportAttendees")}
                </Button>
                <Button
                  type="button" variant="outline" size="sm"
                  disabled={exportBusy}
                  onClick={async () => {
                    setExportBusy(true);
                    try {
                      const opEvents = await convex.query(
                        api.operator.operator.exportOperatorEvents,
                        { formId },
                      );
                      if (opEvents.length >= 5000) toast.warning(t("exportTruncated"));
                      downloadCsv("operator-events.csv", [
                        ["timestamp", "type", "code", "name", "operator", "location", "note"],
                        ...opEvents.map((e) => [
                          new Date(e.timestamp).toISOString(), e.type, e.code, e.name, e.operator, e.location, e.note,
                        ]),
                      ]);
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : "Failed");
                    } finally {
                      setExportBusy(false);
                    }
                  }}
                >
                  {t("exportEvents")}
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Dialog open={rosterLoc !== null} onOpenChange={(o) => !o && setRosterLoc(null)}>
        <DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {t("occupants")}
              {rosterLoc ? ` · ${rosterLoc.name}` : ""}
            </DialogTitle>
          </DialogHeader>
          {occupants === undefined ? (
            <p className="text-sm text-muted-foreground">{adminT("loading")}</p>
          ) : occupants.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("notFound")}</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {occupants.map((o) => (
                <li
                  key={o.id}
                  className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2"
                >
                  <span className="font-medium">{o.name}</span>
                  <span className="font-mono text-xs text-muted-foreground">{o.code}</span>
                  <Badge variant="secondary">{o.status}</Badge>
                  {o.checkedInAt ? <Badge variant="outline">{t("checkedIn")}</Badge> : null}
                  {o.merchGivenAt ? <Badge variant="outline">{t("merchGiven")}</Badge> : null}
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>

      {isLead ? (
        <Card>
          <CardHeader><CardTitle className="text-base">{t("deskTitle")}</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            <p className="text-sm text-muted-foreground">{t("deskHelp")}</p>
            <p className="text-sm text-muted-foreground">
              {t("deskCount", { count: deskCount ?? 0 })}
            </p>
            <input
              ref={deskInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              aria-label={t("deskTitle")}
              onChange={(e) => {
                void onDeskFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <Button
              type="button" variant="outline" size="sm"
              onClick={() => deskInputRef.current?.click()}
            >
              {t("deskTitle")}
            </Button>
          </CardContent>
        </Card>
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
