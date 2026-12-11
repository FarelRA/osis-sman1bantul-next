"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { pickLocalized } from "@/convex/lib/validators";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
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
import { formatDateTime } from "@/lib/format";
import { Download, Eye } from "lucide-react";

const STATUSES = [
  "all",
  "in_progress",
  "awaiting_document",
  "awaiting_payment_online",
  "awaiting_payment_offline",
  "verified",
  "rejected",
  "expired",
  "failed",
] as const;

export function RegistrationsDashboard({
  formId,
  locale,
}: {
  formId: Id<"forms">;
  locale: "id" | "en";
}) {
  const t = useTranslations("Register");
  const [status, setStatus] = useState<(typeof STATUSES)[number]>("all");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Id<"registrations"> | null>(null);

  const { results, status: pageStatus, loadMore } = usePaginatedQuery(
    api.registrations.dashboard.listRegistrations,
    {
      formId,
      status: status === "all" ? undefined : status,
      search: search.trim() || undefined,
    },
    { initialNumItems: 25 },
  );

  const exportRows = useQuery(api.registrations.dashboard.exportRows, {
    formId,
    status: status === "all" ? undefined : status,
  });

  function downloadCsv() {
    if (!exportRows) return;
    const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const csv =
      "\uFEFF" +
      [exportRows.headers, ...exportRows.rows]
        .map((r) => r.map(escape).join(","))
        .join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `registrations-${formId}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{t("checkStatus") === "Check status" ? "Registrations" : "Pendaftar"}</h1>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="REG-… / nama / WA"
            className="w-56"
            aria-label="Search"
          />
          <Select value={status} onValueChange={(v) => setStatus(v as (typeof STATUSES)[number])}>
            <SelectTrigger className="w-52"><SelectValue /></SelectTrigger>
            <SelectContent>
              {STATUSES.map((s) => (
                <SelectItem key={s} value={s}>{s}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button type="button" variant="outline" size="sm" onClick={downloadCsv} disabled={!exportRows}>
            <Download className="mr-1 size-4" /> CSV
          </Button>
        </span>
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Code</TableHead>
            <TableHead>Name</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Class/Gate</TableHead>
            <TableHead>Payment</TableHead>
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
              <TableCell><Badge variant="secondary">{r.status}</Badge></TableCell>
              <TableCell className="text-sm">
                {[r.assignedClass, r.assignedGate].filter(Boolean).join(" / ")}
              </TableCell>
              <TableCell className="text-sm">{r.paymentMethod ?? ""}</TableCell>
              <TableCell>
                <Button type="button" variant="ghost" size="sm" onClick={() => setSelected(r._id)}>
                  <Eye className="size-4" />
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {pageStatus === "CanLoadMore" ? (
        <Button type="button" variant="outline" onClick={() => loadMore(25)}>
          Load more
        </Button>
      ) : null}

      {selected ? (
        <RegistrationDetail
          registrationId={selected}
          locale={locale}
          onClose={() => setSelected(null)}
        />
      ) : null}
    </main>
  );
}

function RegistrationDetail({
  registrationId,
  locale,
  onClose,
}: {
  registrationId: Id<"registrations">;
  locale: "id" | "en";
  onClose: () => void;
}) {
  const t = useTranslations("Register");
  const detail = useQuery(api.registrations.dashboard.getRegistrationDetail, { registrationId });
  const approve = useMutation(api.registrations.dashboard.approveRegistration);
  const reject = useMutation(api.registrations.dashboard.rejectRegistration);
  const remove = useMutation(api.registrations.dashboard.deleteRegistration);
  const setAssignment = useMutation(api.registrations.dashboard.setAssignment);
  const [note, setNote] = useState("");
  const [cls, setCls] = useState("");
  const [gate, setGate] = useState("");

  if (detail === undefined) return null;
  if (detail === null) {
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent><DialogHeader><DialogTitle>…</DialogTitle></DialogHeader></DialogContent>
      </Dialog>
    );
  }
  const reg = detail.registration;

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
            <Badge>{reg.status}</Badge>
            {reg.paymentMethod ? <Badge variant="outline">{reg.paymentMethod}</Badge> : null}
            <span className="text-xs text-muted-foreground">
              {formatDateTime(reg.createdAt, locale)}
            </span>
          </div>

          <Card>
            <CardHeader><CardTitle className="text-base">Data</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {detail.values.map((v) => (
                <div key={v.key} className="flex justify-between gap-4">
                  <span className="text-muted-foreground">{pickLocalized(v.label, locale)}</span>
                  {v.fileUrl ? (
                    <a href={v.fileUrl} target="_blank" rel="noreferrer" className="font-medium text-navy-700 hover:underline dark:text-navy-300">
                      {v.display.slice(0, 24)}…
                    </a>
                  ) : (
                    <span className="font-medium">{v.display}</span>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>

          {(detail.documentUrl || detail.paymentProofUrl) ? (
            <div className="grid gap-4 sm:grid-cols-2">
              {detail.documentUrl ? (
                <figure>
                  <figcaption className="mb-1 text-xs font-medium">Document</figcaption>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={detail.documentUrl} alt="Document" className="max-h-64 w-full rounded-lg object-contain" />
                </figure>
              ) : null}
              {detail.paymentProofUrl ? (
                <figure>
                  <figcaption className="mb-1 text-xs font-medium">Payment proof</figcaption>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={detail.paymentProofUrl} alt="Payment proof" className="max-h-64 w-full rounded-lg object-contain" />
                </figure>
              ) : null}
            </div>
          ) : null}

          {detail.aiVerifications.length > 0 ? (
            <Card>
              <CardHeader><CardTitle className="text-base">AI verification</CardTitle></CardHeader>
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
            <CardHeader><CardTitle className="text-base">Assignment</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Input placeholder={t("classLabel")} value={cls} onChange={(e) => setCls(e.target.value)} />
                <Input placeholder={t("gateLabel")} value={gate} onChange={(e) => setGate(e.target.value)} />
              </div>
              <Button
                type="button" size="sm" variant="secondary"
                onClick={async () => {
                  await setAssignment({
                    registrationId,
                    assignedClass: cls || null,
                    assignedGate: gate || null,
                  });
                  toast.success("Saved");
                }}
              >
                Save assignment
              </Button>
              <p className="text-xs text-muted-foreground">
                Current: {[reg.assignedClass, reg.assignedGate].filter(Boolean).join(" / ")}
              </p>
            </CardContent>
          </Card>

          <Textarea placeholder="Reviewer note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={async () => {
                await approve({ registrationId });
                toast.success("Approved");
              }}
            >
              Approve
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={async () => {
                await reject({ registrationId, note: note || undefined });
                toast.success("Rejected");
              }}
            >
              Reject
            </Button>
            <Button
              type="button"
              variant="outline"
              className="text-destructive"
              onClick={async () => {
                if (!window.confirm("Delete permanently?")) return;
                await remove({ registrationId });
                onClose();
              }}
            >
              Delete
            </Button>
          </div>

          <Card>
            <CardHeader><CardTitle className="text-base">Timeline</CardTitle></CardHeader>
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
