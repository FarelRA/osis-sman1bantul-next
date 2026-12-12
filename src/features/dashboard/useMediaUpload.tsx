"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ImageIcon, X } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslations } from "next-intl";

/** Upload helper: compress images client-side, POST to Convex storage, register in media library. */
export function useMediaUpload() {
  const generateUploadUrl = useMutation(api.media.generateUploadUrl);
  const registerAsset = useMutation(api.media.registerAsset);

  async function upload(file: File): Promise<Id<"_storage">> {
    let toUpload: File | Blob = file;
    if (file.type.startsWith("image/")) {
      const imageCompression = (await import("browser-image-compression")).default;
      toUpload = await imageCompression(file, {
        maxSizeMB: 1,
        maxWidthOrHeight: 1920,
        useWebWorker: true,
      });
    }
    const url = await generateUploadUrl({});
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": toUpload.type || file.type },
      body: toUpload,
    });
    if (!res.ok) throw new Error(`Upload failed (${res.status})`);
    const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
    await registerAsset({
      storageId,
      name: file.name,
    });
    return storageId;
  }

  return { upload };
}

export function ImageUploadField({
  id,
  label,
  storageId,
  onChange,
}: {
  id: string;
  label: string;
  storageId: Id<"_storage"> | undefined;
  onChange: (storageId: Id<"_storage"> | undefined) => void;
}) {
  const t = useTranslations("Admin");
  const { upload } = useMediaUpload();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState("");
  const me = useQuery(api.users.getMe);
  const canPickFromLibrary = me?.role === "site_admin";
  const library = useQuery(
    api.media.listAssets,
    pickerOpen && canPickFromLibrary
      ? { search: pickerSearch.trim() || undefined }
      : "skip",
  );
  const url = useQuery(
    api.media.getUrl,
    storageId ? { storageId } : "skip",
  );

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept="image/*,application/pdf"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          setUploadError(null);
          try {
            const sid = await upload(file);
            onChange(sid);
          } catch (err) {
            setUploadError(err instanceof Error ? err.message : t("uploadFailed"));
          }
          e.target.value = "";
        }}
      />
      <div className="flex items-center gap-3">
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt="" className="size-16 rounded-lg object-cover" />
        ) : (
          <div className="flex size-16 items-center justify-center rounded-lg bg-muted">
            <ImageIcon className="size-6 text-muted-foreground" />
          </div>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => inputRef.current?.click()}
        >
          {t("upload")}
        </Button>
        {canPickFromLibrary ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setPickerOpen(true)}
          >
            {t("chooseFromLibrary")}
          </Button>
        ) : null}
        {storageId ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={t("delete")}
            onClick={() => onChange(undefined)}
          >
            <X className="size-4" />
          </Button>
        ) : null}
        {uploadError ? (
          <p role="alert" className="text-sm text-destructive">
            {uploadError}
          </p>
        ) : null}
      </div>
      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("chooseFromLibrary")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Input
              value={pickerSearch}
              onChange={(e) => setPickerSearch(e.target.value)}
              placeholder={t("librarySearch")}
              aria-label={t("librarySearch")}
            />
            {library === undefined ? (
              <p className="text-sm text-muted-foreground">{t("loading")}</p>
            ) : library.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("noMediaFound")}</p>
            ) : (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {library.map((a) => (
                  <button
                    key={a._id}
                    type="button"
                    className="space-y-1 rounded-lg border p-2 text-left hover:bg-muted"
                    onClick={() => {
                      onChange(a.storageId);
                      setPickerOpen(false);
                    }}
                  >
                    {a.url && a.mimeType.startsWith("image/") ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={a.url} alt={a.alt ?? a.name} className="aspect-[4/3] w-full rounded object-cover" />
                    ) : (
                      <span className="flex aspect-[4/3] items-center justify-center rounded bg-muted">
                        <ImageIcon className="size-6 text-muted-foreground" />
                      </span>
                    )}
                    <span className="block truncate text-[11px]">{a.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
