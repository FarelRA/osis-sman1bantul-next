"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useConvex, useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import type { FunctionReturnType } from "convex/server";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { pickLocalized } from "@/convex/lib/validators";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDeleteButton, SwitchField } from "@/features/dashboard/fields";
import { Checkbox } from "@/components/ui/checkbox";
import { downloadCsv } from "@/lib/csv";
import { formatDateTime } from "@/lib/format";
import { Download, Eye, Link2, Plus, QrCode } from "lucide-react";
import { Link } from "@/i18n/navigation";

const STATUSES = [
  "all",
  "in_progress",
  "awaiting_document",
  "awaiting_payment_online",
  "awaiting_payment_offline",
  "verified",
  "pending_review",
  "rejected",
  "expired",
  "failed",
] as const;

const SORTS = ["newest", "oldest", "name", "name_desc", "status", "class"] as const;
type SortMode = (typeof SORTS)[number];

function useStatusLabel() {
  const t = useTranslations("Register");
  return (status: string) => {
    switch (status) {
      case "in_progress":
        return t("inProgress");
      case "awaiting_document":
        return t("awaitingDocument");
      case "awaiting_payment_online":
        return t("awaitingOnline");
      case "awaiting_payment_offline":
        return t("awaitingOffline");
      case "verified":
        return t("verified");
      case "pending_review":
        return t("awaitingReview");
      case "rejected":
        return t("rejected");
      case "expired":
        return t("expired");
      case "failed":
        return t("failed");
      default:
        return status;
    }
  };
}

type EditableValue = string | number | boolean | string[];

function toEditableValue(type: string, raw: string): EditableValue {
  if (type === "number") {
    // Clearing a number sends "" (delete), not 0.
    if (raw.trim() === "") return "";
    const n = Number(raw);
    return Number.isFinite(n) ? n : raw;
  }
  if (type === "checkbox") {
    return raw.split(",").map((s) => s.trim()).filter(Boolean);
  }
  return raw;
}

export function RegistrationsDashboard({
  formId,
  locale,
}: {
  formId: Id<"forms">;
  locale: "id" | "en";
}) {
  const t = useTranslations("Register");
  const admin = useTranslations("Admin");
  const common = useTranslations("Common");
  const operatorT = useTranslations("Operator");
  const statusLabel = useStatusLabel();
  const [status, setStatus] = useState<(typeof STATUSES)[number]>("all");
  const [sort, setSort] = useState<SortMode>("newest");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Id<"registrations"> | null>(null);
  const [adding, setAdding] = useState(false);
  const [duplicatesOnly, setDuplicatesOnly] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const convex = useConvex();

  const { results, status: pageStatus, loadMore } = usePaginatedQuery(
    api.registrations.dashboard.listRegistrations,
    {
      formId,
      status: status === "all" ? undefined : status,
      search: search.trim() || undefined,
      sort,
      duplicatesOnly: duplicatesOnly || undefined,
    },
    { initialNumItems: 25 },
  );

  const stats = useQuery(api.registrations.dashboard.getInboxStats, { formId });

  const sortLabel = (s: SortMode) =>
    s === "newest"
      ? admin("sortNewest")
      : s === "oldest"
        ? admin("sortOldest")
        : s === "name"
          ? admin("sortName")
          : s === "name_desc"
            ? admin("sortNameDesc")
            : s === "status"
            ? admin("sortStatus")
            : admin("sortClass");

  async function downloadAllFiles() {
    setExportBusy(true);
    try {
      const data = await convex.query(api.registrations.dashboard.exportRows, {
        formId,
        status: status === "all" ? undefined : status,
      });
      const codeIdx = data.headers.indexOf("code");
      const targets: Array<{ code: string; header: string; url: string }> = [];
      for (const row of data.rows) {
        row.forEach((cell, idx) => {
          if (cell && /^https?:\/\//.test(cell)) {
            targets.push({
              code: row[codeIdx] ?? "file",
              header: data.headers[idx] ?? "file",
              url: cell,
            });
          }
        });
        if (targets.length >= 300) break;
      }
      if (targets.length === 0) {
        toast.error(admin("noFilesToDownload"));
        return;
      }
      const JSZip = (await import("jszip")).default;
      const zip = new JSZip();
      let added = 0;
      for (const target of targets.slice(0, 300)) {
        try {
          const res = await fetch(target.url);
          if (!res.ok) continue;
          const blob = await res.blob();
          const ext =
            blob.type === "application/pdf"
              ? "pdf"
              : blob.type.includes("png")
                ? "png"
                : blob.type.includes("webp")
                  ? "webp"
                  : blob.type.includes("jpeg")
                    ? "jpg"
                    : "bin";
          zip.file(`${target.code}/${target.header}.${ext}`, blob);
          added += 1;
        } catch {
          // Skip unreachable files; the rest of the archive still ships.
        }
      }
      const blob = await zip.generateAsync({ type: "blob" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `registration-files-${formId}.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success(`${admin("downloadAllFiles")} (${added})`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setExportBusy(false);
    }
  }

  async function downloadExport() {
    setExportBusy(true);
    try {
      const data = await convex.query(api.registrations.dashboard.exportRows, {
        formId,
        status: status === "all" ? undefined : status,
      });
      if (data.truncated) toast.warning(admin("exportTruncated"));
      downloadCsv(
        `registrations-${formId}-${new Date().toISOString().slice(0, 10)}.csv`,
        [data.headers, ...data.rows],
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setExportBusy(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{admin("registrationsTitle")}</h1>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" asChild>
            <Link href={{ pathname: "/dashboard/forms/[formId]/operator", params: { formId } }}>
              <QrCode className="mr-1 size-4" /> {operatorT("console")}
            </Link>
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setAdding(true)}>
            <Plus className="mr-1 size-4" /> {admin("addRegistration")}
          </Button>
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={admin("searchHint")}
            className="w-56"
            aria-label={common("search")}
          />
          <Select value={sort} onValueChange={(v) => setSort(v as SortMode)}>
            <SelectTrigger className="w-40" aria-label={admin("sortBy")}><SelectValue /></SelectTrigger>
            <SelectContent>
              {SORTS.map((s) => (
                <SelectItem key={s} value={s}>{sortLabel(s)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={status} onValueChange={(v) => setStatus(v as (typeof STATUSES)[number])}>
            <SelectTrigger className="w-52" aria-label={admin("status")}><SelectValue /></SelectTrigger>
            <SelectContent>
              {STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {s === "all" ? admin("status") : statusLabel(s)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button type="button" variant="outline" size="sm" onClick={() => void downloadExport()} disabled={exportBusy}>
            <Download className="mr-1 size-4" /> CSV
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => void downloadAllFiles()} disabled={exportBusy}>
            <Download className="mr-1 size-4" /> {admin("downloadAllFiles")}
          </Button>
        </span>
      </div>

      {stats ? (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={status === "all"}
            onClick={() => setStatus("all")}
            className="rounded-full"
          >
            <Badge variant={status === "all" ? "default" : "secondary"}>
              {admin("inboxTotal")}: {stats.total}
            </Badge>
          </button>
          {Object.entries(stats.byStatus).map(([s, count]) => (
            <button
              key={s}
              type="button"
              aria-pressed={status === s}
              onClick={() => setStatus(s as (typeof STATUSES)[number])}
              className="rounded-full"
            >
              <Badge variant={status === s ? "default" : "secondary"}>
                {statusLabel(s)}: {count}
              </Badge>
            </button>
          ))}
          <button
            type="button"
            aria-pressed={duplicatesOnly}
            onClick={() => setDuplicatesOnly((v) => !v)}
            className="rounded-full"
          >
            <Badge variant={duplicatesOnly ? "default" : stats.duplicates > 0 ? "destructive" : "secondary"}>
              {admin("inboxDuplicates")} ({admin("duplicatesHint")}): {stats.duplicates}
            </Badge>
          </button>
        </div>
      ) : null}

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("colCode")}</TableHead>
            <TableHead>{t("colName")}</TableHead>
            <TableHead>{admin("status")}</TableHead>
            <TableHead>{t("classGate")}</TableHead>
            <TableHead>{t("paymentStage")}</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {results.map((r) => (
            <TableRow key={r._id}>
              <TableCell className="font-mono text-xs">{r.code}</TableCell>
              <TableCell>
                <div className="font-medium">{r.name}</div>
                <div className="text-xs text-muted-foreground">{r.phone ?? r.studentNumber ?? ""}</div>
              </TableCell>
              <TableCell><Badge variant="secondary">{statusLabel(r.status)}</Badge></TableCell>
              <TableCell className="text-sm">
                {[r.assignedClass, r.assignedGate].filter(Boolean).join(" / ")}
              </TableCell>
              <TableCell className="text-sm">
                {r.paymentMethod === "online"
                  ? t("online")
                  : r.paymentMethod === "offline"
                    ? t("offline")
                    : ""}
              </TableCell>
              <TableCell>
                <Button type="button" variant="ghost" size="sm" onClick={() => setSelected(r._id)} aria-label={`${t("viewDetails")} ${r.code}`}>
                  <Eye className="size-4" />
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {pageStatus === "CanLoadMore" ? (
        <Button type="button" variant="outline" onClick={() => loadMore(25)}>
          {t("loadMore")}
        </Button>
      ) : null}

      {selected ? (
        <RegistrationDetail
          key={selected}
          registrationId={selected}
          locale={locale}
          onClose={() => setSelected(null)}
        />
      ) : null}

      {adding ? (
        <ManualAddDialog formId={formId} locale={locale} onClose={() => setAdding(false)} />
      ) : null}
    </main>
  );
}

type DetailData = NonNullable<
  FunctionReturnType<typeof api.registrations.dashboard.getRegistrationDetail>
>;

function RegistrationDetail({
  registrationId,
  locale,
  onClose,
}: {
  registrationId: Id<"registrations">;
  locale: "id" | "en";
  onClose: () => void;
}) {
  const detail = useQuery(api.registrations.dashboard.getRegistrationDetail, { registrationId });
  if (detail === undefined) return null;
  if (detail === null) {
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent><DialogHeader><DialogTitle>…</DialogTitle></DialogHeader></DialogContent>
      </Dialog>
    );
  }
  return <DetailBody detail={detail} registrationId={registrationId} locale={locale} onClose={onClose} />;
}

function DetailBody({
  detail,
  registrationId,
  locale,
  onClose,
}: {
  detail: DetailData;
  registrationId: Id<"registrations">;
  locale: "id" | "en";
  onClose: () => void;
}) {
  const t = useTranslations("Register");
  const admin = useTranslations("Admin");
  const statusLabel = useStatusLabel();
  const me = useQuery(api.users.getMe);
  const approve = useMutation(api.registrations.dashboard.approveRegistration);
  const reject = useMutation(api.registrations.dashboard.rejectRegistration);
  const remove = useMutation(api.registrations.dashboard.deleteRegistration);
  const setAssignment = useMutation(api.registrations.dashboard.setAssignment);
  const mintShare = useMutation(api.registrations.dashboard.mintShareLink);
  const editValues = useMutation(api.registrations.dashboard.editRegistrationValues);
  const setStatusMut = useMutation(api.registrations.dashboard.setRegistrationStatus);
  const [note, setNote] = useState("");
  const [cls, setCls] = useState(detail.registration.assignedClass ?? "");
  const [gate, setGate] = useState(detail.registration.assignedGate ?? "");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      detail.values.map((v) => [
        v.key,
        Array.isArray(v.value) ? v.value.join(", ") : String(v.value ?? ""),
      ]),
    ),
  );
  const reg = detail.registration;
  const editable = detail.values.filter((v) => v.type !== "file");
  const [prevAssignment, setPrevAssignment] = useState({
    cls: reg.assignedClass ?? "",
    gate: reg.assignedGate ?? "",
  });
  // If the registrant edits via share link while this dialog is open,
  // resync drafts to the fresh values instead of silently overwriting
  // their edits with stale state on save.
  const serverValueMap = () =>
    Object.fromEntries(
      detail.values.map((v) => [
        v.key,
        Array.isArray(v.value) ? v.value.join(", ") : String(v.value ?? ""),
      ]),
    );
  const [prevUpdatedAt, setPrevUpdatedAt] = useState(reg.updatedAt);
  const [prevServerValues, setPrevServerValues] = useState(serverValueMap);
  if (reg.updatedAt !== prevUpdatedAt) {
    setPrevUpdatedAt(reg.updatedAt);
    // Adopt fresh server values only for fields the admin has not
    // edited away from the previous server snapshot; in-progress
    // admin edits win over concurrent registrant autosaves.
    setDraft((current) => {
      const next = { ...current };
      for (const v of detail.values) {
        const fresh = Array.isArray(v.value)
          ? v.value.join(", ")
          : String(v.value ?? "");
        if (next[v.key] === prevServerValues[v.key]) {
          next[v.key] = fresh;
        }
      }
      return next;
    });
    setPrevServerValues(serverValueMap());
    if (cls === prevAssignment.cls) setCls(reg.assignedClass ?? "");
    if (gate === prevAssignment.gate) setGate(reg.assignedGate ?? "");
    setPrevAssignment({
      cls: reg.assignedClass ?? "",
      gate: reg.assignedGate ?? "",
    });
  }

  async function saveValues() {
    const values: Record<string, EditableValue> = {};
    for (const v of editable) {
      const original = Array.isArray(v.value) ? v.value.join(", ") : String(v.value ?? "");
      const current = draft[v.key] ?? "";
      if (current !== original) {
        values[v.key] = toEditableValue(v.type, current);
      }
    }
    setFieldErrors({});
    try {
      await editValues({ registrationId, values });
      toast.success(admin("saved"));
    } catch (e) {
      const payload =
        e instanceof ConvexError && e.data && typeof e.data === "object"
          ? ((e.data as { data?: unknown }).data ?? e.data)
          : null;
      if (payload && typeof payload === "object" && "fieldErrors" in payload) {
        setFieldErrors(
          (payload as { fieldErrors: Record<string, string> }).fieldErrors,
        );
      } else {
        toast.error(e instanceof Error ? e.message : "Failed");
      }
    }
  }

  async function copyShareLink() {
    try {
      const { token } = await mintShare({ registrationId });
      const url = `${window.location.origin}${locale === "en" ? "/en" : ""}/restore/${token}`;
      setShareUrl(url);
      await navigator.clipboard.writeText(url).catch(() => {});
      toast.success(t("copied"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            <span className="block font-mono text-sm">{reg.code}</span>
            <span className="block">{pickLocalized(detail.formTitle, locale)}</span>
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge>{statusLabel(reg.status)}</Badge>
            <Select
              value={reg.status}
              onValueChange={async (v) => {
                try {
                  await setStatusMut({
                    registrationId,
                    status: v as typeof reg.status,
                  });
                  toast.success(admin("saved"));
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : "Failed");
                }
              }}
            >
              <SelectTrigger className="w-48" aria-label={admin("status")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STATUSES.filter((s) => s !== "all").map((s) => (
                  <SelectItem key={s} value={s}>
                    {statusLabel(s)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {reg.paymentMethod ? (
              <Badge variant="outline">
                {reg.paymentMethod === "online" ? t("online") : t("offline")}
              </Badge>
            ) : null}
            <span className="text-xs text-muted-foreground">
              {formatDateTime(reg.createdAt, locale)}
            </span>
          </div>

          <Card>
            <CardHeader><CardTitle className="text-base">{t("dataTitle")}</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {detail.values.map((v) => (
                <div key={v.key} className="flex items-center justify-between gap-4">
                  <span className="text-muted-foreground">{pickLocalized(v.label, locale)}</span>
                  {v.type === "file" ? (
                    v.fileUrl ? (
                      <a href={v.fileUrl} target="_blank" rel="noreferrer" className="font-medium text-navy-700 hover:underline dark:text-navy-300">
                        {v.display.slice(0, 24)}…
                      </a>
                    ) : (
                      <span className="font-medium">{v.display}</span>
                    )
                  ) : v.type === "select" || v.type === "radio" ? (
                    <span className="flex flex-col items-end gap-1">
                      <Select
                        value={draft[v.key] ?? ""}
                        onValueChange={(val) => setDraft((d) => ({ ...d, [v.key]: val }))}
                      >
                        <SelectTrigger className="w-56" aria-label={pickLocalized(v.label, locale)}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {v.options.map((o) => (
                            <SelectItem key={o.value} value={o.value}>
                              {pickLocalized(o.label, locale)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {fieldErrors[v.key] ? (
                        <span role="alert" className="text-xs text-destructive">
                          {fieldErrors[v.key]}
                        </span>
                      ) : null}
                    </span>
                  ) : v.type === "checkbox" ? (
                    <span className="flex flex-col items-end gap-1">
                      <span className="flex flex-wrap justify-end gap-3">
                        {v.options.map((o) => {
                          const selected = (draft[v.key] ?? "")
                            .split(",")
                            .map((s) => s.trim())
                            .filter(Boolean)
                            .includes(o.value);
                          return (
                            <label
                              key={o.value}
                              className="flex items-center gap-1.5 text-sm"
                              htmlFor={`edit-${v.key}-${o.value}`}
                            >
                              <Checkbox
                                id={`edit-${v.key}-${o.value}`}
                                checked={selected}
                                onCheckedChange={(checked) => {
                                  const parts = (draft[v.key] ?? "")
                                    .split(",")
                                    .map((s) => s.trim())
                                    .filter(Boolean);
                                  const next = checked
                                    ? [...parts, o.value]
                                    : parts.filter((x) => x !== o.value);
                                  setDraft((d) => ({ ...d, [v.key]: next.join(", ") }));
                                }}
                              />
                              {pickLocalized(o.label, locale)}
                            </label>
                          );
                        })}
                      </span>
                      {fieldErrors[v.key] ? (
                        <span role="alert" className="text-xs text-destructive">
                          {fieldErrors[v.key]}
                        </span>
                      ) : null}
                    </span>
                  ) : v.type === "textarea" ? (
                    <span className="flex flex-col items-end gap-1">
                      <Textarea
                        aria-label={pickLocalized(v.label, locale)}
                        className="w-56"
                        rows={3}
                        value={draft[v.key] ?? ""}
                        onChange={(e) => setDraft((d) => ({ ...d, [v.key]: e.target.value }))}
                      />
                      {fieldErrors[v.key] ? (
                        <span role="alert" className="text-xs text-destructive">
                          {fieldErrors[v.key]}
                        </span>
                      ) : null}
                    </span>
                  ) : (
                    <span className="flex flex-col items-end gap-1">
                      <Input
                        aria-label={pickLocalized(v.label, locale)}
                        className="w-56"
                        type={v.type === "number" ? "number" : v.type === "date" ? "date" : v.type === "email" ? "email" : v.type === "phone" ? "tel" : "text"}
                        value={draft[v.key] ?? ""}
                        onChange={(e) => setDraft((d) => ({ ...d, [v.key]: e.target.value }))}
                      />
                      {fieldErrors[v.key] ? (
                        <span role="alert" className="text-xs text-destructive">
                          {fieldErrors[v.key]}
                        </span>
                      ) : null}
                    </span>
                  )}
                </div>
              ))}
              {editable.length > 0 ? (
                <div className="pt-1">
                  <Button type="button" size="sm" variant="secondary" onClick={() => void saveValues()}>
                    {admin("editValues")}
                  </Button>
                </div>
              ) : null}
            </CardContent>
          </Card>

          {(detail.documentUrl || detail.paymentProofUrl) ? (
            <div className="grid gap-4 sm:grid-cols-2">
              {detail.documentUrl ? (
                <figure>
                  <figcaption className="mb-1 text-xs font-medium">{t("document")}</figcaption>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={detail.documentUrl} alt={t("document")} className="max-h-64 w-full rounded-lg object-contain" />
                </figure>
              ) : null}
              {detail.paymentProofUrl ? (
                <figure>
                  <figcaption className="mb-1 text-xs font-medium">{t("paymentProof")}</figcaption>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={detail.paymentProofUrl} alt={t("paymentProof")} className="max-h-64 w-full rounded-lg object-contain" />
                </figure>
              ) : null}
            </div>
          ) : null}

          {detail.aiVerifications.length > 0 ? (
            <Card>
              <CardHeader><CardTitle className="text-base">{t("aiVerification")}</CardTitle></CardHeader>
              <CardContent className="space-y-2 text-sm">
                {detail.aiVerifications.map((a) => (
                  <div key={a._id} className="rounded-lg border p-3">
                    <div className="flex items-center gap-2">
                      <Badge variant={a.status === "passed" ? "default" : "secondary"}>{a.kind}: {a.status}</Badge>
                      <span className="text-xs text-muted-foreground">{a.confidence}% · {a.model}</span>
                    </div>
                    {a.issues.length > 0 ? (
                      <p className="mt-1 text-xs text-muted-foreground">{a.issues.join("; ")}</p>
                    ) : null}
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader><CardTitle className="text-base">{t("assignment")}</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Input aria-label={t("classLabel")} placeholder={t("classLabel")} value={cls} onChange={(e) => setCls(e.target.value)} />
                <Input aria-label={t("gateLabel")} placeholder={t("gateLabel")} value={gate} onChange={(e) => setGate(e.target.value)} />
              </div>
              <Button
                type="button" size="sm" variant="secondary"
                onClick={async () => {
                  try {
                    await setAssignment({
                      registrationId,
                      assignedClass: cls || null,
                      assignedGate: gate || null,
                    });
                    toast.success(admin("saved"));
                  } catch (e) {
                    toast.error(e instanceof Error ? e.message : "Failed");
                  }
                }}
              >
                {t("saveAssignment")}
              </Button>
              <p className="text-xs text-muted-foreground">
                {t("currentAssignment")}: {[reg.assignedClass, reg.assignedGate].filter(Boolean).join(" / ")}
              </p>
            </CardContent>
          </Card>

          <Textarea aria-label={t("reviewerNote")} placeholder={t("reviewerNote")} value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button" variant="outline"
              onClick={() => void copyShareLink()}
            >
              <Link2 className="mr-1 size-4" /> {admin("shareLink")}
            </Button>
            {shareUrl ? (
              <Input
                readOnly
                value={shareUrl}
                aria-label={admin("shareLink")}
                className="w-full select-all font-mono text-xs sm:w-auto sm:flex-1"
                onFocus={(e) => e.target.select()}
              />
            ) : null}
            <Button
              type="button"
              disabled={
                reg.status === "verified" ||
                reg.status === "rejected" ||
                reg.status === "expired" ||
                reg.status === "failed"
              }
              onClick={async () => {
                try {
                  await approve({ registrationId });
                  toast.success(t("approveDone"));
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : "Failed");
                }
              }}
            >
              {t("approve")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={
                reg.status === "rejected" ||
                reg.status === "expired" ||
                reg.status === "failed"
              }
              onClick={async () => {
                if (!window.confirm(admin("confirmReject"))) return;
                try {
                  await reject({ registrationId, note: note || undefined });
                  toast.success(t("rejectDone"));
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : "Failed");
                }
              }}
            >
              {t("reject")}
            </Button>
            {me?.role === "site_admin" ? (
              <ConfirmDeleteButton
                label={admin("delete")}
                confirmLabel={admin("confirmDelete")}
                onConfirm={async () => {
                  try {
                    await remove({ registrationId });
                    onClose();
                  } catch (e) {
                    toast.error(e instanceof Error ? e.message : "Failed");
                  }
                }}
              />
            ) : null}
          </div>

          <Card>
            <CardHeader><CardTitle className="text-base">{t("timelineTitle")}</CardTitle></CardHeader>
            <CardContent className="space-y-1 text-sm">
              {detail.events.map((e) => (
                <p key={e._id} className="text-muted-foreground">
                  <span className="font-mono text-xs">{formatDateTime(e.createdAt, locale)}</span>{" "}
                  <strong className="text-foreground">{e.type}</strong> ({e.actorKind})
                  {e.detail ? ` (${e.detail})` : ""}
                </p>
              ))}
            </CardContent>
          </Card>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ManualAddDialog({
  formId,
  locale,
  onClose,
}: {
  formId: Id<"forms">;
  locale: "id" | "en";
  onClose: () => void;
}) {
  const t = useTranslations("Register");
  const admin = useTranslations("Admin");
  const forms = useQuery(api.forms.forms.listForms);
  const form = forms?.find((f) => f._id === formId);
  const addRegistration = useMutation(api.registrations.dashboard.addRegistration);
  const [values, setValues] = useState<Record<string, string>>({});
  const [verified, setVerified] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const fields = (form?.steps ?? []).flatMap((s) => s.fields);

  async function submit() {
    const converted: Record<string, EditableValue> = {};
    for (const f of fields) {
      if (f.type === "file") continue;
      const raw = values[f.key] ?? "";
      if (raw === "") continue;
      converted[f.key] = toEditableValue(f.type, raw);
    }
    setFieldErrors({});
    try {
      await addRegistration({ formId, values: converted, verified });
      toast.success(admin("saved"));
      onClose();
    } catch (e) {
      const payload =
        e instanceof ConvexError && e.data && typeof e.data === "object"
          ? ((e.data as { data?: unknown }).data ?? e.data)
          : null;
      if (payload && typeof payload === "object" && "fieldErrors" in payload) {
        setFieldErrors(
          (payload as { fieldErrors: Record<string, string> }).fieldErrors,
        );
      } else {
        toast.error(e instanceof Error ? e.message : "Failed");
      }
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{admin("addRegistration")}</DialogTitle>
        </DialogHeader>
        {form === undefined ? (
          <p className="text-sm text-muted-foreground">{admin("loading")}</p>
        ) : !form ? (
          <p className="text-sm text-muted-foreground">{t("invalidLink")}</p>
        ) : (
          <div className="space-y-4">
            {fields.map((f) => {
              const label = `${pickLocalized(f.label, locale)}${f.required ? " *" : ""}`;
              if (f.type === "file") {
                return (
                  <p key={f.key} className="text-xs text-muted-foreground">
                    {label}: {admin("fileNotEditable")}
                  </p>
                );
              }
              return (
                <div key={f.key} className="space-y-2">
                  <Label htmlFor={`add-${f.key}`}>{label}</Label>
                  {f.type === "textarea" ? (
                    <Textarea
                      id={`add-${f.key}`}
                      value={values[f.key] ?? ""}
                      onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                    />
                  ) : f.type === "select" || f.type === "radio" ? (
                    <Select
                      value={values[f.key] ?? ""}
                      onValueChange={(v) => setValues((cur) => ({ ...cur, [f.key]: v }))}
                    >
                      <SelectTrigger id={`add-${f.key}`} aria-label={label}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {(f.options ?? []).map((o) => (
                          <SelectItem key={o.value} value={o.value}>
                            {pickLocalized(o.label, locale)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      id={`add-${f.key}`}
                      type={f.type === "number" ? "number" : f.type === "date" ? "date" : f.type === "email" ? "email" : f.type === "phone" ? "tel" : "text"}
                      value={values[f.key] ?? ""}
                      onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                    />
                  )}
                </div>
              );
            })}
            <p className="text-xs text-muted-foreground">{admin("manualPartialHint")}</p>
            {Object.entries(fieldErrors).map(([k, err]) => (
              <p key={k} role="alert" className="text-sm text-destructive">
                {k}: {err}
              </p>
            ))}
            <SwitchField
              id="add-verified"
              label={admin("verifiedNow")}
              checked={verified}
              onCheckedChange={setVerified}
            />
            <Button type="button" onClick={() => void submit()}>
              {admin("addRegistration")}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
