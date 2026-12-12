"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import { useMediaUpload } from "@/features/dashboard/useMediaUpload";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { ConfirmDeleteButton } from "@/features/dashboard/fields";
import { Upload, Trash2, FileText } from "lucide-react";

export function MediaDashboard() {
  const t = useTranslations("Admin");
  const common = useTranslations("Common");
  const [search, setSearch] = useState("");
  const assets = useQuery(api.media.listAssets, { search: search.trim() || undefined });
  const unused = useQuery(api.media.listUnusedStorage);
  const remove = useMutation(api.media.deleteAsset);
  const deleteUnused = useMutation(api.media.deleteUnusedStorage);
  const { upload } = useMediaUpload();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function onFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setBusy(true);
    try {
      for (const file of Array.from(files)) {
        await upload(file);
      }
      toast.success(t("saved"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{t("media")}</h1>
        <div className="flex items-center gap-2">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("searchMedia")}
            aria-label={common("search")}
            className="w-56"
          />
          <input
            ref={inputRef}
            type="file"
            accept="image/*,application/pdf"
            multiple
            className="hidden"
            onChange={(e) => void onFiles(e.target.files)}
          />
          <ConfirmDeleteButton
            label={t("deleteUnusedFiles")}
            confirmLabel={t("deleteUnusedConfirm", { count: unused?.count ?? 0 })}
            disabled={unused === undefined || unused.count === 0}
            onConfirm={async () => {
              try {
                await deleteUnused({});
                toast.success(t("saved"));
              } catch (e) {
                toast.error(e instanceof Error ? e.message : "Failed");
              }
            }}
          />
          <Button disabled={busy} onClick={() => inputRef.current?.click()}>
            <Upload className="mr-1 size-4" /> {t("upload")}
          </Button>
        </div>
      </div>
      {assets === undefined ? (
        <p className="text-sm text-muted-foreground">{t("loading")}</p>
      ) : assets.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("noMedia")}</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {assets.map((a) => (
            <Card key={a._id} className="overflow-hidden">
              {a.mimeType.startsWith("image/") && a.url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={a.url} alt={a.alt ?? a.name} title={a.alt ?? undefined} className="aspect-[4/3] w-full object-cover" />
              ) : a.url ? (
                <a
                  href={a.url}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={a.name}
                  className="flex aspect-[4/3] items-center justify-center bg-muted"
                >
                  <FileText className="size-10 text-muted-foreground" />
                </a>
              ) : (
                <div className="flex aspect-[4/3] items-center justify-center bg-muted">
                  <FileText className="size-10 text-muted-foreground" />
                </div>
              )}
              <CardContent className="space-y-2 pt-3">
                <p className="line-clamp-1 text-xs" title={a.alt ?? a.name}>{a.name}</p>
                {a.alt ? <p className="line-clamp-1 text-[11px] text-muted-foreground">{a.alt}</p> : null}
                <p className="text-[11px] text-muted-foreground">
                  {a.mimeType} · {(a.size / 1024).toFixed(0)} KB
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-destructive"
                  onClick={async () => {
                    if (!window.confirm(t("confirmDelete"))) return;
                    try {
                      await remove({ id: a._id });
                    } catch (e) {
                      toast.error(e instanceof Error ? e.message : "Failed");
                    }
                  }}
                >
                  <Trash2 className="mr-1 size-4" /> {t("delete")}
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </main>
  );
}
