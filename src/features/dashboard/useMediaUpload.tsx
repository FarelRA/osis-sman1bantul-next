"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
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
            setUploadError(err instanceof Error ? err.message : "Upload failed");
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
    </div>
  );
}
