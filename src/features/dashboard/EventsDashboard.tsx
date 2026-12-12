"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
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
import { Plus } from "lucide-react";

type Tr = { slug: string; title: string; description: string; contentMarkdown: string };
const emptyTr = (): Tr => ({ slug: "", title: "", description: "", contentMarkdown: "" });

function toLocalInput(ts: number) {
  const d = new Date(ts - new Date(ts).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
}

export function EventsDashboard() {
  const t = useTranslations("Admin");
  const rsvpT = useTranslations("Rsvp");
  const events = useQuery(api.content.events.listAdmin);
  const allForms = useQuery(api.forms.forms.listForms);
  const upsert = useMutation(api.content.events.upsert);
  const remove = useMutation(api.content.events.remove);

  const [selectedId, setSelectedId] = useState<Id<"events"> | "new" | null>(null);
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
    selectedId && selectedId !== "new" ? { eventId: selectedId } : "skip",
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
                        const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
                        const csv = "\uFEFF" + [
                          ["name", "attendance", "guests", "phone", "message", "createdAt"].map(esc).join(","),
                          ...rsvps.map((r) =>
                            [r.name, r.attendance, String(r.guests), r.phone ?? "", r.message ?? "", new Date(r.createdAt).toISOString()].map(esc).join(","),
                          ),
                        ].join("\n");
                        const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = "rsvps.csv";
                        a.click();
                        URL.revokeObjectURL(url);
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
                      <ul className="space-y-1 text-sm">
                        {rsvps.map((r) => (
                          <li key={r._id} className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2">
                            <span className="font-medium">{r.name}</span>
                            <Badge variant="secondary">{rsvpT(r.attendance)}</Badge>
                            <span className="text-muted-foreground">
                              {rsvpT("guests")}: {r.guests}
                            </span>
                            {r.phone ? <span className="text-muted-foreground">{r.phone}</span> : null}
                            {r.message ? <span className="text-muted-foreground">{r.message}</span> : null}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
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
