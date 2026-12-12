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
import { Plus } from "lucide-react";

type Tr = { slug: string; title: string; excerpt: string; contentMarkdown: string };
const emptyTr = (): Tr => ({ slug: "", title: "", excerpt: "", contentMarkdown: "" });

export function BlogDashboard() {
  const t = useTranslations("Admin");
  const posts = useQuery(api.content.posts.listAdmin);
  const upsert = useMutation(api.content.posts.upsert);
  const remove = useMutation(api.content.posts.remove);

  const [selectedId, setSelectedId] = useState<Id<"posts"> | "new" | null>(null);
  const [tab, setTab] = useState<"id" | "en">("id");
  const [category, setCategory] = useState("");
  const [authorName, setAuthorName] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [isPublished, setIsPublished] = useState(false);
  const [publishedAtLocal, setPublishedAtLocal] = useState("");
  const [coverStorageId, setCoverStorageId] = useState<Id<"_storage"> | undefined>(undefined);
  const [trId, setTrId] = useState<Tr>(emptyTr());
  const [trEn, setTrEn] = useState<Tr>(emptyTr());

  const selected = posts?.find((p) => p._id === selectedId);

  // React-docs pattern: adjust form state during render on selection change.
  const [prevSelectedId, setPrevSelectedId] = useState<typeof selectedId>(null);
  if (selectedId !== prevSelectedId) {
    setPrevSelectedId(selectedId);
    if (selectedId === "new") {
      setCategory(""); setAuthorName(""); setTagsText(""); setIsPublished(false); setPublishedAtLocal("");
      setCoverStorageId(undefined); setTrId(emptyTr()); setTrEn(emptyTr());
      return;
    }
    else if (selected) {
      setCategory(selected.category);
    setAuthorName(selected.authorName);
    setTagsText(selected.tags.join(", "));
    setIsPublished(selected.publishedAt !== undefined);
    setPublishedAtLocal(
      selected.publishedAt
        ? new Date(selected.publishedAt - new Date(selected.publishedAt).getTimezoneOffset() * 60_000).toISOString().slice(0, 19)
        : "",
    );
    setCoverStorageId(selected.coverStorageId);
    const a = selected.translations.find((r) => r.locale === "id");
    const b = selected.translations.find((r) => r.locale === "en");
    setTrId(a ? { slug: a.slug, title: a.title, excerpt: a.excerpt, contentMarkdown: a.contentMarkdown } : emptyTr());
    setTrEn(b ? { slug: b.slug, title: b.title, excerpt: b.excerpt, contentMarkdown: b.contentMarkdown } : emptyTr());
    }
  }

  if (posts === undefined) return <p className="p-6 text-sm text-muted-foreground">{t("loading")}</p>;
  const tr = tab === "id" ? trId : trEn;
  const setTr = tab === "id" ? setTrId : setTrEn;

  async function save() {
    try {
      const translations: Array<{
        locale: "id" | "en"; slug?: string; title: string; excerpt: string; contentMarkdown: string;
      }> = [
        { locale: "id", slug: trId.slug || undefined, title: trId.title, excerpt: trId.excerpt, contentMarkdown: trId.contentMarkdown },
      ];
      if (trEn.title.trim() || trEn.excerpt.trim()) {
        translations.push({ locale: "en", slug: trEn.slug || undefined, title: trEn.title, excerpt: trEn.excerpt, contentMarkdown: trEn.contentMarkdown });
      }
      const id = await upsert({
        id: selectedId === "new" ? undefined : (selectedId ?? undefined),
        base: {
          category: category || "Umum",
          authorName: authorName || "OSIS",
          coverStorageId,
          publishedAt: isPublished
            ? publishedAtLocal
              ? new Date(publishedAtLocal).getTime()
              : (selected?.publishedAt ?? Date.now())
            : undefined,
          tags: tagsText.split(",").map((s) => s.trim()).filter(Boolean),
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
        <h1 className="text-2xl font-bold">{t("blog")}</h1>
        <Button size="sm" onClick={() => setSelectedId("new")}>
          <Plus className="mr-1 size-4" /> {t("newItem")}
        </Button>
      </div>
      <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
        <div className="space-y-2">
          {posts.map((p) => {
            const title = p.translations.find((r) => r.locale === "id")?.title ?? p._id;
            return (
              <button
                key={p._id}
                onClick={() => setSelectedId(p._id)}
                className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-sm ${selectedId === p._id ? "border-navy-600 bg-navy-50 dark:bg-navy-900/40" : "hover:bg-muted"}`}
              >
                <span className="line-clamp-1">{title}</span>
                <Badge variant={p.publishedAt ? "default" : "secondary"}>
                  {p.publishedAt ? t("published") : t("draft")}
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
              <TextField id="blog-title" label={t("title")} value={tr.title} onChange={(v) => setTr({ ...tr, title: v })} />
              <TextField id="blog-slug" label={`${t("slug")} (optional)`} value={tr.slug} onChange={(v) => setTr({ ...tr, slug: v })} />
              <TextareaField id="blog-excerpt" label={t("excerpt")} value={tr.excerpt} onChange={(v) => setTr({ ...tr, excerpt: v })} />
              <TextareaField id="blog-content" label={t("content")} value={tr.contentMarkdown} onChange={(v) => setTr({ ...tr, contentMarkdown: v })} rows={12} />
            </FormSection>
            <FormSection title={t("status")}>
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField id="blog-cat" label={t("category")} value={category} onChange={setCategory} />
                <TextField id="blog-author" label={t("author")} value={authorName} onChange={setAuthorName} />
                <TextField id="blog-tags" label={t("tags")} value={tagsText} onChange={setTagsText} />
              </div>
              <ImageUploadField id="blog-cover" label={t("image")} storageId={coverStorageId} onChange={setCoverStorageId} />
              <SwitchField id="blog-pub" label={t("published")} checked={isPublished} onCheckedChange={setIsPublished} />
              {isPublished ? (
                <TextField id="blog-pub-date" label={t("publishedAt")} type="datetime-local" value={publishedAtLocal} onChange={setPublishedAtLocal} />
              ) : null}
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
