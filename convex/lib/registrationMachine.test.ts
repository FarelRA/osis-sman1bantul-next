import { describe, expect, it } from "vitest";
import {
  expiresAtForStage,
  isTerminalStatus,
  stageAt,
  stagesForForm,
  statusForStage,
  timeoutForStage,
  totalStages,
  countsTowardQuota,
  type MachineForm,
} from "./registrationMachine";
import type { FormSettings, StepDef } from "./validators";

const step = (id: string): StepDef => ({
  id,
  title: { id: `Step ${id}` },
  fields: [],
});

const baseSettings: FormSettings = {
  uniqueFieldKeys: [],
  identityFieldKeys: { name: "full_name" },
  stepTimeoutSec: 900,
};

const simple: MachineForm = { steps: [step("a"), step("b")], settings: baseSettings };

const advanced: MachineForm = {
  steps: [step("a")],
  settings: {
    ...baseSettings,
    documentVerification: {
      title: { id: "Dokumen" },
      aiVerify: false,
      maxAttempts: 3,
      timeoutSec: 3600,
    },
    payment: {
      feeIDR: 1000,
      onlineEnabled: true,
      offlineEnabled: false,
      accounts: [],
      timeoutSec: 7200,
      aiVerify: false,
      maxAttempts: 2,
      completionMessage: { id: "Selesai" },
    },
  },
};

describe("stagesForForm", () => {
  it("simple form: steps then complete", () => {
    expect(stagesForForm(simple)).toEqual([
      { kind: "form", formStepIndex: 0 },
      { kind: "form", formStepIndex: 1 },
      { kind: "complete" },
    ]);
    expect(totalStages(simple)).toBe(3);
  });

  it("advanced form: document then payment then complete", () => {
    expect(stagesForForm(advanced).map((s) => s.kind)).toEqual([
      "form",
      "document",
      "payment",
      "complete",
    ]);
    expect(totalStages(advanced)).toBe(4);
  });

  it("document without payment and payment without document", () => {
    const docOnly: MachineForm = {
      steps: [step("a")],
      settings: { ...baseSettings, documentVerification: advanced.settings.documentVerification },
    };
    expect(stagesForForm(docOnly).map((s) => s.kind)).toEqual(["form", "document", "complete"]);
    const payOnly: MachineForm = {
      steps: [step("a")],
      settings: { ...baseSettings, payment: advanced.settings.payment },
    };
    expect(stagesForForm(payOnly).map((s) => s.kind)).toEqual(["form", "payment", "complete"]);
  });

  it("empty steps still ends with complete", () => {
    expect(stagesForForm({ steps: [], settings: baseSettings })).toEqual([{ kind: "complete" }]);
  });
});

describe("stageAt", () => {
  it("returns stage by index and null out of bounds", () => {
    expect(stageAt(simple, 0)).toEqual({ kind: "form", formStepIndex: 0 });
    expect(stageAt(simple, 2)).toEqual({ kind: "complete" });
    expect(stageAt(simple, 3)).toBeNull();
    expect(stageAt(simple, -1)).toBeNull();
  });
});

describe("timeoutForStage", () => {
  it("first form step has a 24h timeout and complete has none", () => {
    expect(timeoutForStage(simple, 0)).toBe(86400);
    expect(timeoutForStage(simple, 2)).toBe(0);
  });

  it("later form steps use stepTimeoutSec, default 900 when absent", () => {
    expect(timeoutForStage(simple, 1)).toBe(900);
    const noTimeout: MachineForm = {
      steps: [step("a"), step("b")],
      settings: {
        uniqueFieldKeys: [],
        identityFieldKeys: { name: "full_name" },
      } as unknown as FormSettings,
    };
    expect(timeoutForStage(noTimeout, 1)).toBe(900);
    const custom: MachineForm = {
      steps: [step("a"), step("b")],
      settings: { ...baseSettings, stepTimeoutSec: 42 },
    };
    expect(timeoutForStage(custom, 1)).toBe(42);
  });

  it("document and payment use their configured timeouts", () => {
    expect(timeoutForStage(advanced, 1)).toBe(3600);
    expect(timeoutForStage(advanced, 2)).toBe(7200);
  });

  it("document and payment fall back to defaults when timeoutSec absent", () => {
    const form: MachineForm = {
      steps: [step("a")],
      settings: {
        ...baseSettings,
        documentVerification: {
          title: { id: "Dokumen" },
          aiVerify: false,
          maxAttempts: 3,
        },
        payment: {
          feeIDR: 0,
          onlineEnabled: true,
          offlineEnabled: false,
          accounts: [],
          aiVerify: false,
          maxAttempts: 2,
          completionMessage: { id: "Selesai" },
        },
      } as unknown as FormSettings,
    };
    expect(timeoutForStage(form, 1)).toBe(3600);
    expect(timeoutForStage(form, 2)).toBe(7200);
  });

  it("out of bounds index returns 0", () => {
    expect(timeoutForStage(simple, 99)).toBe(0);
    expect(timeoutForStage(simple, -1)).toBe(0);
  });
});

describe("expiresAtForStage", () => {
  it("null when timeout is zero, now plus timeout otherwise", () => {
    expect(expiresAtForStage(simple, 0, 1000)).toBe(1000 + 86400_000);
    expect(expiresAtForStage(simple, 1, 1000)).toBe(1000 + 900_000);
    expect(expiresAtForStage(advanced, 1, 0)).toBe(3600_000);
  });
});

describe("statusForStage", () => {
  it("maps every stage kind", () => {
    expect(statusForStage({ kind: "form", formStepIndex: 3 })).toBe("in_progress");
    expect(statusForStage({ kind: "document" })).toBe("awaiting_document");
    expect(statusForStage({ kind: "payment" })).toBe("awaiting_payment_online");
    expect(statusForStage({ kind: "complete" })).toBe("verified");
  });
});

describe("isTerminalStatus and countsTowardQuota", () => {
  it("terminal set is verified, rejected, expired, failed", () => {
    for (const s of ["verified", "rejected", "expired", "failed"] as const) {
      expect(isTerminalStatus(s)).toBe(true);
    }
    for (const s of ["in_progress", "awaiting_document", "awaiting_payment_online", "awaiting_payment_offline"] as const) {
      expect(isTerminalStatus(s)).toBe(false);
    }
  });

  it("quota counts everything except rejected, expired, failed (verified counts)", () => {
    const row = (status: string, currentStepIndex = 1, data: Record<string, unknown> = { full_name: "Budi" }) =>
      ({ status, currentStepIndex, data }) as never;
    expect(countsTowardQuota(row("verified"))).toBe(true);
    expect(countsTowardQuota(row("in_progress"))).toBe(true);
    expect(countsTowardQuota(row("awaiting_document"))).toBe(true);
    expect(countsTowardQuota(row("awaiting_payment_online"))).toBe(true);
    expect(countsTowardQuota(row("awaiting_payment_offline"))).toBe(true);
    expect(countsTowardQuota(row("rejected"))).toBe(false);
    expect(countsTowardQuota(row("expired"))).toBe(false);
    expect(countsTowardQuota(row("failed"))).toBe(false);
  });

  it("an untouched step-0 row does not consume quota until data is saved", () => {
    expect(
      countsTowardQuota({ status: "in_progress", currentStepIndex: 0, data: {} } as never),
    ).toBe(false);
    expect(
      countsTowardQuota({
        status: "in_progress",
        currentStepIndex: 0,
        data: { full_name: "" },
      } as never),
    ).toBe(false);
    expect(
      countsTowardQuota({
        status: "in_progress",
        currentStepIndex: 0,
        data: { full_name: "Budi" },
      } as never),
    ).toBe(true);
    expect(
      countsTowardQuota({ status: "in_progress", currentStepIndex: 1, data: {} } as never),
    ).toBe(true);
  });
});
