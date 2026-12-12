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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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

type Tr = {
  slug: string;
  name: string;
  tagline: string;
  description: string;
  content: string;
  membersNote: string;
  activitiesText: string;
};
const emptyTr = (): Tr => ({
  slug: "", name: "", tagline: "", description: "", content: "", membersNote: "", activitiesText: "",
});

export function OrganizationsDashboard() {
  const t = useTranslations("Admin");
  const orgs = useQuery(api.content.organizations.listAdmin);
  const upsert = useMutation(api.content.organizations.upsert);
  const remove = useMutation(api.content.organizations.remove);

  const [selectedId, setSelectedId] = useState<Id<"organizations"> | "new" | null>(null);
  const [tab, setTab] = useState<"id" | "en">("id");
  const [kind, setKind] = useState<"club" | "community">("club");
  const [published, setPublished] = useState(true);
  const [category, setCategory] = useState("");
  const [memberCount, setMemberCount] = useState("");
  const [sortOrder, setSortOrder] = useState("1");
  const [socialsText, setSocialsText] = useState("");
  const [imageStorageId, setImageStorageId] = useState<Id<"_storage"> | undefined>(undefined);
  const [logoStorageId, setLogoStorageId] = useState<Id<"_storage"> | undefined>(undefined);
  const [trId, setTrId] = useState<Tr>(emptyTr());
  const [trEn, setTrEn] = useState<Tr>(emptyTr());

  const selected = orgs?.find((o) => o._id === selectedId);

  // React-docs pattern: adjust form state during render on selection change.
  const [prevSelectedId, setPrevSelectedId] = useState<typeof selectedId>(null);
  if (selectedId !== prevSelectedId) {
    setPrevSelectedId(selectedId);
    if (selectedId === "new") {
      setKind("club"); setPublished(true); setSortOrder("1"); setSocialsText("");
      setCategory(""); setMemberCount("");
      setImageStorageId(undefined); setLogoStorageId(undefined);
      setTrId(emptyTr()); setTrEn(emptyTr());
      return;
    }
    else if (selected) {
      setKind(selected.kind);
    setPublished(selected.published);
    setCategory(selected.category ?? "");
    setMemberCount(selected.memberCount !== undefined ? String(selected.memberCount) : "");
    setSortOrder(String(selected.sortOrder));
    setSocialsText(selected.socials.map((s) => `${s.label}|${s.url}`).join("\n"));
    setImageStorageId(selected.imageStorageId);
    setLogoStorageId(selected.logoStorageId);
    const toTr = (r: (typeof selected.translations)[number] | undefined): Tr =>
      r
        ? { slug: r.slug, name: r.name, tagline: r.tagline ?? "", description: r.description, content: r.content ?? "", membersNote: r.membersNote ?? "", activitiesText: r.activities.join("\n") }
        : emptyTr();
    setTrId(toTr(selected.translations.find((r) => r.locale === "id")));
    setTrEn(toTr(selected.translations.find((r) => r.locale === "en")));
    }
  }

  if (orgs === undefined) return <p className="p-6 text-sm text-muted-foreground">{t("loading")}</p>;
  const tr = tab === "id" ? trId : trEn;
  const setTr = tab === "id" ? setTrId : setTrEn;

  function parseSocials(): Array<{ label: string; url: string }> {
    const out: Array<{ label: string; url: string }> = [];
    for (const line of socialsText.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const [rawLabel, rawUrl] = trimmed.split("|").map((s) => s?.trim() ?? "");
      const url = rawUrl || rawLabel || "";
      if (!url) continue;
      out.push({ label: rawLabel || url, url });
    }
    return out;
  }

  async function save() {
    try {
      const toPayload = (value: Tr, locale: "id" | "en") => ({
        locale,
        slug: value.slug || undefined,
        name: value.name,
        tagline: value.tagline || undefined,
        description: value.description,
        content: value.content || undefined,
        membersNote: value.membersNote || undefined,
        activities: value.activitiesText.split("\n").map((s) => s.trim()).filter(Boolean),
      });
      const translations = [toPayload(trId, "id")];
      if (trEn.name.trim() || trEn.description.trim()) translations.push(toPayload(trEn, "en"));
      const id = await upsert({
        id: selectedId === "new" ? undefined : (selectedId ?? undefined),
        base: {
          kind,
          imageStorageId,
          logoStorageId,
          socials: parseSocials(),
          published,
          sortOrder: Number(sortOrder) || 0,
          category: category.trim() || undefined,
          memberCount: memberCount.trim() === "" ? undefined : Number(memberCount) || undefined,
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
        <h1 className="text-2xl font-bold">{t("organizations")}</h1>
        <Button size="sm" onClick={() => setSelectedId("new")}>
          <Plus className="mr-1 size-4" /> {t("newItem")}
        </Button>
      </div>
      <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
        <div className="space-y-2">
          {orgs.map((o) => {
            const name = o.translations.find((r) => r.locale === "id")?.name ?? o._id;
            return (
              <button
                key={o._id}
                onClick={() => setSelectedId(o._id)}
                className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-sm ${selectedId === o._id ? "border-navy-600 bg-navy-50 dark:bg-navy-900/40" : "hover:bg-muted"}`}
              >
                <span className="line-clamp-1">{name}</span>
                <Badge variant={o.published ? "default" : "secondary"}>
                  {o.kind === "club" ? t("club") : t("community")}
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
              <TextField id="org-name" label={t("name")} value={tr.name} onChange={(v) => setTr({ ...tr, name: v })} />
              <TextField id="org-slug" label={`${t("slug")} (optional)`} value={tr.slug} onChange={(v) => setTr({ ...tr, slug: v })} />
              <TextField id="org-tag" label={t("tagline")} value={tr.tagline} onChange={(v) => setTr({ ...tr, tagline: v })} />
              <TextareaField id="org-desc" label={t("description")} value={tr.description} onChange={(v) => setTr({ ...tr, description: v })} />
              <TextareaField id="org-content" label={t("content")} value={tr.content} onChange={(v) => setTr({ ...tr, content: v })} rows={6} />
              <TextField id="org-members-note" label={t("membersNote")} value={tr.membersNote} onChange={(v) => setTr({ ...tr, membersNote: v })} />
              <TextareaField id="org-activities" label={t("activities")} value={tr.activitiesText} onChange={(v) => setTr({ ...tr, activitiesText: v })} />
            </FormSection>
            <FormSection title={t("status")}>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <label className="text-sm font-medium">{t("kind")}</label>
                  <Select value={kind} onValueChange={(v) => setKind(v as "club" | "community")}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="club">{t("club")}</SelectItem>
                      <SelectItem value="community">{t("community")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <TextField id="org-sort" label={t("sortOrder")} type="number" value={sortOrder} onChange={setSortOrder} />
              <TextField id="org-category" label={t("category")} value={category} onChange={setCategory} />
              <TextField id="org-member-count" label={t("memberCount")} type="number" value={memberCount} onChange={setMemberCount} />
              </div>
              <TextareaField id="org-socials" label={t("socials")} value={socialsText} onChange={setSocialsText} rows={3} />
              <ImageUploadField id="org-image" label={t("image")} storageId={imageStorageId} onChange={setImageStorageId} />
              <ImageUploadField id="org-logo" label={t("logo")} storageId={logoStorageId} onChange={setLogoStorageId} />
              <SwitchField id="org-pub" label={t("published")} checked={published} onCheckedChange={setPublished} />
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
