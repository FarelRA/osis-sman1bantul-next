import type { FormSettings, RegistrationStatus, StepDef } from "./validators";

/**
 * Pure registration state machine (plan §8.4).
 * Stages: form steps -> document? -> payment? -> complete.
 */
export type Stage =
  | { kind: "form"; formStepIndex: number }
  | { kind: "document" }
  | { kind: "payment" }
  | { kind: "complete" };

export type MachineForm = { steps: StepDef[]; settings: FormSettings };

export function stagesForForm(form: MachineForm): Stage[] {
  const stages: Stage[] = form.steps.map((_, i) => ({
    kind: "form",
    formStepIndex: i,
  }));
  if (form.settings.documentVerification) stages.push({ kind: "document" });
  if (form.settings.payment) stages.push({ kind: "payment" });
  stages.push({ kind: "complete" });
  return stages;
}

export function stageAt(form: MachineForm, index: number): Stage | null {
  return stagesForForm(form)[index] ?? null;
}

export function totalStages(form: MachineForm): number {
  return stagesForForm(form).length;
}

/** Step 0 gets a generous day: untouched rows must expire eventually so
 * abandoned visits cannot linger forever (they no longer count toward
 * quota until first save, see countsTowardQuota). */
export const FIRST_FORM_STEP_TIMEOUT_SEC = 24 * 60 * 60;

export function timeoutForStage(form: MachineForm, index: number): number {
  const stage = stageAt(form, index);
  if (!stage) return 0;
  if (stage.kind === "form" && stage.formStepIndex === 0) {
    // stepTimeoutSec 0 is the explicit no-timeout setting and wins.
    return form.settings.stepTimeoutSec === 0 ? 0 : FIRST_FORM_STEP_TIMEOUT_SEC;
  }
  if (stage.kind === "complete") return 0;
  if (stage.kind === "document") {
    return form.settings.documentVerification?.timeoutSec ?? 3600;
  }
  if (stage.kind === "payment") {
    return form.settings.payment?.timeoutSec ?? 7200;
  }
  return form.settings.stepTimeoutSec ?? 900;
}

export function expiresAtForStage(
  form: MachineForm,
  index: number,
  now: number,
  stageEnteredAt?: number,
): number | null {
  const timeout = timeoutForStage(form, index);
  if (timeout === 0) return null;
  // Hard cap (owner decision 2026-12-15): the deadline is anchored at
  // stage entry. Autosaves persist data without re-arming it.
  return (stageEnteredAt ?? now) + timeout * 1000;
}

export function statusForStage(stage: Stage): RegistrationStatus {
  switch (stage.kind) {
    case "form":
      return "in_progress";
    case "document":
      return "awaiting_document";
    case "payment":
      // Method not chosen yet; savePaymentMethod moves to online/offline.
      return "awaiting_payment_online";
    case "complete":
      return "verified";
  }
}

export function isTerminalStatus(status: RegistrationStatus): boolean {
  return (
    status === "verified" ||
    status === "rejected" ||
    status === "expired" ||
    status === "failed"
  );
}

/** True when the registrant has saved at least one real value. */
export function hasSavedRegistrationProgress(
  data: Record<string, unknown>,
): boolean {
  return Object.values(data).some((value) => {
    if (Array.isArray(value)) return value.length > 0;
    return value !== undefined && value !== null && value !== "";
  });
}

export function countsTowardQuota(reg: {
  status: RegistrationStatus;
  currentStepIndex: number;
  data: Record<string, unknown>;
  step0Submitted?: boolean;
}): boolean {
  if (
    reg.status === "rejected" ||
    reg.status === "expired" ||
    reg.status === "failed"
  ) {
    return false;
  }
  // An untouched step-0 row is a wizard visit, not a registration yet:
  // the wizard auto-starts on mount, so counting it would let abandoned
  // visits exhaust quota (the old engine persisted nothing until the
  // first step submitted). Once any value is saved, it counts.
  // Autosaved drafts alone never count: only an actual step-0 submit
  // (step0Submitted) or advancing past step 0 makes the row count.
  // This prevents cheap quota squatting with one-character autosaves.
  // Rows predating the flag (undefined) fall back to saved-progress.
  if (
    reg.status === "in_progress" &&
    reg.currentStepIndex === 0 &&
    (reg.step0Submitted === false ||
      (reg.step0Submitted === undefined &&
        !hasSavedRegistrationProgress(reg.data)))
  ) {
    return false;
  }
  return true;
}
