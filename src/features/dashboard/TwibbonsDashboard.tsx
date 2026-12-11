"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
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
import { Plus, Trash2 } from "lucide-react";

type FieldRow = { key: string; label: string; placeholder: string };
type Tr = { slug: string; name: string; captionTemplate: string; fields: FieldRow[] };
const emptyTr = (): Tr => ({ slug: "", name: "", captionTemplate: "", fields: [] });

export function TwibbonsDashboard() {
  const t = useTranslations("Admin");
  const twibbons = useQuery(api.content.twibbons.listAdmin);
  const upsert = useMutation(api.content.twibbons.upsert);
  const remove = useMutation(api.content.twibbons.remove);

  const [selectedId, setSelectedId] = useState<Id<"twibbons"> | "new" | null>(null);
  const [tab, setTab] = useState<"id" | "en">("id");
  const [frameStorageId, setFrameStorageId] = useState<Id<"_storage"> | undefined>(undefined);
  const [published, setPublished] = useState(true);
  const [sortOrder, setSortOrder] = useState("1");
  const [trId, setTrId] = useState<Tr>(emptyTr());
  const [trEn, setTrEn] = useState<Tr>(emptyTr());

  const selected = twibbons?.find((x) => x._id === selectedId);

  // React-docs pattern: adjust form state during render on selection change.
  const [prevSelectedId, setPrevSelectedId] = useState<typeof selectedId>(null);
  if (selectedId !== prevSelectedId) {
    setPrevSelectedId(selectedId);
    if (selectedId === "new") {
      setFrameStorageId(undefined); setPublished(true); setSortOrder("1");
      setTrId(emptyTr()); setTrEn(emptyTr());
      return;
    }
    else if (selected) {
      setFrameStorageId(selected.frameStorageId);
    setPublished(selected.published);
    setSortOrder(String(selected.sortOrder));
    const toTr = (r: (typeof selected.translations)[number] | undefined): Tr =>
      r ? { slug: r.slug, name: r.name, captionTemplate: r.captionTemplate, fields: r.fields } : emptyTr();
    setTrId(toTr(selected.translations.find((r) => r.locale === "id")));
    setTrEn(toTr(selected.translations.find((r) => r.locale === "en")));
    }
  }

  if (twibbons === undefined) return <p className="p-6 text-sm text-muted-foreground">{t("loading")}</p>;
  const tr = tab === "id" ? trId : trEn;
  const setTr = tab === "id" ? setTrId : setTrEn;

  async function save() {
    if (!frameStorageId) {
      toast.error("Frame image is required");
      return;
    }
    try {
      const translations: Array<{
        locale: "id" | "en"; slug?: string; name: string; captionTemplate: string;
        fields: Array<{ key: string; label: string; placeholder: string }>;
      }> = [
        { locale: "id", slug: trId.slug || undefined, name: trId.name, captionTemplate: trId.captionTemplate, fields: trId.fields },
      ];
      if (trEn.name.trim()) {
        translations.push({ locale: "en", slug: trEn.slug || undefined, name: trEn.name, captionTemplate: trEn.captionTemplate, fields: trEn.fields });
      }
      const id = await upsert({
        id: selectedId === "new" ? undefined : (selectedId ?? undefined),
        base: { frameStorageId, published, sortOrder: Number(sortOrder) || 0 },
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
        <h1 className="text-2xl font-bold">{t("twibbons")}</h1>
        <Button size="sm" onClick={() => setSelectedId("new")}>
          <Plus className="mr-1 size-4" /> {t("newItem")}
        </Button>
      </div>
      <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
        <div className="space-y-2">
          {twibbons.map((tw) => {
            const name = tw.translations.find((r) => r.locale === "id")?.name ?? tw._id;
            return (
              <button
                key={tw._id}
                onClick={() => setSelectedId(tw._id)}
                className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-sm ${selectedId === tw._id ? "border-navy-600 bg-navy-50 dark:bg-navy-900/40" : "hover:bg-muted"}`}
              >
                <span className="line-clamp-1">{name}</span>
                <Badge variant={tw.published ? "default" : "secondary"}>{tw.published ? t("published") : t("draft")}</Badge>
              </button>
            );
          })}
        </div>
        {selectedId !== null ? (
          <div className="space-y-4">
            <FormSection title={t("content")}>
              <LocaleTabsList value={tab} onValueChange={(v) => setTab(v as "id" | "en")} />
              <TextField id="tw-name" label={t("name")} value={tr.name} onChange={(v) => setTr({ ...tr, name: v })} />
              <TextField id="tw-slug" label={`${t("slug")} (optional)`} value={tr.slug} onChange={(v) => setTr({ ...tr, slug: v })} />
              <TextareaField id="tw-caption" label={t("captionTemplate")} value={tr.captionTemplate} onChange={(v) => setTr({ ...tr, captionTemplate: v })} />
              <div className="space-y-3">
                <p className="text-sm font-medium">{t("fields")}</p>
                {tr.fields.map((f, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <InputFieldPlaceholder
                      value={f.key}
                      onChange={(v) => setTr({ ...tr, fields: tr.fields.map((x, j) => j === i ? { ...x, key: v } : x) })}
                      placeholder={t("fieldKey")}
                    />
                    <InputFieldPlaceholder
                      value={f.label}
                      onChange={(v) => setTr({ ...tr, fields: tr.fields.map((x, j) => j === i ? { ...x, label: v } : x) })}
                      placeholder={t("fieldLabel")}
                    />
                    <InputFieldPlaceholder
                      value={f.placeholder}
                      onChange={(v) => setTr({ ...tr, fields: tr.fields.map((x, j) => j === i ? { ...x, placeholder: v } : x) })}
                      placeholder={t("fieldPlaceholder")}
                    />
                    <Button
                      type="button" variant="ghost" size="icon"
                      onClick={() => setTr({ ...tr, fields: tr.fields.filter((_, j) => j !== i) })}
                      aria-label={t("delete")}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                ))}
                <Button
                  type="button" variant="outline" size="sm"
                  onClick={() => setTr({ ...tr, fields: [...tr.fields, { key: "", label: "", placeholder: "" }] })}
                >
                  <Plus className="mr-1 size-4" /> {t("fields")}
                </Button>
              </div>
            </FormSection>
            <FormSection title={t("status")}>
              <ImageUploadField id="tw-frame" label={t("frame")} storageId={frameStorageId} onChange={setFrameStorageId} />
              <TextField id="tw-sort" label={t("sortOrder")} type="number" value={sortOrder} onChange={setSortOrder} />
              <SwitchField id="tw-pub" label={t("published")} checked={published} onCheckedChange={setPublished} />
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
                  }}
                />
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </main>
  );
}

import { Input } from "@/components/ui/input";
function InputFieldPlaceholder({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <Input value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className="flex-1" />
  );
}
