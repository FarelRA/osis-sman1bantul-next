"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { QRCodeCanvas } from "qrcode.react";
import { Link, useRouter } from "@/i18n/navigation";
import { api } from "@/convex/_generated/api";
import type { RegistrationDataValue } from "@/convex/lib/validators";
import type { Id } from "@/convex/_generated/dataModel";
import { FormRenderer, type FormValues } from "@/features/forms/FormRenderer";
import {
  pickLocalized,
  type LocalizedString,
  type StepDef,
} from "@/convex/lib/validators";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { CheckCircle2, Copy, Check, Upload, Clock } from "lucide-react";
import { formatIDR } from "@/lib/format";

export type PublicForm = {
  slug: string;
  title: LocalizedString;
  description?: LocalizedString;
  steps: StepDef[];
  quota: number;
  isOpen: boolean;
  closedReason: "paused" | "window" | "full" | null;
  documentVerification: {
    title: LocalizedString;
    timeoutSec: number;
    aiVerify: boolean;
    maxAttempts: number;
  } | null;
  payment: {
    feeIDR: number;
    onlineEnabled: boolean;
    offlineEnabled: boolean;
    accounts: Array<{ bankName: string; accountNumber: string; accountHolder: string }>;
    offline: { location: string; hours: string; deadline: number } | null;
    timeoutSec: number;
    aiVerify: boolean;
    maxAttempts: number;

  } | null;
  hasAssignment: boolean;
  completionMessage: LocalizedString | null;
  whatsappGroupLink: string | null;
  eventPdfUrl: string | null;
};

type Claim = { code: string; claimToken: string };

function storageKey(slug: string) {
  return `osis:claim:${slug}`;
}

let claimCache: { key: string; raw: string | null; claim: Claim | null } = {
  key: "",
  raw: null,
  claim: null,
};

/**
 * Cached localStorage snapshot for useSyncExternalStore: identity is
 * stable while the underlying storage string is unchanged.
 */
function claimSnapshot(key: string): Claim | null {
  try {
    const raw = localStorage.getItem(key);
    if (claimCache.key === key && claimCache.raw === raw) {
      return claimCache.claim;
    }
    let claim: Claim | null = null;
    if (raw) {
      const parsed = JSON.parse(raw) as Claim;
      if (parsed.code && parsed.claimToken) claim = parsed;
    }
    claimCache = { key, raw, claim };
    return claim;
  } catch {
    return null;
  }
}

const subscribeNoop = () => () => {};

function attemptStorageKey(slug: string) {
  return `osis:attempt:${slug}`;
}

type StoredAttempt = { key: string; claimToken: string };

function readAttempt(slug: string): StoredAttempt | null {
  try {
    const raw = localStorage.getItem(attemptStorageKey(slug));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredAttempt;
    if (parsed.key && parsed.claimToken) return parsed;
    return null;
  } catch {
    return null;
  }
}

function ensureAttempt(slug: string): StoredAttempt {
  const existing = readAttempt(slug);
  if (existing) return existing;
  const fresh: StoredAttempt = {
    key:
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `attempt-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    claimToken:
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `claim-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  };
  try {
    localStorage.setItem(attemptStorageKey(slug), JSON.stringify(fresh));
  } catch {
    // In-memory fallback only (private-mode storage failures).
  }
  return fresh;
}

function formatRemaining(totalSec: number): string {
  if (totalSec >= 3600) {
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  if (totalSec >= 60) return `${Math.floor(totalSec / 60)}m`;
  return `${totalSec}s`;
}

export function Wizard({
  form,
  locale,
  seedClaim,
}: {
  form: PublicForm;
  locale: "id" | "en";
  seedClaim?: Claim | null;
}) {
  const router = useRouter();
  const t = useTranslations("Register");
  // Stored claim via external store: server snapshot is null, client
  // snapshot reads localStorage, so hydration agrees. Writes bump the
  // version counter to re-read the snapshot.
  const [, setClaimVersion] = useState(0);
  const bumpClaim = () => setClaimVersion((v) => v + 1);
  const storedClaim = useSyncExternalStore(
    subscribeNoop,
    () => claimSnapshot(storageKey(form.slug)),
    () => null,
  );
  // Server-side claim cookie (seeded by the register page) is the
  // primary source; localStorage remains as a legacy fallback.
  const claim = seedClaim ?? storedClaim;
  const claimLoaded = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );
  const startedRef = useRef(false);
  const startRegistration = useMutation(api.registrations.public.startRegistration);

  const [startAttempt, setStartAttempt] = useState(0);
  const [startFailed, setStartFailed] = useState(false);
  useEffect(() => {
    if (!claimLoaded || claim !== null || startedRef.current || !form.isOpen || startFailed) return;
    startedRef.current = true;
    const attempt = ensureAttempt(form.slug);
    startRegistration({
      formSlug: form.slug,
      attemptKey: attempt.key,
      claimToken: attempt.claimToken,
    })
      .then(async (res) => {
        const next = { code: res.code, claimToken: res.claimToken };
        localStorage.setItem(storageKey(form.slug), JSON.stringify(next));
        bumpClaim();
        await fetch("/api/claim-cookie", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ value: res.claimCookie }),
        }).catch(() => undefined);
      })
      .catch(() => {
        startedRef.current = false;
        if (startAttempt < 5) {
          setTimeout(() => setStartAttempt((a) => a + 1), 1500);
        } else {
          setStartFailed(true);
        }
      });
  }, [claim, claimLoaded, form.isOpen, form.slug, startRegistration, startAttempt, startFailed]);

  // A returning registrant with a saved claim may continue even if the
  // form has since closed or filled; getMine decides their eligibility.
  if (!form.isOpen && claim === null) {
    const reason =
      form.closedReason === "paused"
        ? t("closedPaused")
        : form.closedReason === "full"
          ? t("closedFull")
          : t("closedWindow");
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader><CardTitle>{t("formClosed")}</CardTitle></CardHeader>
        <CardContent><p className="text-muted-foreground">{reason}</p></CardContent>
      </Card>
    );
  }

  if (!claim) {
    if (startFailed) {
      return (
        <Card className="mx-auto max-w-lg" role="alert">
          <CardHeader><CardTitle>{t("startFailed")}</CardTitle></CardHeader>
          <CardContent>
            <Button onClick={() => window.location.reload()}>{t("restart")}</Button>
          </CardContent>
        </Card>
      );
    }
    return <p className="text-center text-muted-foreground">{t("restoring")}</p>;
  }

  return (
    <WizardInner
      form={form}
      locale={locale}
      claim={claim}
      onReset={() => {
        void fetch("/api/claim-cookie", { method: "DELETE" }).catch(() => undefined);
        localStorage.removeItem(storageKey(form.slug));
        // The attempt key must go too, or the idempotent start returns
        // the same (terminal) registration forever.
        localStorage.removeItem(attemptStorageKey(form.slug));
        bumpClaim();
        startedRef.current = false;
      }}
      onClearDevice={() => {
        void fetch("/api/claim-cookie", { method: "DELETE" }).catch(() => undefined);
        localStorage.removeItem(storageKey(form.slug));
        localStorage.removeItem(attemptStorageKey(form.slug));
        router.push("/");
      }}
    />
  );
}

function WizardInner({
  form,
  locale,
  claim,
  onReset,
  onClearDevice,
}: {
  form: PublicForm;
  locale: "id" | "en";
  claim: Claim;
  onReset: () => void;
  onClearDevice: () => void;
}) {
  const t = useTranslations("Register");
  const mine = useQuery(api.registrations.public.getMine, {
    code: claim.code,
    claimToken: claim.claimToken,
  });
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!mine?.expiresAt) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [mine?.expiresAt]);
  const tickingRemainingSec = mine?.expiresAt
    ? Math.max(0, Math.floor((mine.expiresAt - nowMs) / 1000))
    : (mine?.remainingSec ?? 0);

  if (mine === undefined) {
    return <p className="text-center text-muted-foreground">{t("restoring")}</p>;
  }
  if (mine === null) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader><CardTitle>{t("invalidLink")}</CardTitle></CardHeader>
        <CardContent>
          <Button onClick={onReset}>{t("restart")}</Button>
        </CardContent>
      </Card>
    );
  }

  const stageLabel =
    mine.stage.kind === "form"
      ? pickLocalized(form.steps[mine.stage.formStepIndex ?? 0]?.title ?? { id: "" }, locale)
      : mine.stage.kind === "document"
        ? t("documentStage")
        : mine.stage.kind === "payment"
          ? t("paymentStage")
          : t("order");
  const progress = Math.round(
    ((mine.currentStepIndex + 1) / mine.totalStages) * 100,
  );

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6">
      <div>
        <div className="mb-2 flex items-center justify-between gap-3">
          <h1 className="text-xl font-bold">
            {pickLocalized(form.title, locale)}
          </h1>
          <Badge variant="secondary">{mine.code}</Badge>
        </div>
        <Progress value={progress} aria-label={t("steps")} />
        <div className="mt-2 flex items-center justify-between text-sm text-muted-foreground">
          <span>
            {t("steps")} {Math.min(mine.currentStepIndex + 1, mine.totalStages)}/
            {mine.totalStages} ({stageLabel})
          </span>
          {mine.expiresAt ? (
            <span className="inline-flex items-center gap-1">
              <Clock className="size-3.5" />
              {t("expiresIn")}{" "}
              {formatRemaining(tickingRemainingSec)}
            </span>
          ) : null}
        </div>
      </div>

      <StageBody
        form={form}
        locale={locale}
        code={claim.code}
        claimToken={claim.claimToken}
        mine={mine}
        remainingSec={tickingRemainingSec}
        onReset={onReset}
        onClearDevice={onClearDevice}
      />
    </div>
  );
}

type Mine = {
  code: string;
  slug: string;
  status:
    | "in_progress"
    | "awaiting_document"
    | "awaiting_payment_online"
    | "awaiting_payment_offline"
    | "verified"
    | "pending_review"
    | "rejected"
    | "expired"
    | "failed";
  currentStepIndex: number;
  totalStages: number;
  stage: {
    kind: "form" | "document" | "payment" | "complete";
    formStepIndex: number | null;
  };
  data: Record<string, string | number | boolean | string[]>;
  identity: { name: string; phone?: string; studentNumber?: string };
  paymentMethod: "online" | "offline" | null;
  hasDocument: boolean;
  hasPaymentProof: boolean;
  documentUrl: string | null;
  paymentProofUrl: string | null;
  fileUrls: Record<string, string>;
  assignedClass: string | null;
  assignedGate: string | null;
  reviewerNote: string | null;
  aiAttempts: { document: number; payment: number };
  latestAi: {
    document: { status: "passed" | "failed" | "error"; confidence: number; issues: string[]; createdAt: number } | null;
    payment: { status: "passed" | "failed" | "error"; confidence: number; issues: string[]; createdAt: number } | null;
  };
  expiresAt: number | null;
  remainingSec: number | null;
  createdAt: number;
  completedAt: number | null;
};

function StageBody({
  form,
  locale,
  code,
  claimToken,
  mine,
  remainingSec,
  onReset,
  onClearDevice,
}: {
  form: PublicForm;
  locale: "id" | "en";
  code: string;
  claimToken: string;
  mine: Mine;
  remainingSec: number;
  onReset: () => void;
  onClearDevice: () => void;
}) {
  const t = useTranslations("Register");

  if (mine.status === "rejected" || mine.status === "expired" || mine.status === "failed") {
    const aiIssues = [
      ...(mine.latestAi.document?.status === "failed" ? mine.latestAi.document.issues : []),
      ...(mine.latestAi.payment?.status === "failed" ? mine.latestAi.payment.issues : []),
    ];
    return (
      <Card>
        <CardHeader>
          <CardTitle>
            {mine.status === "rejected"
              ? t("rejected")
              : mine.status === "expired"
                ? t("expired")
                : t("failed")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {t("yourCode")}: <strong>{mine.code}</strong>
          </p>
          {aiIssues.length > 0 ? (
            <p role="alert" className="text-sm text-destructive">
              {aiIssues.join("; ")}
            </p>
          ) : null}
          {mine.reviewerNote ? (
            <p className="text-muted-foreground">{mine.reviewerNote}</p>
          ) : null}
          <Button type="button" onClick={onReset}>
            {t("restart")}
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (mine.status === "pending_review") {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t("awaitingReview")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {t("yourCode")}: <strong>{mine.code}</strong>
          </p>
          {mine.reviewerNote ? (
            <p className="text-muted-foreground">{mine.reviewerNote}</p>
          ) : null}
        </CardContent>
      </Card>
    );
  }

  if (mine.stage.kind === "complete" || mine.status === "verified") {
    return (
      <Completion
        form={form}
        locale={locale}
        code={code}
        claimToken={claimToken}
        mine={mine}
        onClearDevice={onClearDevice}
      />
    );
  }

  if (mine.stage.kind === "form") {
    return (
      <FormStage
        key={mine.currentStepIndex}
        form={form}
        locale={locale}
        code={code}
        claimToken={claimToken}
        mine={mine}
      />
    );
  }

  if (mine.stage.kind === "document") {
    return <DocumentStage form={form} locale={locale} code={code} claimToken={claimToken} mine={mine} />;
  }

  return (
    <PaymentStage
      form={form}
      locale={locale}
      code={code}
      claimToken={claimToken}
      mine={mine}
      remainingSec={remainingSec}
    />
  );
}

function useClaimUpload(code: string, claimToken: string) {
  const generateUploadUrl = useMutation(api.registrations.public.generateUploadUrl);
  const registerUploadIntent = useMutation(
    api.registrations.public.registerUploadIntent,
  );
  return async function uploadFile(file: File): Promise<Id<"_storage">> {
    let toUpload: File | Blob = file;
    if (file.type.startsWith("image/")) {
      const imageCompression = (await import("browser-image-compression")).default;
      toUpload = await imageCompression(file, {
        maxSizeMB: 1,
        maxWidthOrHeight: 1600,
        useWebWorker: true,
      });
    }
    const url = await generateUploadUrl({ code, claimToken });
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": toUpload.type || file.type },
      body: toUpload,
    });
    if (!res.ok) throw new Error(`Upload failed (${res.status})`);
    const { storageId } = (await res.json()) as { storageId: string };
    await registerUploadIntent({
      code,
      claimToken,
      storageId: storageId as Id<"_storage">,
    });
    return storageId as Id<"_storage">;
  };
}

function FormStage({
  form,
  locale,
  code,
  claimToken,
  mine,
}: {
  form: PublicForm;
  locale: "id" | "en";
  code: string;
  claimToken: string;
  mine: Mine;
}) {
  const t = useTranslations("Register");
  const saveStep = useMutation(api.registrations.public.saveStep);
  const goBack = useMutation(api.registrations.public.goBack);
  const uploadFile = useClaimUpload(code, claimToken);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [autosaveFailed, setAutosaveFailed] = useState(false);
  const [fileIds, setFileIds] = useState<Record<string, Id<"_storage">>>({});
  const fileIdsRef = useRef<Record<string, Id<"_storage">>>({});
  const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stepIndex = mine.stage.formStepIndex ?? 0;
  const step = form.steps[stepIndex];
  useEffect(() => {
    return () => {
      if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    };
  }, []);
  if (!step) return null;

  async function handleSubmit(values: FormValues) {
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    setServerErrors({});
    try {
      const clean: Record<string, RegistrationDataValue> = {};
      for (const [k, v] of Object.entries(values)) {
        if (v === "__uploaded__") continue;
        // Cleared fields arrive as undefined (number) or [] (checkbox):
        // send "" for keys the server already holds so it deletes them.
        clean[k] = v === undefined ? "" : v;
      }
      await saveStep({
        code,
        claimToken,
        stepIndex,
        values: clean,
        fileStorageIds: fileIds,
      });
    } catch (e) {
      const payload =
        e instanceof ConvexError && e.data && typeof e.data === "object"
          ? ((e.data as { data?: unknown }).data ?? e.data)
          : null;
      if (
        payload &&
        typeof payload === "object" &&
        "fieldErrors" in payload
      ) {
        setServerErrors(
          (payload as { fieldErrors: Record<string, string> }).fieldErrors,
        );
      } else {
        setServerErrors({ _form: e instanceof Error ? e.message : t("uploading") });
      }
    }
  }

  function handleChange(values: FormValues) {
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    autosaveTimer.current = setTimeout(() => {
      const clean: Record<string, RegistrationDataValue> = {};
      for (const [k, v] of Object.entries(values)) {
        if (v === "__uploaded__") continue;
        // Cleared fields arrive as undefined (number) or [] (checkbox):
        // send "" for keys the server already holds so it deletes them.
        clean[k] = v === undefined ? "" : v;
      }
      void saveStep({
        code,
        claimToken,
        stepIndex,
        values: clean,
        fileStorageIds: fileIdsRef.current,
        autosave: true,
      })
        .then(() => setAutosaveFailed(false))
        .catch((err) => {
          // Autosave is best-effort (the next field change retries, and a
          // stage mismatch after advancing is expected), but a failure
          // stays visible until a later autosave succeeds.
          console.warn("Wizard autosave failed", err);
          setAutosaveFailed(true);
        });
    }, 1500);
  }

  async function onFileSelected(fieldKey: string, file: File) {
    const storageId = await uploadFile(file);
    fileIdsRef.current = { ...fileIdsRef.current, [fieldKey]: storageId };
    setFileIds(fileIdsRef.current);
  }

  return (
    <Card>
      <CardContent className="pt-6">
        <FormRenderer
          step={step}
          locale={locale}
          defaultValues={mine.data as FormValues}
          onSubmit={handleSubmit}
          onValuesChange={handleChange}
          onFileSelected={onFileSelected}
          filePreviews={mine.fileUrls}
          submitLabel={t("continue")}
          serverErrors={serverErrors}
        />
        {stepIndex > 0 ? (
          <div className="mt-4">
            <Button
              type="button"
              variant="outline"
              onClick={async () => {
                try {
                  await goBack({ code, claimToken, stepIndex: stepIndex - 1 });
                } catch (e) {
                  setServerErrors({
                    _form: e instanceof Error ? e.message : t("uploading"),
                  });
                }
              }}
            >
              {t("back")}
            </Button>
          </div>
        ) : null}
        {autosaveFailed ? (
          <p role="status" className="mt-4 text-sm text-destructive">
            {t("autosaveFailed")}
          </p>
        ) : null}
        {serverErrors._form ? (
          <p role="alert" className="mt-4 text-sm text-destructive">
            {serverErrors._form}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function AiVerdictNote({
  kind,
  verdict,
  attemptsUsed,
  maxAttempts,
  aiEnabled,
  hasFile,
  ignoreBefore = 0,
}: {
  kind: "document" | "payment";
  verdict: Mine["latestAi"]["document"];
  attemptsUsed: number;
  maxAttempts?: number;
  aiEnabled: boolean;
  hasFile: boolean;
  ignoreBefore?: number;
}) {
  const t = useTranslations("Register");
  if (!hasFile) return null;
  // A verdict from before the current file was uploaded is stale: show
  // the processing state instead of the previous file's outcome.
  if (verdict && verdict.createdAt < ignoreBefore) verdict = null;
  if (verdict?.status === "failed") {
    const left =
      maxAttempts !== undefined ? Math.max(0, maxAttempts - attemptsUsed) : null;
    return (
      <div role="alert" className="space-y-1 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
        <p>{t("aiFailed")}</p>
        {verdict.issues.length > 0 ? <p>{verdict.issues.join("; ")}</p> : null}
        {left !== null ? <p>{t("attemptsLeft", { count: left })}</p> : null}
      </div>
    );
  }
  if (verdict?.status === "error") {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Upload className="size-4" /> {t("aiManualReview")}
      </p>
    );
  }
  if (aiEnabled) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Upload className="size-4" /> {t("processingAi")}
      </p>
    );
  }
  if (kind === "payment") {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Upload className="size-4" /> {t("paymentAwaitingReview")}
      </p>
    );
  }
  return null;
}

function DocumentStage({
  form,
  locale,
  code,
  claimToken,
  mine,
}: {
  form: PublicForm;
  locale: "id" | "en";
  code: string;
  claimToken: string;
  mine: Mine;
}) {
  const t = useTranslations("Register");
  const attach = useMutation(api.registrations.public.attachDocument);
  const goBack = useMutation(api.registrations.public.goBack);
  const uploadFile = useClaimUpload(code, claimToken);
  const [busy, setBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [replacedAt, setReplacedAt] = useState(0);
  const title = form.documentVerification
    ? pickLocalized(form.documentVerification.title, locale)
    : t("documentStage");

  return (
    <Card>
      <CardHeader><CardTitle>{title}</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        {form.steps.length > 0 ? (
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={async () => {
                try {
                  await goBack({ code, claimToken, stepIndex: form.steps.length - 1 });
                } catch (e) {
                  setUploadError(e instanceof Error ? e.message : t("uploading"));
                }
              }}
            >
              {t("back")}
            </Button>
          </div>
        ) : null}
        {mine.hasDocument ? (
          <div className="space-y-3">
            {mine.documentUrl ? (
              <a href={mine.documentUrl} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={mine.documentUrl} alt="" className="max-h-64 rounded-lg object-contain" />
              </a>
            ) : null}
            <AiVerdictNote
              kind="document"
              verdict={mine.latestAi.document}
              attemptsUsed={mine.aiAttempts.document}
              maxAttempts={form.documentVerification?.maxAttempts}
              aiEnabled={form.documentVerification?.aiVerify ?? false}
              hasFile={mine.hasDocument}
              ignoreBefore={replacedAt}
            />
          </div>
        ) : null}
        {uploadError ? (
          <p role="alert" className="text-sm text-destructive">
            {uploadError}
          </p>
        ) : null}
        <UploadControl
          accept="image/*,application/pdf"
          label={t("uploadId")}
          busy={busy}
          onFile={async (file) => {
            setBusy(true);
            setUploadError(null);
            try {
              const storageId = await uploadFile(file);
              await attach({ code, claimToken, storageId });
              setReplacedAt((mine.latestAi.document?.createdAt ?? 0) + 1);
            } catch (e) {
              setUploadError(e instanceof Error ? e.message : t("uploading"));
            } finally {
              setBusy(false);
            }
          }}
        />
      </CardContent>
    </Card>
  );
}

function PaymentStage({
  form,
  locale,
  code,
  claimToken,
  mine,
  remainingSec,
}: {
  form: PublicForm;
  locale: "id" | "en";
  code: string;
  claimToken: string;
  mine: Mine;
  remainingSec: number;
}) {
  const t = useTranslations("Register");
  const saveMethod = useMutation(api.registrations.public.savePaymentMethod);
  const goBack = useMutation(api.registrations.public.goBack);
  const [methodBusy, setMethodBusy] = useState(false);
  async function chooseMethod(method: "online" | "offline") {
    if (methodBusy) return;
    if (
      mine.hasPaymentProof &&
      method !== mine.paymentMethod &&
      !window.confirm(t("switchMethodConfirm"))
    ) {
      return;
    }
    setMethodBusy(true);
    setUploadError(null);
    try {
      await saveMethod({ code, claimToken, method });
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : t("uploading"));
    } finally {
      setMethodBusy(false);
    }
  }
  const attachProof = useMutation(api.registrations.public.attachPaymentProof);
  const uploadFile = useClaimUpload(code, claimToken);
  const [busy, setBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [replacedAt, setReplacedAt] = useState(0);
  const payment = form.payment;
  if (!payment) return null;

  const offlineExpired =
    payment.offline !== null && mine.expiresAt !== null && remainingSec === 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("paymentStage")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <p className="text-lg font-semibold">{formatIDR(payment.feeIDR, locale)}</p>
        {form.steps.length > 0 ? (
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={async () => {
                try {
                  await goBack({ code, claimToken, stepIndex: form.steps.length - 1 });
                } catch (e) {
                  setUploadError(e instanceof Error ? e.message : t("uploading"));
                }
              }}
            >
              {t("back")}
            </Button>
          </div>
        ) : null}

        {mine.paymentMethod === null ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Button
              type="button"
              disabled={!payment.onlineEnabled || methodBusy}
              onClick={() => void chooseMethod("online")}
            >
              {t("online")}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!payment.offlineEnabled || offlineExpired || methodBusy}
              onClick={() => void chooseMethod("offline")}
            >
              {t("offline")}
            </Button>
          </div>
        ) : mine.paymentMethod ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted-foreground">
              {mine.paymentMethod === "online" ? t("online") : t("offline")}
            </span>
            {mine.paymentMethod === "online" && payment.offlineEnabled ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={methodBusy}
                onClick={() => void chooseMethod("offline")}
              >
                {t("offline")}
              </Button>
            ) : null}
            {mine.paymentMethod === "offline" && payment.onlineEnabled ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={methodBusy}
                onClick={() => void chooseMethod("online")}
              >
                {t("online")}
              </Button>
            ) : null}
          </div>
        ) : null}
        {mine.paymentMethod === "online" ? (
          <div className="space-y-4">
            <ul className="space-y-2">
              {payment.accounts.map((a) => (
                <li key={a.accountNumber} className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm">
                  <span>
                    <strong>{a.bankName}</strong> · {a.accountNumber} · {a.accountHolder}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      await navigator.clipboard.writeText(a.accountNumber).catch(() => {});
                      setCopied(a.accountNumber);
                    }}
                  >
                    {copied === a.accountNumber ? <Check className="size-4" /> : <Copy className="size-4" />}
                    {copied === a.accountNumber ? t("copied") : t("copyAccount")}
                  </Button>
                </li>
              ))}
            </ul>
            <AiVerdictNote
              kind="payment"
              verdict={mine.latestAi.payment}
              attemptsUsed={mine.aiAttempts.payment}
              maxAttempts={payment.maxAttempts}
              aiEnabled={payment.aiVerify}
              hasFile={mine.hasPaymentProof}
              ignoreBefore={replacedAt}
            />
            {uploadError ? (
              <p role="alert" className="text-sm text-destructive">
                {uploadError}
              </p>
            ) : null}
            <UploadControl
              label={t("uploadProof")}
              busy={busy}
              onFile={async (file) => {
                setBusy(true);
                setUploadError(null);
                try {
                  const storageId = await uploadFile(file);
                  await attachProof({ code, claimToken, storageId });
                  setReplacedAt((mine.latestAi.payment?.createdAt ?? 0) + 1);
                } catch (e) {
                  setUploadError(e instanceof Error ? e.message : t("uploading"));
                } finally {
                  setBusy(false);
                }
              }}
            />
          </div>
        ) : payment.offline ? (
          <div className="space-y-2 text-sm">
            <p><strong>{t("payAt")}:</strong> {payment.offline.location}</p>
            <p><strong>{t("hours")}:</strong> {payment.offline.hours}</p>
            <p><strong>{t("deadline")}:</strong> {new Date(payment.offline.deadline).toLocaleString(locale === "en" ? "en-US" : "id-ID")}</p>
            <p className="text-muted-foreground">{t("awaitingOffline")}</p>
            <div className="space-y-2 pt-2">
              <div className="inline-block rounded-xl bg-white p-3">
                <QRCodeCanvas value={mine.code} size={120} />
              </div>
              <p className="text-xs text-muted-foreground">{t("offlineQrHint")}</p>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function UploadControl({
  label,
  busy,
  onFile,
  accept = "image/*",
}: {
  label: string;
  busy: boolean;
  onFile: (file: File) => Promise<void>;
  accept?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="space-y-2">
      <Label htmlFor="wizard-upload">{label}</Label>
      <Input
        ref={inputRef}
        id="wizard-upload"
        type="file"
        accept={accept}
        disabled={busy}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (file) await onFile(file);
          e.target.value = "";
        }}
      />
    </div>
  );
}

function Completion({
  form,
  locale,
  code,
  claimToken,
  mine,
  onClearDevice,
}: {
  form: PublicForm;
  locale: "id" | "en";
  code: string;
  claimToken: string;
  mine: Mine;
  onClearDevice: () => void;
}) {
  const t = useTranslations("Register");
  const mintRestore = useMutation(api.registrations.public.mintRestoreToken);
  const [restoreUrl, setRestoreUrl] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const qrRef = useRef<HTMLCanvasElement | null>(null);

  function downloadQr() {
    const canvas = qrRef.current;
    if (!canvas) return;
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `QR-${code}.png`;
    a.click();
  }

  async function makeRestoreLink() {
    setRestoreError(null);
    try {
      const { token } = await mintRestore({ code, claimToken });
      const prefix = locale === "en" ? "/en" : "";
      setRestoreUrl(`${window.location.origin}${prefix}/restore/${token}`);
    } catch (e) {
      setRestoreError(e instanceof Error ? e.message : t("uploading"));
    }
  }

  const completionMessage: LocalizedString | undefined =
    form.completionMessage ?? undefined;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CheckCircle2 className="size-6 text-green-600" />
          {t("verified")}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex flex-col items-center gap-4 sm:flex-row">
          <div className="rounded-xl bg-white p-3">
            <QRCodeCanvas ref={qrRef} value={code} size={144} />
          </div>
          <div className="space-y-1 text-center sm:text-left">
            <p className="text-xs text-muted-foreground">{t("yourCode")}</p>
            <p className="text-2xl font-bold tracking-wide">{code}</p>
            {mine.assignedClass ? (
              <p className="text-sm">{t("classLabel")}: <strong>{mine.assignedClass}</strong></p>
            ) : null}
            {mine.assignedGate ? (
              <p className="text-sm">{t("gateLabel")}: <strong>{mine.assignedGate}</strong></p>
            ) : null}
          </div>
        </div>
        {completionMessage ? (
          <p className="text-muted-foreground">{pickLocalized(completionMessage, locale)}</p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link
              href={{
                pathname: "/register/[formSlug]/status/[code]",
                params: { formSlug: form.slug, code },
              }}
            >
              {t("checkStatus")}
            </Link>
          </Button>
          <Button type="button" variant="outline" onClick={downloadQr}>
            {t("downloadQr")}
          </Button>
          {form.whatsappGroupLink ? (
            <Button asChild>
              <a
                href={form.whatsappGroupLink}
                target="_blank"
                rel="noreferrer"
              >
                {t("whatsappGroup")}
              </a>
            </Button>
          ) : null}
          {form.eventPdfUrl ? (
            <Button asChild variant="outline">
              <a
                href={form.eventPdfUrl}
                target="_blank"
                rel="noreferrer"
              >
                {t("downloadPdf")}
              </a>
            </Button>
          ) : null}
          <Button type="button" variant="outline" onClick={makeRestoreLink}>
            {t("copyRestoreLink")}
          </Button>
          {restoreError ? (
            <p role="alert" className="text-sm text-destructive">
              {restoreError}
            </p>
          ) : null}
          {restoreUrl ? (
            <Button
              type="button"
              variant="secondary"
              onClick={async () => {
                await navigator.clipboard.writeText(restoreUrl).catch(() => {});
                setCopied(true);
              }}
            >
              {copied ? <Check className="mr-1 size-4" /> : <Copy className="mr-1 size-4" />}
              {restoreUrl}
            </Button>
          ) : null}
        </div>
        <details className="rounded-lg border p-3">
          <summary className="cursor-pointer text-sm font-medium">
            {t("submittedData")}
          </summary>
          <dl className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
            {form.steps
              .flatMap((s) => s.fields)
              .filter((f) => f.type !== "file")
              .map((f) => {
                const raw = mine.data[f.key];
                if (raw === undefined || raw === "") return null;
                return (
                  <div key={f.key} className="flex gap-2">
                    <dt className="shrink-0 text-muted-foreground">
                      {pickLocalized(f.label, locale)}:
                    </dt>
                    <dd>
                      {Array.isArray(raw) ? raw.join(", ") : String(raw)}
                    </dd>
                  </div>
                );
              })}
          </dl>
        </details>
        <p className="text-xs text-muted-foreground">{t("saveLink")}</p>
        <Button type="button" variant="outline" size="sm" onClick={onClearDevice}>
          {t("clearDevice")}
        </Button>
      </CardContent>
    </Card>
  );
}

