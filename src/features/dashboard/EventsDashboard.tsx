"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  ConfirmDeleteButton,
  FormSection,
  LocaleTabsList,
  SwitchField,
  TextField,
  TextareaField,
} from "@/features/dashboard/fields";
import { ImageUploadField } from "@/features/dashboard/useMediaUpload";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { downloadCsv } from "@/lib/csv";
import { formatDateTime } from "@/lib/format";
import { Plus, ScanLine } from "lucide-react";

type Tr = { slug: string; title: string; description: string; contentMarkdown: string };
const emptyTr = (): Tr => ({ slug: "", title: "", description: "", contentMarkdown: "" });

function toLocalInput(ts: number) {
  const d = new Date(ts - new Date(ts).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
}

export function EventsDashboard() {
  const locale = useLocale() as "id" | "en";
  const t = useTranslations("Admin");
  const rsvpT = useTranslations("Rsvp");
  const events = useQuery(api.content.events.listAdmin);
  const allForms = useQuery(api.forms.forms.listForms);
  const upsert = useMutation(api.content.events.upsert);
  const remove = useMutation(api.content.events.remove);
  const createRsvp = useMutation(api.content.events.createRsvpAdmin);
  const updateRsvp = useMutation(api.content.events.updateRsvpAdmin);
  const deleteRsvp = useMutation(api.content.events.deleteRsvpAdmin);
  const setRsvpAttendance = useMutation(api.content.events.setRsvpAttendance);
  const [rsvpName, setRsvpName] = useState("");
  const [rsvpAttendance, setRsvpAttendanceSel] = useState<"yes" | "maybe" | "no">("yes");
  const [rsvpGuests, setRsvpGuests] = useState(1);
  const [rsvpPhone, setRsvpPhone] = useState("");
  const [rsvpGeneration, setRsvpGeneration] = useState("");
  const [rsvpMessage, setRsvpMessage] = useState("");
  const [editingRsvpId, setEditingRsvpId] = useState<string | null>(null);
  const [rsvpSearch, setRsvpSearch] = useState("");
  const [scanOpen, setScanOpen] = useState(false);
  const [ticketText, setTicketText] = useState("");
  const scanVideoRef = useRef<HTMLVideoElement>(null);
  const scanControlsRef = useRef<{ stop: () => void } | null>(null);
  const scanSessionRef2 = useRef(0);
  const scanPhotoRef = useRef<HTMLInputElement>(null);
  const scannedRsvp = useQuery(
    api.content.events.getRsvpByTicket,
    ticketText.trim() ? { ticketId: ticketText.trim() } : "skip",
  );

  function stopRsvpScan() {
    scanSessionRef2.current += 1;
    try {
      scanControlsRef.current?.stop();
    } catch {
      // already stopped
    }
    scanControlsRef.current = null;
    setScanOpen(false);
  }

  useEffect(() => () => stopRsvpScan(), []);

  async function startRsvpScan() {
    try {
      const { BrowserMultiFormatReader } = await import("@zxing/browser");
      const reader = new BrowserMultiFormatReader();
      const session = ++scanSessionRef2.current;
      setScanOpen(true);
      await new Promise((resolve) => setTimeout(resolve, 80));
      const onResult = (result: { getText: () => string } | null) => {
        if (!result) return;
        setTicketText(result.getText().trim());
        stopRsvpScan();
      };
      const loose = reader as unknown as {
        decodeFromConstraints: (
          c: MediaStreamConstraints,
          v: HTMLVideoElement | undefined,
          cb: typeof onResult,
        ) => Promise<{ stop: () => void }>;
      };
      const controls = await loose.decodeFromConstraints(
        { video: { facingMode: { ideal: "environment" } } },
        scanVideoRef.current ?? undefined,
        onResult,
      );
      if (scanSessionRef2.current !== session) {
        controls.stop();
        return;
      }
      scanControlsRef.current = controls;
    } catch {
      toast.error(rsvpT("genericError"));
      setScanOpen(false);
    }
  }

  async function onRsvpPhoto(file: File | undefined) {
    if (!file) return;
    try {
      const { BrowserMultiFormatReader } = await import("@zxing/browser");
      const reader = new BrowserMultiFormatReader();
      const url = URL.createObjectURL(file);
      const result = await reader.decodeFromImageUrl(url);
      URL.revokeObjectURL(url);
      setTicketText(result.getText().trim());
    } catch {
      toast.error(rsvpT("genericError"));
    }
  }
  const [editStampOriginals, setEditStampOriginals] = useState<{
    checkedInAt: string;
    checkedOutAt: string;
  }>({ checkedInAt: "", checkedOutAt: "" });
  const [editOriginals, setEditOriginals] = useState<{
    name: string; attendance: "yes" | "maybe" | "no"; guests: number;
    phone: string; generation: string; message: string;
  } | null>(null);

  const [editRsvp, setEditRsvp] = useState<{
    name: string; attendance: "yes" | "maybe" | "no"; guests: number;
    phone: string; generation: string; message: string;
    checkedInAt: string; checkedOutAt: string;
  } | null>(null);

  const [selectedId, setSelectedId] = useState<Id<"events"> | "new" | null>(null);
  // Switching events clears any scanned ticket from the previous event.
  const [prevSelectedForScan, setPrevSelectedForScan] = useState(selectedId);
  if (selectedId !== prevSelectedForScan) {
    setPrevSelectedForScan(selectedId);
    setTicketText("");
  }
  const [tab, setTab] = useState<"id" | "en">("id");
  const [dateLocal, setDateLocal] = useState("");
  const [location, setLocation] = useState("");
  const [imageStorageId, setImageStorageId] = useState<Id<"_storage"> | undefined>(undefined);
  const [status, setStatus] = useState<"upcoming" | "done">("upcoming");
  const [published, setPublished] = useState(true);
  const [formSlug, setFormSlug] = useState("");
  const [rsvpEnabled, setRsvpEnabled] = useState(false);
  const [trId, setTrId] = useState<Tr>(emptyTr());
  const [trEn, setTrEn] = useState<Tr>(emptyTr());
  const rsvps = useQuery(
    api.content.events.listRsvpsAdmin,
    selectedId && selectedId !== "new"
      ? { eventId: selectedId, search: rsvpSearch.trim() || undefined }
      : "skip",
  );

  const selected = events?.find((e) => e._id === selectedId);

  // React-docs pattern: adjust form state during render when selection changes.
  const [prevSelectedId, setPrevSelectedId] = useState<typeof selectedId>(null);
  if (selectedId !== prevSelectedId) {
    setPrevSelectedId(selectedId);
    if (selectedId === "new") {
      setDateLocal("");
      setLocation(""); setImageStorageId(undefined); setStatus("upcoming");
      setPublished(true); setFormSlug(""); setRsvpEnabled(false);
      setTrId(emptyTr()); setTrEn(emptyTr());
    } else if (selected) {
      setDateLocal(toLocalInput(selected.date));
      setLocation(selected.location ?? "");
      setImageStorageId(selected.imageStorageId);
      setStatus(selected.status);
      setPublished(selected.published);
      setFormSlug(selected.formSlug ?? "");
      setRsvpEnabled(selected.rsvpEnabled);
      const idTr = selected.translations.find((r) => r.locale === "id");
      const enTr = selected.translations.find((r) => r.locale === "en");
      setTrId(idTr ? { slug: idTr.slug, title: idTr.title, description: idTr.description, contentMarkdown: idTr.contentMarkdown ?? "" } : emptyTr());
      setTrEn(enTr ? { slug: enTr.slug, title: enTr.title, description: enTr.description, contentMarkdown: enTr.contentMarkdown ?? "" } : emptyTr());
    }
  }

  if (events === undefined) return <p className="p-6 text-sm text-muted-foreground">{t("loading")}</p>;

  const tr = tab === "id" ? trId : trEn;
  const setTr = tab === "id" ? setTrId : setTrEn;

  async function save() {
    try {
      const translations: Array<{
        locale: "id" | "en"; slug?: string; title: string; description: string; contentMarkdown?: string;
      }> = [
        { locale: "id", slug: trId.slug || undefined, title: trId.title, description: trId.description, contentMarkdown: trId.contentMarkdown || undefined },
      ];
      if (trEn.title.trim() || trEn.description.trim()) {
        translations.push({ locale: "en", slug: trEn.slug || undefined, title: trEn.title, description: trEn.description, contentMarkdown: trEn.contentMarkdown || undefined });
      }
      const id = await upsert({
        id: selectedId === "new" ? undefined : (selectedId ?? undefined),
        base: {
          date: dateLocal ? new Date(dateLocal).getTime() : Date.now() + 7 * 86400000,
          location: location || undefined,
          imageStorageId,
          status,
          published,
          formSlug: formSlug.trim() || undefined,
          rsvpEnabled,
        },
        translations,
      });
      toast.success(t("saved"));
      setSelectedId(id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    }
  }

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t("events")}</h1>
        <Button size="sm" onClick={() => setSelectedId("new")}>
          <Plus className="mr-1 size-4" /> {t("newItem")}
        </Button>
      </div>
      <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
        <div className="space-y-2">
          {events.map((e) => {
            const title = e.translations.find((r) => r.locale === "id")?.title ?? e._id;
            return (
              <button
                key={e._id}
                onClick={() => setSelectedId(e._id)}
                className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-sm ${selectedId === e._id ? "border-navy-600 bg-navy-50 dark:bg-navy-900/40" : "hover:bg-muted"}`}
              >
                <span className="line-clamp-1">{title}</span>
                <Badge variant={e.published ? "default" : "secondary"}>
                  {e.published ? t("published") : t("draft")}
                </Badge>
              </button>
            );
          })}
        </div>

        {selectedId !== null ? (
          <div className="space-y-4">
            <FormSection title={t("content")}>
              <LocaleTabsList value={tab} onValueChange={(v) => setTab(v as "id" | "en")} />
              <p className="text-xs text-muted-foreground">{t("translationsNote")}</p>
              <TextField id="ev-title" label={t("title")} value={tr.title} onChange={(v) => setTr({ ...tr, title: v })} />
              <TextField id="ev-slug" label={`${t("slug")} (optional)`} value={tr.slug} onChange={(v) => setTr({ ...tr, slug: v })} />
              <TextareaField id="ev-desc" label={t("description")} value={tr.description} onChange={(v) => setTr({ ...tr, description: v })} />
              <TextareaField id="ev-content" label={t("content")} value={tr.contentMarkdown} onChange={(v) => setTr({ ...tr, contentMarkdown: v })} rows={8} />
            </FormSection>
            <FormSection title={t("status")}>
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField id="ev-date" label={t("date")} type="datetime-local" value={dateLocal} onChange={setDateLocal} />
                <TextField id="ev-loc" label={t("location")} value={location} onChange={setLocation} />
                <div className="space-y-2">
                  <label className="text-sm font-medium">{t("status")}</label>
                  <Select value={status} onValueChange={(v) => setStatus(v as "upcoming" | "done")}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="upcoming">{t("upcoming")}</SelectItem>
                      <SelectItem value="done">{t("done")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium" htmlFor="ev-form">{t("formSlug")}</label>
                  <Select
                    value={formSlug || "__none__"}
                    onValueChange={(v) => setFormSlug(v === "__none__" ? "" : v)}
                  >
                    <SelectTrigger id="ev-form"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">-</SelectItem>
                      {(allForms ?? []).map((f) => (
                        <SelectItem key={f._id} value={f.slug}>{f.slug}</SelectItem>
                      ))}
                      {formSlug && !(allForms ?? []).some((f) => f.slug === formSlug) ? (
                        <SelectItem value={formSlug}>{formSlug}</SelectItem>
                      ) : null}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <ImageUploadField id="ev-image" label={t("image")} storageId={imageStorageId} onChange={setImageStorageId} />
              <SwitchField id="ev-pub" label={t("published")} checked={published} onCheckedChange={setPublished} />
              <SwitchField id="ev-rsvp" label={t("rsvpEnabled")} checked={rsvpEnabled} onCheckedChange={setRsvpEnabled} />
            </FormSection>
            <div className="flex items-center gap-3">
              <Button onClick={save}>{t("save")}</Button>
              {selectedId !== "new" ? (
                <ConfirmDeleteButton
                  label={t("delete")}
                  confirmLabel={t("confirmDelete")}
                  onConfirm={async () => {
                    await remove({ id: selectedId });
                    setSelectedId(null);
                    toast.success(t("saved"));
                  }}
                />
              ) : null}
            </div>
            {selectedId !== "new" ? (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center justify-between text-base">
                    <span>{t("rsvps")}</span>
                    <Button
                      type="button" size="sm" variant="outline"
                      disabled={!rsvps || rsvps.length === 0}
                      onClick={() => {
                        if (!rsvps) return;
                        if (rsvps.length >= 500) {
                          toast.warning(t("rsvpExportTruncated"));
                        }
                        downloadCsv("rsvps.csv", [
                          ["name", "attendance", "guests", "phone", "generation", "message", "checkedInAt", "checkedOutAt", "createdAt"],
                          ...rsvps.map((r) => [
                            r.name, r.attendance, String(r.guests), r.phone ?? "",
                            r.generation ?? "", r.message ?? "",
                            r.checkedInAt ? new Date(r.checkedInAt).toISOString() : "",
                            r.checkedOutAt ? new Date(r.checkedOutAt).toISOString() : "",
                            new Date(r.createdAt).toISOString(),
                          ]),
                        ]);
                      }}
                    >
                      {t("rsvpExport")}
                    </Button>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {rsvps === undefined ? (
                    <p className="text-sm text-muted-foreground">{t("loading")}</p>
                  ) : rsvps.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t("noRsvps")}</p>
                  ) : (
                    <>
                      <div className="flex flex-wrap gap-2 text-sm">
                        {(["yes", "maybe", "no"] as const).map((a) => (
                          <Badge key={a} variant="secondary">
                            {rsvpT(a)}: {rsvps.filter((r) => r.attendance === a).length}
                          </Badge>
                        ))}
                        <Badge variant="secondary">
                          {rsvpT("guests")}:{" "}
                          {rsvps.filter((r) => r.attendance !== "no").reduce((sum, r) => sum + r.guests, 0)}
                        </Badge>
                      </div>
                      <Input
                        value={rsvpSearch}
                        onChange={(e) => setRsvpSearch(e.target.value)}
                        placeholder={t("searchRsvps")}
                        aria-label={t("searchRsvps")}
                        className="max-w-sm"
                      />
                      <ul className="space-y-2 text-sm">
                        {rsvps.map((r) => (
                          <li key={r._id} className="space-y-2 rounded-lg border px-3 py-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium">{r.name}</span>
                              <Badge variant="secondary">{rsvpT(r.attendance)}</Badge>
                              <span className="text-muted-foreground">
                                {rsvpT("guests")}: {r.guests}
                              </span>
                              {r.generation ? (
                                <span className="text-muted-foreground">
                                  {rsvpT("generation")}: {r.generation}
                                </span>
                              ) : null}
                              {r.phone ? <span className="text-muted-foreground">{r.phone}</span> : null}
                              <span className="ml-auto flex flex-wrap gap-1">
                                <Button
                                  type="button" variant="outline" size="sm"
                                  onClick={async () => {
                                    try {
                                      await setRsvpAttendance({ id: r._id, checkedIn: !r.checkedInAt });
                                    } catch (e) {
                                      toast.error(e instanceof Error ? e.message : "Failed");
                                    }
                                  }}
                                >
                                  {r.checkedInAt ? `${rsvpT("checkedInAt")}: ${formatDateTime(r.checkedInAt, locale)}` : rsvpT("checkIn")}
                                </Button>
                                <Button
                                  type="button" variant="outline" size="sm"
                                  disabled={!r.checkedInAt}
                                  onClick={async () => {
                                    try {
                                      await setRsvpAttendance({ id: r._id, checkedOut: !r.checkedOutAt });
                                    } catch (e) {
                                      toast.error(e instanceof Error ? e.message : "Failed");
                                    }
                                  }}
                                >
                                  {r.checkedOutAt ? `${rsvpT("checkedOutAt")}: ${formatDateTime(r.checkedOutAt, locale)}` : rsvpT("checkOut")}
                                </Button>
                                <Button
                                  type="button" variant="outline" size="sm"
                                  onClick={() => {
                                    if (editingRsvpId === r._id) {
                                      setEditingRsvpId(null);
                                      setEditRsvp(null);
                                      return;
                                    }
                                    setEditingRsvpId(r._id);
                                    setEditStampOriginals({
                                      checkedInAt: r.checkedInAt ? toLocalInput(r.checkedInAt) : "",
                                      checkedOutAt: r.checkedOutAt ? toLocalInput(r.checkedOutAt) : "",
                                    });
                                    setEditOriginals({
                                      name: r.name,
                                      attendance: r.attendance,
                                      guests: r.guests,
                                      phone: r.phone ?? "",
                                      generation: r.generation ?? "",
                                      message: r.message ?? "",
                                    });
                                    setEditRsvp({
                                      name: r.name,
                                      attendance: r.attendance,
                                      guests: r.guests,
                                      phone: r.phone ?? "",
                                      generation: r.generation ?? "",
                                      message: r.message ?? "",
                                      checkedInAt: r.checkedInAt ? toLocalInput(r.checkedInAt) : "",
                                      checkedOutAt: r.checkedOutAt ? toLocalInput(r.checkedOutAt) : "",
                                    });
                                  }}
                                >
                                  {rsvpT("edit")}
                                </Button>
                                <ConfirmDeleteButton
                                  label={t("delete")}
                                  confirmLabel={t("confirmDelete")}
                                  onConfirm={async () => {
                                    try {
                                      await deleteRsvp({ id: r._id });
                                      toast.success(t("saved"));
                                    } catch (e) {
                                      toast.error(e instanceof Error ? e.message : "Failed");
                                    }
                                  }}
                                />
                              </span>
                            </div>
                            {r.message ? <p className="text-muted-foreground">{r.message}</p> : null}
                            {editingRsvpId === r._id && editRsvp ? (
                              <form
                                className="grid gap-2 border-t pt-2 sm:grid-cols-2"
                                onSubmit={async (e) => {
                                  e.preventDefault();
                                  try {
                                    await updateRsvp({
                                      id: r._id,
                                      // Diff-send: only fields the admin
                                      // actually changed are patched, so
                                      // concurrent door/admin edits to
                                      // other fields survive this save.
                                      ...(editOriginals && editRsvp.name !== editOriginals.name
                                        ? { name: editRsvp.name }
                                        : {}),
                                      ...(editOriginals && editRsvp.attendance !== editOriginals.attendance
                                        ? { attendance: editRsvp.attendance }
                                        : {}),
                                      ...(editOriginals && editRsvp.guests !== editOriginals.guests
                                        ? { guests: editRsvp.guests }
                                        : {}),
                                      ...(editOriginals && editRsvp.phone !== editOriginals.phone
                                        ? { phone: editRsvp.phone }
                                        : {}),
                                      ...(editOriginals && editRsvp.generation !== editOriginals.generation
                                        ? { generation: editRsvp.generation }
                                        : {}),
                                      ...(editOriginals && editRsvp.message !== editOriginals.message
                                        ? { message: editRsvp.message }
                                        : {}),
                                      // Only send stamps the admin actually
                                      // changed, so a door check-in made
                                      // while this form is open survives.
                                      checkedInAt:
                                        editRsvp.checkedInAt !== editStampOriginals.checkedInAt
                                          ? editRsvp.checkedInAt
                                            ? new Date(editRsvp.checkedInAt).getTime()
                                            : null
                                          : undefined,
                                      checkedOutAt:
                                        editRsvp.checkedOutAt !== editStampOriginals.checkedOutAt
                                          ? editRsvp.checkedOutAt
                                            ? new Date(editRsvp.checkedOutAt).getTime()
                                            : null
                                          : undefined,
                                    });
                                    setEditingRsvpId(null);
                                    setEditRsvp(null);
                                    toast.success(t("saved"));
                                  } catch (err) {
                                    toast.error(err instanceof Error ? err.message : "Failed");
                                  }
                                }}
                              >
                                <div className="space-y-1">
                                  <Label htmlFor={`rsvp-edit-name-${r._id}`}>{rsvpT("name")}</Label>
                                  <Input id={`rsvp-edit-name-${r._id}`} value={editRsvp.name} onChange={(e) => setEditRsvp({ ...editRsvp, name: e.target.value })} />
                                </div>
                                <div className="space-y-1">
                                  <Label>{rsvpT("attendance")}</Label>
                                  <Select value={editRsvp.attendance} onValueChange={(v) => setEditRsvp({ ...editRsvp, attendance: v as "yes" | "maybe" | "no" })}>
                                    <SelectTrigger aria-label={rsvpT("attendance")}><SelectValue /></SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="yes">{rsvpT("yes")}</SelectItem>
                                      <SelectItem value="maybe">{rsvpT("maybe")}</SelectItem>
                                      <SelectItem value="no">{rsvpT("no")}</SelectItem>
                                    </SelectContent>
                                  </Select>
                                </div>
                                <div className="space-y-1">
                                  <Label htmlFor={`rsvp-edit-guests-${r._id}`}>{rsvpT("guests")}</Label>
                                  <Input id={`rsvp-edit-guests-${r._id}`} type="number" min={1} max={10} value={editRsvp.guests} onChange={(e) => setEditRsvp({ ...editRsvp, guests: Number(e.target.value) })} />
                                </div>
                                <div className="space-y-1">
                                  <Label htmlFor={`rsvp-edit-phone-${r._id}`}>{rsvpT("phone")}</Label>
                                  <Input id={`rsvp-edit-phone-${r._id}`} type="tel" value={editRsvp.phone} onChange={(e) => setEditRsvp({ ...editRsvp, phone: e.target.value })} />
                                </div>
                                <div className="space-y-1">
                                  <Label htmlFor={`rsvp-edit-gen-${r._id}`}>{rsvpT("generation")}</Label>
                                  <Input id={`rsvp-edit-gen-${r._id}`} value={editRsvp.generation} onChange={(e) => setEditRsvp({ ...editRsvp, generation: e.target.value })} />
                                </div>
                                <div className="space-y-1">
                                  <Label htmlFor={`rsvp-edit-msg-${r._id}`}>{rsvpT("message")}</Label>
                                  <Input id={`rsvp-edit-msg-${r._id}`} value={editRsvp.message} onChange={(e) => setEditRsvp({ ...editRsvp, message: e.target.value })} />
                                </div>
                                <div className="space-y-1">
                                  <Label htmlFor={`rsvp-edit-in-${r._id}`}>{rsvpT("checkedInAt")}</Label>
                                  <Input id={`rsvp-edit-in-${r._id}`} type="datetime-local" value={editRsvp.checkedInAt} onChange={(e) => setEditRsvp({ ...editRsvp, checkedInAt: e.target.value })} />
                                </div>
                                <div className="space-y-1">
                                  <Label htmlFor={`rsvp-edit-out-${r._id}`}>{rsvpT("checkedOutAt")}</Label>
                                  <Input id={`rsvp-edit-out-${r._id}`} type="datetime-local" value={editRsvp.checkedOutAt} onChange={(e) => setEditRsvp({ ...editRsvp, checkedOutAt: e.target.value })} />
                                </div>
                                <div className="flex gap-2 sm:col-span-2">
                                  <Button type="submit" size="sm">{rsvpT("saveRsvp")}</Button>
                                  <Button type="button" size="sm" variant="outline" onClick={() => { setEditingRsvpId(null); setEditRsvp(null); }}>
                                    {t("cancel")}
                                  </Button>
                                </div>
                              </form>
                            ) : null}
                          </li>
                        ))}
                      </ul>

                    </>
                  )}
                                      <form
                        className="grid gap-2 border-t pt-3 sm:grid-cols-2"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (!selectedId || selectedId === "new") return;
                          try {
                            await createRsvp({
                              eventId: selectedId,
                              name: rsvpName,
                              attendance: rsvpAttendance,
                              guests: rsvpGuests,
                              phone: rsvpPhone.trim() || undefined,
                              generation: rsvpGeneration.trim() || undefined,
                              message: rsvpMessage.trim() || undefined,
                            });
                            setRsvpName("");
                            setRsvpPhone("");
                            setRsvpGeneration("");
                            setRsvpMessage("");
                            setRsvpGuests(1);
                            toast.success(t("saved"));
                          } catch (err) {
                            toast.error(err instanceof Error ? err.message : "Failed");
                          }
                        }}
                      >
                        <p className="font-medium sm:col-span-2">{rsvpT("addRsvp")}</p>
                        <div className="space-y-1">
                          <Label htmlFor="rsvp-add-name">{rsvpT("name")}</Label>
                          <Input id="rsvp-add-name" required value={rsvpName} onChange={(e) => setRsvpName(e.target.value)} />
                        </div>
                        <div className="space-y-1">
                          <Label>{rsvpT("attendance")}</Label>
                          <Select value={rsvpAttendance} onValueChange={(v) => setRsvpAttendanceSel(v as "yes" | "maybe" | "no")}>
                            <SelectTrigger aria-label={rsvpT("attendance")}><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="yes">{rsvpT("yes")}</SelectItem>
                              <SelectItem value="maybe">{rsvpT("maybe")}</SelectItem>
                              <SelectItem value="no">{rsvpT("no")}</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="rsvp-add-guests">{rsvpT("guests")}</Label>
                          <Input id="rsvp-add-guests" type="number" min={1} max={10} value={rsvpGuests} onChange={(e) => setRsvpGuests(Number(e.target.value))} />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="rsvp-add-phone">{rsvpT("phone")}</Label>
                          <Input id="rsvp-add-phone" type="tel" value={rsvpPhone} onChange={(e) => setRsvpPhone(e.target.value)} />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="rsvp-add-gen">{rsvpT("generation")}</Label>
                          <Input id="rsvp-add-gen" value={rsvpGeneration} onChange={(e) => setRsvpGeneration(e.target.value)} />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="rsvp-add-msg">{rsvpT("message")}</Label>
                          <Textarea id="rsvp-add-msg" rows={2} value={rsvpMessage} onChange={(e) => setRsvpMessage(e.target.value)} />
                        </div>
                        <Button type="submit" size="sm" className="sm:col-span-2 sm:w-fit">
                          {rsvpT("addRsvp")}
                        </Button>
                      </form>
                      <div className="space-y-2 border-t pt-3">
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button" variant="outline" size="sm"
                            onClick={() => (scanOpen ? stopRsvpScan() : void startRsvpScan())}
                          >
                            <ScanLine className="mr-1 size-4" /> {t("scanRsvpTicket")}
                          </Button>
                          <Button
                            type="button" variant="outline" size="sm"
                            onClick={() => scanPhotoRef.current?.click()}
                          >
                            {t("scanRsvpTicket")}
                          </Button>
                          <input
                            ref={scanPhotoRef}
                            type="file"
                            accept="image/*"
                            capture="environment"
                            className="sr-only"
                            aria-label={t("scanRsvpTicket")}
                            onChange={(e) => {
                              void onRsvpPhoto(e.target.files?.[0]);
                              e.target.value = "";
                            }}
                          />
                        </div>
                        {scanOpen ? (
                          <video ref={scanVideoRef} className="w-full rounded-lg bg-black" muted playsInline />
                        ) : null}
                        {ticketText ? (
                          scannedRsvp === undefined ? (
                            <p className="text-sm text-muted-foreground">{t("loading")}</p>
                          ) : scannedRsvp === null ? (
                            <p role="alert" className="text-sm text-destructive">
                              {rsvpT("notFoundTicket")}
                            </p>
                          ) : scannedRsvp.eventId !== selectedId ? (
                            <p role="alert" className="text-sm text-destructive">
                              {rsvpT("wrongEventTicket")}
                            </p>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2">
                              <span className="font-medium">{scannedRsvp.name}</span>
                              <Badge variant="secondary">{rsvpT(scannedRsvp.attendance)}</Badge>
                              <span className="text-muted-foreground">
                                {rsvpT("guests")}: {scannedRsvp.guests}
                              </span>
                              {scannedRsvp.phone ? (
                                <span className="text-muted-foreground">{scannedRsvp.phone}</span>
                              ) : null}
                              <span className="ml-auto flex gap-1">
                                <Button
                                  type="button" variant="outline" size="sm"
                                  disabled={Boolean(scannedRsvp.checkedInAt)}
                                  onClick={async () => {
                                    try {
                                      await setRsvpAttendance({ id: scannedRsvp._id, checkedIn: true });
                                    } catch (e) {
                                      toast.error(e instanceof Error ? e.message : "Failed");
                                    }
                                  }}
                                >
                                  {rsvpT("checkIn")}
                                </Button>
                                <Button
                                  type="button" variant="outline" size="sm"
                                  disabled={!scannedRsvp.checkedInAt || Boolean(scannedRsvp.checkedOutAt)}
                                  onClick={async () => {
                                    try {
                                      await setRsvpAttendance({ id: scannedRsvp._id, checkedOut: true });
                                    } catch (e) {
                                      toast.error(e instanceof Error ? e.message : "Failed");
                                    }
                                  }}
                                >
                                  {rsvpT("checkOut")}
                                </Button>
                              </span>
                            </div>
                          )
                        ) : null}
                      </div>
                </CardContent>
              </Card>
            ) : null}
          </div>
        ) : (
          <Card>
            <CardHeader><CardTitle>{t("events")}</CardTitle></CardHeader>
            <CardContent className="text-sm text-muted-foreground">{t("noEvents")}</CardContent>
          </Card>
        )}
      </div>
    </main>
  );
}
