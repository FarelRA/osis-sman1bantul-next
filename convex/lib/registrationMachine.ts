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

export function timeoutForStage(form: MachineForm, index: number): number {
  const stage = stageAt(form, index);
  if (!stage) return 0;
  if (stage.kind === "form" && stage.formStepIndex === 0) return 0;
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
): number | null {
  const timeout = timeoutForStage(form, index);
  if (timeout === 0) return null;
  return now + timeout * 1000;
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

export function countsTowardQuota(status: RegistrationStatus): boolean {
  return !(
    status === "rejected" ||
    status === "expired" ||
    status === "failed"
  );
}
