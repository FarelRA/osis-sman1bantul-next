"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import Cropper from "react-easy-crop";
import type { Area } from "react-easy-crop";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Download, Copy, Check, Upload } from "lucide-react";

type Field = { key: string; label: string; placeholder: string };

export function TwibbonStudio({
  name,
  frameUrl,
  captionTemplate,
  fields,
}: {
  name: string;
  frameUrl: string;
  captionTemplate: string;
  fields: Field[];
}) {
  const t = useTranslations("Twibbon");
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [areaPixels, setAreaPixels] = useState<Area | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const fileName = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "twibbon"}.png`;
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [composeError, setComposeError] = useState<string | null>(null);
  const [isWebview] = useState(
    () =>
      typeof navigator !== "undefined" &&
      /Instagram|Facebook|FBAN|FBAV|Messenger|TikTok|Twitter|LinkedIn|Pinterest|Snapchat|MicroMessenger/i.test(
        navigator.userAgent,
      ),
  );
  const isAndroidWebview =
    isWebview &&
    typeof navigator !== "undefined" &&
    /Android/i.test(navigator.userAgent);
  const fileRef = useRef<HTMLInputElement>(null);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (photoUrl) URL.revokeObjectURL(photoUrl);
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
    };
  }, [photoUrl]);

  const onCropComplete = useCallback((_area: Area, croppedPixels: Area) => {
    setAreaPixels(croppedPixels);
  }, []);

  const caption = captionTemplate.replace(/\{(\w+)\}/g, (_, key: string) =>
    (values[key] ?? "").trim() || `{${key}}`,
  );

  async function compose() {
    if (!photoUrl || !areaPixels) return;
    setComposeError(null);
    try {
      const photo = await loadImage(photoUrl);
      const frame = await loadImage(frameUrl);
      const canvas = document.createElement("canvas");
      canvas.width = frame.naturalWidth;
      canvas.height = frame.naturalHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        setComposeError(t("composeFailed"));
        return;
      }
      // Draw the cropped region of the source photo scaled to the full frame.
      ctx.drawImage(
        photo,
        areaPixels.x,
        areaPixels.y,
        areaPixels.width,
        areaPixels.height,
        0,
        0,
        canvas.width,
        canvas.height,
      );
      ctx.drawImage(frame, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL("image/png");
      setResultUrl(url);
      // Best-effort one-click download; the explicit result link below
      // remains the reliable path on browsers that block non-gesture
      // downloads after async canvas work.
      try {
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName;
        a.click();
      } catch {
        // The result link below still offers the download.
      }
    } catch {
      setComposeError(t("composeFailed"));
    }
  }

  if (isWebview) {
    return (
      <Card className="mx-auto max-w-md">
        <CardHeader>
          <CardTitle>{t("openExternalTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">{t("openExternalBody")}</p>
          <Button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(window.location.href);
                setCopied(true);
                if (copiedTimer.current) clearTimeout(copiedTimer.current);
                copiedTimer.current = setTimeout(() => setCopied(false), 2000);
              } catch {
                setCopied(false);
                setCopyFailed(true);
              }
            }}
          >
            {copied ? <Check className="mr-2 size-4" /> : <Copy className="mr-2 size-4" />}
            {copied ? t("copied") : t("copyUrl")}
          </Button>
          <Input
            readOnly
            value={typeof window !== "undefined" ? window.location.href : ""}
            aria-label={t("copyUrl")}
            className="select-all font-mono text-xs"
            onFocus={(e) => e.target.select()}
          />
          {isAndroidWebview ? (
            <a
              href={`intent:${typeof window !== "undefined" ? window.location.href : ""}#Intent;scheme=https;package=com.android.browser;end`}
              className="text-sm font-medium text-navy-700 underline dark:text-navy-300"
            >
              {t("openExternalTitle")}
            </a>
          ) : null}
          {copyFailed ? (
            <p role="alert" className="text-sm text-destructive">
              {t("copyFailed")}
            </p>
          ) : null}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>{name}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              setResultUrl(null);
              setCrop({ x: 0, y: 0 });
              setZoom(1);
              setAreaPixels(null);
              setPhotoUrl(URL.createObjectURL(file));
            }}
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => fileRef.current?.click()}
          >
            <Upload className="mr-2 size-4" /> {t("uploadPhoto")}
          </Button>

          {photoUrl ? (
            <>
              <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-muted">
                <Cropper
                  image={photoUrl}
                  crop={crop}
                  zoom={zoom}
                  aspect={1}
                  onCropChange={setCrop}
                  onZoomChange={setZoom}
                  onCropComplete={onCropComplete}
                />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={frameUrl}
                  alt=""
                  className="pointer-events-none absolute inset-0 h-full w-full"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="twb-zoom">{t("zoom")}</Label>
                <Input
                  id="twb-zoom"
                  type="range"
                  min={1}
                  max={3}
                  step={0.1}
                  value={zoom}
                  onChange={(e) => setZoom(Number(e.target.value))}
                />
              </div>
              <Button type="button" onClick={compose} className="w-full">
                <Download className="mr-2 size-4" /> {t("download")}
              </Button>
              {composeError ? (
                <p role="alert" className="text-sm text-destructive">
                  {composeError}
                </p>
              ) : null}
            </>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={frameUrl} alt={name} className="w-full rounded-lg" />
          )}

          {resultUrl ? (
            <div className="space-y-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={resultUrl} alt={t("download")} className="w-full rounded-lg" />
              <a
                href={resultUrl}
                download={fileName}
                className="inline-flex items-center gap-2 text-sm font-medium text-navy-700 hover:underline dark:text-navy-300"
              >
                <Download className="size-4" /> {fileName}
              </a>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("generate")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {fields.map((f) => (
            <div key={f.key} className="space-y-2">
              <Label htmlFor={`twb-${f.key}`}>{f.label}</Label>
              <Input
                id={`twb-${f.key}`}
                placeholder={f.placeholder}
                value={values[f.key] ?? ""}
                onChange={(e) =>
                  setValues((v) => ({ ...v, [f.key]: e.target.value }))
                }
              />
            </div>
          ))}
          <div className="space-y-2">
            <span className="text-sm font-medium">{t("caption")}</span>
            <p className="rounded-lg bg-muted p-3 text-sm whitespace-pre-wrap">
              {caption}
            </p>
            <Button
              type="button"
              variant="secondary"
              disabled={fields.some((f) => !(values[f.key] ?? "").trim())}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(caption);
                  setCopied(true);
                  if (copiedTimer.current) clearTimeout(copiedTimer.current);
                  copiedTimer.current = setTimeout(() => setCopied(false), 2000);
                } catch {
                  setCopied(false);
                  setCopyFailed(true);
                }
              }}
            >
              {copied ? (
                <Check className="mr-2 size-4" />
              ) : (
                <Copy className="mr-2 size-4" />
              )}
              {copied ? t("copied") : t("copyCaption")}
            </Button>
            {copyFailed ? (
              <p role="alert" className="text-sm text-destructive">
                {t("copyFailed")}
              </p>
            ) : null}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}
