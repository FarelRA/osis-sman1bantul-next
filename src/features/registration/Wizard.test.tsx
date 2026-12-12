// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getMine: { current: undefined as unknown },
  startRegistration: vi.fn(),
  registerUploadIntent: vi.fn(),
  goBack: vi.fn(),
  saveStep: vi.fn(),
  attachDocument: vi.fn(),
  savePaymentMethod: vi.fn(),
  attachPaymentProof: vi.fn(),
  generateUploadUrl: vi.fn(),
  mintRestoreToken: vi.fn(),
  fetch: vi.fn(),
  clipboardWrite: vi.fn(),
  compress: vi.fn(),
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const byName: Record<string, unknown> = {
    "registrations/public:startRegistration": mocks.startRegistration,
    "registrations/public:registerUploadIntent": mocks.registerUploadIntent,
    "registrations/public:goBack": mocks.goBack,
    "registrations/public:saveStep": mocks.saveStep,
    "registrations/public:attachDocument": mocks.attachDocument,
    "registrations/public:savePaymentMethod": mocks.savePaymentMethod,
    "registrations/public:attachPaymentProof": mocks.attachPaymentProof,
    "registrations/public:generateUploadUrl": mocks.generateUploadUrl,
    "registrations/public:mintRestoreToken": mocks.mintRestoreToken,
  };
  return {
    useQuery: () => mocks.getMine.current,
    useMutation: (ref: unknown) => byName[getFunctionName(ref as never)],
  };
});
vi.mock("browser-image-compression", () => ({
  default: (...args: unknown[]) => mocks.compress(...args),
}));
vi.mock("@/components/ui/select", async () => await import("@/test/selectMock"));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...props }: { href: unknown; children: React.ReactNode }) => {
    let resolved = "#";
    if (typeof href === "string") resolved = href;
    else if (href && typeof href === "object") {
      const h = href as { pathname: string; params?: Record<string, string> };
      resolved = Object.entries(h.params ?? {}).reduce(
        (acc, [k, v]) => acc.replace(`[${k}]`, v),
        h.pathname,
      );
    }
    return (
      <a href={resolved} {...props}>
        {children}
      </a>
    );
  },
  usePathname: () => "/register/form-uji",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  redirect: vi.fn(),
  getPathname: ({ pathname }: { pathname: string }) => pathname,
}));

import { Wizard, type PublicForm } from "./Wizard";
import idMessages from "../../../messages/id.json";
import enMessages from "../../../messages/en.json";

const claim = { code: "REG-ABC1234567", claimToken: "claim-token" };

function baseForm(overrides: Partial<PublicForm> = {}): PublicForm {
  return {
    slug: "form-uji",
    title: { id: "Form Uji", en: "Trial Form" },
    steps: [
      {
        id: "s1",
        title: { id: "Data Diri" },
        fields: [
          { id: "f1", key: "full_name", label: { id: "Nama" }, type: "text", required: true },
        ],
      },
    ],
    quota: 0,
    isOpen: true,
    closedReason: null,
    documentVerification: null,
    payment: null,
    hasAssignment: false,
    completionMessage: null,
    whatsappGroupLink: null,
    eventPdfUrl: null,
    ...overrides,
  };
}

function paymentForm(overrides: Partial<NonNullable<PublicForm["payment"]>> = {}): PublicForm {
  return baseForm({
    documentVerification: { title: { id: "Kartu Pelajar" }, timeoutSec: 3600, aiVerify: true, maxAttempts: 3 },
    payment: {
      feeIDR: 10000,
      onlineEnabled: true,
      offlineEnabled: true,
      accounts: [{ bankName: "BNI", accountNumber: "123-456", accountHolder: "OSIS" }],
      offline: { location: "Lobi Sekolah", hours: "08.00-15.00", deadline: Date.now() + 86400000 },
      timeoutSec: 7200,
      aiVerify: true,
      maxAttempts: 2,
      whatsappGroupLink: null,
      completionMessage: { id: "Pendaftaran selesai" },
      eventPdfUrl: null,
      ...overrides,
    },
  });
}

function baseMine(overrides: Record<string, unknown> = {}) {
  return {
    code: claim.code,
    slug: "form-uji",
    status: "in_progress",
    currentStepIndex: 0,
    totalStages: 1,
    stage: { kind: "form", formStepIndex: 0 },
    data: {},
    identity: { name: "" },
    paymentMethod: null,
    hasDocument: false,
    hasPaymentProof: false,
    documentUrl: null,
    paymentProofUrl: null,
    fileUrls: {},
    assignedClass: null,
    assignedGate: null,
    reviewerNote: null,
    aiAttempts: { document: 0, payment: 0 },
    latestAi: { document: null, payment: null },
    expiresAt: null,
    remainingSec: null,
    createdAt: 0,
    completedAt: null,
    ...overrides,
  };
}

function renderWizard(form: PublicForm, locale: "id" | "en" = "id") {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? enMessages : idMessages}>
      <Wizard form={form} locale={locale} />
    </NextIntlClientProvider>,
  );
}

function installClipboard() {
  // userEvent.setup() installs its own clipboard stub; reinstall ours after.
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: mocks.clipboardWrite },
    configurable: true,
  });
}

function seedClaim() {
  localStorage.setItem(`osis:claim:form-uji`, JSON.stringify(claim));
}

beforeEach(() => {
  localStorage.clear();
  for (const fn of [
    mocks.startRegistration,
    mocks.saveStep,
    mocks.attachDocument,
    mocks.savePaymentMethod,
    mocks.attachPaymentProof,
    mocks.generateUploadUrl,
    mocks.mintRestoreToken,
    mocks.fetch,
    mocks.clipboardWrite,
    mocks.compress,
  ]) {
    fn.mockReset();
  }
  mocks.getMine.current = undefined;
  mocks.startRegistration.mockResolvedValue({ code: claim.code, claimToken: claim.claimToken, slug: "form-uji" });
  mocks.registerUploadIntent.mockResolvedValue(null);
  mocks.goBack.mockReset();
  mocks.goBack.mockResolvedValue({ status: "in_progress", currentStepIndex: 0, expiresAt: null });
  mocks.saveStep.mockResolvedValue({ status: "in_progress", currentStepIndex: 0, expiresAt: null });
  mocks.attachDocument.mockResolvedValue({ status: "awaiting_payment_online", currentStepIndex: 1, expiresAt: 1 });
  mocks.savePaymentMethod.mockResolvedValue({ status: "awaiting_payment_online", currentStepIndex: 2, expiresAt: 1 });
  mocks.attachPaymentProof.mockResolvedValue({ status: "awaiting_payment_online", currentStepIndex: 2, expiresAt: 1 });
  mocks.generateUploadUrl.mockResolvedValue("https://storage.example/upload");
  mocks.mintRestoreToken.mockResolvedValue({ token: "token-baru", expiresAt: 1 });
  mocks.compress.mockImplementation(async (file: File) => file);
  mocks.fetch.mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ storageId: "storage-1" }),
  });
  mocks.clipboardWrite.mockResolvedValue(undefined);
  vi.stubGlobal("fetch", mocks.fetch);
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: mocks.clipboardWrite },
    configurable: true,
  });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Wizard closed and bootstrap states", () => {
  it.each([
    ["paused", "Formulir ini sedang dijeda."],
    ["full", "Kuota pendaftaran sudah penuh."],
    ["window", "Periode pendaftaran belum dibuka atau sudah berakhir."],
    [null, "Periode pendaftaran belum dibuka atau sudah berakhir."],
  ] as const)("closedReason %s shows its message and never starts", async (reason, expected) => {
    renderWizard(baseForm({ isOpen: false, closedReason: reason }));
    expect(screen.getByText("Pendaftaran ditutup")).toBeInTheDocument();
    expect(screen.getByText(expected)).toBeInTheDocument();
    expect(mocks.startRegistration).not.toHaveBeenCalled();
  });

  it("without a stored claim it starts registration and persists the claim", async () => {
    mocks.getMine.current = baseMine();
    renderWizard(baseForm());
    await waitFor(() => expect(mocks.startRegistration).toHaveBeenCalledWith(expect.objectContaining({ formSlug: "form-uji", attemptKey: expect.any(String), claimToken: expect.any(String) })));
    await waitFor(() =>
      expect(localStorage.getItem("osis:claim:form-uji")).toBe(JSON.stringify(claim)),
    );
    expect(await screen.findByLabelText(/Nama/)).toBeInTheDocument();
  });

  it("with a stored claim it skips startRegistration", async () => {
    seedClaim();
    mocks.getMine.current = baseMine();
    renderWizard(baseForm());
    expect(await screen.findByLabelText(/Nama/)).toBeInTheDocument();
    expect(mocks.startRegistration).not.toHaveBeenCalled();
  });

  it.each([
    ["not json at all", "malformed"],
    [JSON.stringify({ code: "REG-X" }), "missing token"],
    [JSON.stringify({ claimToken: "t" }), "missing code"],
  ])("malformed stored claim (%s) is ignored and a fresh start happens", async (raw) => {
    localStorage.setItem("osis:claim:form-uji", raw);
    mocks.getMine.current = baseMine();
    renderWizard(baseForm());
    await waitFor(() => expect(mocks.startRegistration).toHaveBeenCalled());
  });

  it("retries a failed start after 1500ms and succeeds", async () => {
    vi.useFakeTimers();
    mocks.startRegistration
      .mockRejectedValueOnce(new Error("network down"))
      .mockResolvedValue({ code: claim.code, claimToken: claim.claimToken, slug: "form-uji" });
    mocks.getMine.current = undefined;
    renderWizard(baseForm());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(mocks.startRegistration).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(mocks.startRegistration).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem("osis:claim:form-uji")).toBe(JSON.stringify(claim));
  });

  it("shows the start-failed card after retries are exhausted", async () => {
    vi.useFakeTimers();
    try {
      mocks.startRegistration.mockRejectedValue(new Error("network down"));
      mocks.getMine.current = undefined;
      renderWizard(baseForm());
      for (let i = 0; i < 6; i += 1) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1500);
        });
      }
      expect(mocks.startRegistration.mock.calls.length).toBeGreaterThanOrEqual(6);
      expect(screen.getByText(idMessages.Register.startFailed)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: idMessages.Register.restart })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("loading mine shows the restoring text", () => {
    seedClaim();
    mocks.getMine.current = undefined;
    renderWizard(baseForm());
    expect(screen.getByText(/Memulihkan pendaftaran/)).toBeInTheDocument();
  });

  it("null mine shows invalid link and restart clears the claim and restarts", async () => {
    const user = userEvent.setup();
    seedClaim();
    mocks.getMine.current = null;
    renderWizard(baseForm());
    expect(screen.getByText(idMessages.Register.invalidLink)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: idMessages.Register.restart }));
    await waitFor(() => expect(mocks.startRegistration).toHaveBeenCalledWith(expect.objectContaining({ formSlug: "form-uji", attemptKey: expect.any(String), claimToken: expect.any(String) })));
    await waitFor(() =>
      expect(localStorage.getItem("osis:claim:form-uji")).toBe(JSON.stringify(claim)),
    );
  });
});

describe("Wizard header", () => {
  it("shows localized title, code badge, step counter, and expiry chip", () => {
    seedClaim();
    mocks.getMine.current = baseMine({
      currentStepIndex: 0,
      totalStages: 3,
      expiresAt: Date.now() + 125_000,
      remainingSec: 125,
    });
    const { container } = renderWizard(baseForm(), "en");
    expect(screen.getByRole("heading", { name: "Trial Form" })).toBeInTheDocument();
    expect(screen.getByText(claim.code)).toBeInTheDocument();
    expect(container.textContent).toContain("1/3");
    expect(container.textContent).toContain("(Data Diri)");
    expect(screen.getByText(/2m/)).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toBeInTheDocument();
  });

  it("expiry chip ticks down every second", async () => {
    vi.useFakeTimers();
    try {
      seedClaim();
      mocks.getMine.current = baseMine({
        expiresAt: Date.now() + 90_000,
        remainingSec: 90,
      });
      renderWizard(baseForm());
      expect(screen.getByText(/1m/)).toBeInTheDocument();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(31_000);
      });
      expect(screen.getByText(/59s/)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("omits the expiry chip when there is no deadline", () => {
    seedClaim();
    mocks.getMine.current = baseMine();
    renderWizard(baseForm());
    expect(screen.queryByText(/Berakhir dalam/)).not.toBeInTheDocument();
  });

  it("document and payment stage labels come from translations", () => {
    seedClaim();
    mocks.getMine.current = baseMine({
      stage: { kind: "document", formStepIndex: null },
      status: "awaiting_document",
      currentStepIndex: 1,
      totalStages: 3,
    });
    const view = renderWizard(paymentForm());
    expect(screen.getByText(new RegExp(idMessages.Register.documentStage))).toBeInTheDocument();
    cleanup();
    mocks.getMine.current = baseMine({
      stage: { kind: "payment", formStepIndex: null },
      status: "awaiting_payment_online",
      currentStepIndex: 2,
      totalStages: 3,
    });
    view.unmount();
    renderWizard(paymentForm());
    expect(screen.getAllByText(new RegExp(idMessages.Register.paymentStage)).length).toBeGreaterThan(0);
  });
});

describe("Wizard form stage", () => {
  it("submits cleaned values to saveStep", async () => {
    seedClaim();
    mocks.getMine.current = baseMine();
    const user = userEvent.setup();
    renderWizard(baseForm());
    await user.type(screen.getByLabelText(/Nama/), "Budi");
    await user.click(screen.getByRole("button", { name: "Lanjutkan" }));
    await waitFor(() =>
      expect(mocks.saveStep).toHaveBeenCalledWith({
        code: claim.code,
        claimToken: claim.claimToken,
        stepIndex: 0,
        values: { full_name: "Budi" },
        fileStorageIds: {},
      }),
    );
  });

  it("field server errors from ConvexError are shown on the field", async () => {
    seedClaim();
    mocks.getMine.current = baseMine();
    mocks.saveStep.mockRejectedValue(
      new ConvexError({
        code: "VALIDATION",
        message: "duplicate",
        data: { fieldErrors: { full_name: "duplicate" } },
      }),
    );
    const user = userEvent.setup();
    renderWizard(baseForm());
    await user.type(screen.getByLabelText(/Nama/), "Budi");
    await user.click(screen.getByRole("button", { name: "Lanjutkan" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("duplicate");
  });

  it("generic failures show the form-level alert", async () => {
    seedClaim();
    mocks.getMine.current = baseMine();
    mocks.saveStep.mockRejectedValue(new Error("server exploded"));
    const user = userEvent.setup();
    renderWizard(baseForm());
    await user.type(screen.getByLabelText(/Nama/), "Budi");
    await user.click(screen.getByRole("button", { name: "Lanjutkan" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("server exploded");
  });

  it("non-Error failures fall back to the uploading message", async () => {
    seedClaim();
    mocks.getMine.current = baseMine();
    mocks.saveStep.mockRejectedValue("string failure");
    const user = userEvent.setup();
    renderWizard(baseForm());
    await user.type(screen.getByLabelText(/Nama/), "Budi");
    await user.click(screen.getByRole("button", { name: "Lanjutkan" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(idMessages.Register.uploading);
  });

  it("autosaves debounced after 1500ms of quiet", async () => {
    vi.useFakeTimers();
    seedClaim();
    mocks.getMine.current = baseMine();
    renderWizard(baseForm());
    fireEvent.change(screen.getByLabelText(/Nama/), { target: { value: "Budi" } });
    expect(mocks.saveStep).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(mocks.saveStep).toHaveBeenCalledWith(
      expect.objectContaining({ autosave: true, values: { full_name: "Budi" } }),
    );
  });

  it("autosave failures are logged and shown as a status note", async () => {
    vi.useFakeTimers();
    seedClaim();
    mocks.getMine.current = baseMine();
    mocks.saveStep.mockRejectedValue(new Error("autosave down"));
    renderWizard(baseForm());
    fireEvent.change(screen.getByLabelText(/Nama/), { target: { value: "Budi" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(console.warn).toHaveBeenCalledWith("Wizard autosave failed", expect.any(Error));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText(idMessages.Register.autosaveFailed)).toBeInTheDocument();
  });

  it("file uploads compress images, post to storage, and submit the storage id", async () => {
    seedClaim();
    const form = baseForm({
      steps: [
        {
          id: "s1",
          title: { id: "Berkas" },
          fields: [
            { id: "f1", key: "full_name", label: { id: "Nama" }, type: "text", required: true },
            { id: "f2", key: "berkas", label: { id: "Berkas" }, type: "file", required: false },
          ],
        },
      ],
    });
    mocks.getMine.current = baseMine({ data: { full_name: "Budi" } });
    const user = userEvent.setup();
    renderWizard(form);
    const file = new File(["img"], "kartu.jpg", { type: "image/jpeg" });
    await user.upload(screen.getByLabelText(/Berkas/), file);
    expect(mocks.compress).toHaveBeenCalledWith(file, {
      maxSizeMB: 1,
      maxWidthOrHeight: 1600,
      useWebWorker: true,
    });
    expect(mocks.generateUploadUrl).toHaveBeenCalledWith({
      code: claim.code,
      claimToken: claim.claimToken,
    });
    expect(mocks.fetch).toHaveBeenCalledWith(
      "https://storage.example/upload",
      expect.objectContaining({ method: "POST" }),
    );
    await user.click(screen.getByRole("button", { name: "Lanjutkan" }));
    await waitFor(() =>
      expect(mocks.saveStep).toHaveBeenCalledWith(
        expect.objectContaining({ fileStorageIds: { berkas: "storage-1" }, values: { full_name: "Budi" } }),
      ),
    );
  });

  it("upload failure surfaces as a field alert instead of an unhandled rejection", async () => {
    seedClaim();
    const form = baseForm({
      steps: [
        {
          id: "s1",
          title: { id: "Berkas" },
          fields: [
            { id: "f1", key: "full_name", label: { id: "Nama" }, type: "text", required: true },
            { id: "f2", key: "berkas", label: { id: "Berkas" }, type: "file", required: false },
          ],
        },
      ],
    });
    mocks.fetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
    mocks.getMine.current = baseMine({ data: { full_name: "Budi" } });
    const user = userEvent.setup();
    renderWizard(form);
    const file = new File(["img"], "kartu.jpg", { type: "image/jpeg" });
    await user.upload(screen.getByLabelText(/Berkas/), file);
    expect(await screen.findByRole("alert")).toHaveTextContent("Upload failed (500)");
    expect(screen.getByLabelText(/Berkas/)).toHaveAttribute("aria-invalid", "true");
  });

  it("document upload failure shows a stage alert and re-enables the input", async () => {
    seedClaim();
    mocks.fetch.mockResolvedValue({ ok: false, status: 503, json: async () => ({}) });
    mocks.getMine.current = baseMine({
      stage: { kind: "document", formStepIndex: null },
      status: "awaiting_document",
      currentStepIndex: 1,
      totalStages: 3,
    });
    const user = userEvent.setup();
    renderWizard(paymentForm());
    const file = new File(["img"], "kartu.jpg", { type: "image/jpeg" });
    await user.upload(screen.getByLabelText(new RegExp(idMessages.Register.uploadId)), file);
    expect(await screen.findByRole("alert")).toHaveTextContent("Upload failed (503)");
    expect(mocks.attachDocument).not.toHaveBeenCalled();
    expect(screen.getByLabelText(new RegExp(idMessages.Register.uploadId))).not.toBeDisabled();
  });
});

describe("Wizard document stage", () => {
  function documentMine(overrides: Record<string, unknown> = {}) {
    return baseMine({
      stage: { kind: "document", formStepIndex: null },
      status: "awaiting_document",
      currentStepIndex: 1,
      totalStages: 3,
      ...overrides,
    });
  }

  it("shows the localized document title and uploads via attachDocument", async () => {
    seedClaim();
    mocks.getMine.current = documentMine();
    const user = userEvent.setup();
    renderWizard(paymentForm());
    expect(screen.getByText("Kartu Pelajar")).toBeInTheDocument();
    const file = new File(["img"], "kartu.jpg", { type: "image/jpeg" });
    await user.upload(screen.getByLabelText(new RegExp(idMessages.Register.uploadId)), file);
    await waitFor(() =>
      expect(mocks.attachDocument).toHaveBeenCalledWith({
        code: claim.code,
        claimToken: claim.claimToken,
        storageId: "storage-1",
      }),
    );
  });

  it("shows the existing document with the processing note", () => {
    seedClaim();
    mocks.getMine.current = documentMine({
      hasDocument: true,
      documentUrl: "https://files.example/kartu.jpg",
    });
    renderWizard(paymentForm());
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("href", "https://files.example/kartu.jpg");
    expect(screen.getByText(new RegExp(idMessages.Register.processingAi))).toBeInTheDocument();
  });

  it("shows the failed AI verdict with issues and attempts left", () => {
    seedClaim();
    mocks.getMine.current = documentMine({
      hasDocument: true,
      aiAttempts: { document: 1, payment: 0 },
      latestAi: {
        document: { status: "failed", confidence: 40, issues: ["Foto buram"], createdAt: 1 },
        payment: null,
      },
    });
    renderWizard(paymentForm());
    expect(screen.getByText(new RegExp(idMessages.Register.aiFailed))).toBeInTheDocument();
    expect(screen.getByText(/Foto buram/)).toBeInTheDocument();
    expect(
      screen.getByText(new RegExp(idMessages.Register.attemptsLeft.replace("{count}", "2"))),
    ).toBeInTheDocument();
    expect(screen.queryByText(new RegExp(idMessages.Register.processingAi))).not.toBeInTheDocument();
  });

  it("falls back to the stage translation when the form has no document config", () => {
    seedClaim();
    mocks.getMine.current = documentMine();
    renderWizard(baseForm());
    expect(screen.getByText(idMessages.Register.documentStage)).toBeInTheDocument();
  });
});

describe("Wizard payment stage", () => {
  function paymentMine(overrides: Record<string, unknown> = {}) {
    return baseMine({
      stage: { kind: "payment", formStepIndex: null },
      status: "awaiting_payment_online",
      currentStepIndex: 2,
      totalStages: 3,
      ...overrides,
    });
  }

  it("shows the fee and method choices when no method is chosen", () => {
    seedClaim();
    mocks.getMine.current = paymentMine({ paymentMethod: null });
    renderWizard(paymentForm());
    expect(screen.getByText(/10\.000/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: idMessages.Register.online })).toBeEnabled();
    expect(screen.getByRole("button", { name: idMessages.Register.offline })).toBeEnabled();
  });

  it("disables unavailable methods and expired offline payment", () => {
    seedClaim();
    mocks.getMine.current = paymentMine({
      paymentMethod: null,
      expiresAt: Date.now() - 1000,
      remainingSec: 0,
    });
    renderWizard(paymentForm({ onlineEnabled: false }));
    expect(screen.getByRole("button", { name: idMessages.Register.online })).toBeDisabled();
    expect(screen.getByRole("button", { name: idMessages.Register.offline })).toBeDisabled();
  });

  it("choosing a method calls savePaymentMethod", async () => {
    seedClaim();
    mocks.getMine.current = paymentMine({ paymentMethod: null });
    const user = userEvent.setup();
    renderWizard(paymentForm());
    await user.click(screen.getByRole("button", { name: idMessages.Register.online }));
    expect(mocks.savePaymentMethod).toHaveBeenCalledWith({
      code: claim.code,
      claimToken: claim.claimToken,
      method: "online",
    });
  });

  it("online method lists accounts with copy buttons and proof upload", async () => {
    seedClaim();
    mocks.getMine.current = paymentMine({ paymentMethod: "online" });
    const user = userEvent.setup();
    installClipboard();
    renderWizard(paymentForm());
    expect(screen.getByText(/BNI/)).toBeInTheDocument();
    expect(screen.getByText(/123-456/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Register.copyAccount) }));
    expect(mocks.clipboardWrite).toHaveBeenCalledWith("123-456");
    expect(await screen.findByRole("button", { name: new RegExp(idMessages.Register.copied) })).toBeInTheDocument();

    const file = new File(["proof"], "bukti.jpg", { type: "image/jpeg" });
    await user.upload(screen.getByLabelText(new RegExp(idMessages.Register.uploadProof)), file);
    await waitFor(() =>
      expect(mocks.attachPaymentProof).toHaveBeenCalledWith({
        code: claim.code,
        claimToken: claim.claimToken,
        storageId: "storage-1",
      }),
    );
  });

  it("shows the processing note when a proof already exists", () => {
    seedClaim();
    mocks.getMine.current = paymentMine({ paymentMethod: "online", hasPaymentProof: true });
    renderWizard(paymentForm());
    expect(screen.getByText(new RegExp(idMessages.Register.processingAi))).toBeInTheDocument();
  });

  it("without AI, an existing proof shows awaiting-review copy instead of processing", () => {
    seedClaim();
    mocks.getMine.current = paymentMine({ paymentMethod: "online", hasPaymentProof: true });
    renderWizard(paymentForm({ aiVerify: false }));
    expect(screen.getByText(new RegExp(idMessages.Register.paymentAwaitingReview))).toBeInTheDocument();
    expect(screen.queryByText(new RegExp(idMessages.Register.processingAi))).not.toBeInTheDocument();
  });

  it("offline method shows place, hours, and deadline", () => {
    seedClaim();
    mocks.getMine.current = paymentMine({ paymentMethod: "offline", status: "awaiting_payment_offline" });
    renderWizard(paymentForm());
    expect(screen.getByText(/Lobi Sekolah/)).toBeInTheDocument();
    expect(screen.getByText(/08\.00-15\.00/)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(idMessages.Register.awaitingOffline))).toBeInTheDocument();
  });

  it("offline method without offline config renders only the fee card shell", () => {
    seedClaim();
    mocks.getMine.current = paymentMine({ paymentMethod: "offline", status: "awaiting_payment_offline" });
    renderWizard(paymentForm({ offline: null, offlineEnabled: false }));
    expect(screen.getByText(/10\.000/)).toBeInTheDocument();
    expect(screen.queryByText(/Lobi/)).not.toBeInTheDocument();
  });

  it("payment stage without payment config renders nothing", () => {
    seedClaim();
    mocks.getMine.current = paymentMine();
    const { container } = renderWizard(baseForm());
    // Header still renders; the payment card body is empty.
    expect(screen.getByText(claim.code)).toBeInTheDocument();
    expect(container.querySelector("form")).toBeNull();
    expect(screen.queryByText(/Rp/)).not.toBeInTheDocument();
  });
});

describe("Wizard completion and terminal statuses", () => {
  function completeMine(overrides: Record<string, unknown> = {}) {
    return baseMine({
      stage: { kind: "complete", formStepIndex: null },
      status: "verified",
      currentStepIndex: 2,
      totalStages: 3,
      completedAt: Date.now(),
      ...overrides,
    });
  }

  it("verified shows QR code, code, assignment, message, and conditional links", () => {
    seedClaim();
    mocks.getMine.current = completeMine({ assignedClass: "XII-A", assignedGate: "Utara" });
    const { container } = renderWizard(
      paymentForm({
        whatsappGroupLink: "https://chat.whatsapp.com/grup",
        eventPdfUrl: "https://files.example/acara.pdf",
      }),
    );
    expect(screen.getByText(idMessages.Register.verified)).toBeInTheDocument();
    expect(screen.getAllByText(claim.code).length).toBeGreaterThan(0);
    expect(screen.getByText(/XII-A/)).toBeInTheDocument();
    expect(screen.getByText(/Utara/)).toBeInTheDocument();
    expect(screen.getByText("Pendaftaran selesai")).toBeInTheDocument();
    expect(container.querySelector("canvas")).not.toBeNull();
    expect(screen.getByRole("link", { name: new RegExp(idMessages.Register.checkStatus) })).toHaveAttribute(
      "href",
      `/register/form-uji/status/${claim.code}`,
    );
    expect(screen.getByRole("link", { name: new RegExp(idMessages.Register.whatsappGroup) })).toHaveAttribute(
      "href",
      "https://chat.whatsapp.com/grup",
    );
    expect(screen.getByRole("link", { name: new RegExp(idMessages.Register.downloadPdf) })).toHaveAttribute(
      "href",
      "https://files.example/acara.pdf",
    );
  });

  it("QR download button serializes the canvas to a PNG", async () => {
    seedClaim();
    mocks.getMine.current = completeMine();
    const toDataURL = vi
      .spyOn(HTMLCanvasElement.prototype, "toDataURL")
      .mockReturnValue("data:image/png;base64,xxx");
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    const user = userEvent.setup();
    renderWizard(baseForm());
    await user.click(screen.getByRole("button", { name: idMessages.Register.downloadQr }));
    expect(toDataURL).toHaveBeenCalledWith("image/png");
    expect(click).toHaveBeenCalled();
  });

  it("verified status wins even when the stage is still a form step", () => {
    seedClaim();
    mocks.getMine.current = completeMine({
      stage: { kind: "form", formStepIndex: 0 },
      currentStepIndex: 0,
    });
    renderWizard(baseForm());
    expect(screen.getByText(idMessages.Register.verified)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Nama/)).not.toBeInTheDocument();
  });

  it("restore link is minted with the locale prefix and copied", async () => {
    seedClaim();
    mocks.getMine.current = completeMine();
    const user = userEvent.setup();
    renderWizard(paymentForm(), "en");
    await user.click(screen.getByRole("button", { name: new RegExp(enMessages.Register.copyRestoreLink) }));
    expect(mocks.mintRestoreToken).toHaveBeenCalledWith({
      code: claim.code,
      claimToken: claim.claimToken,
    });
    const url = `${window.location.origin}/en/restore/token-baru`;
    const copyButton = await screen.findByRole("button", { name: new RegExp("/en/restore/token-baru") });
    installClipboard();
    await user.click(copyButton);
    expect(mocks.clipboardWrite).toHaveBeenCalledWith(url);
  });

  it.each([
    ["rejected", idMessages.Register.rejected, "Dokumen tidak terbaca"],
    ["expired", idMessages.Register.expired, null],
    ["failed", idMessages.Register.failed, null],
  ] as const)("terminal status %s shows its card", (status, title, note) => {
    seedClaim();
    mocks.getMine.current = baseMine({
      status,
      reviewerNote: note,
      completedAt: Date.now(),
    });
    renderWizard(baseForm());
    expect(screen.getByText(title)).toBeInTheDocument();
    if (note) expect(screen.getByText(note)).toBeInTheDocument();
  });
});

describe("Wizard reaudit flows", () => {
  it("terminal cards offer a restart that clears the stored claim", async () => {
    seedClaim();
    localStorage.setItem(
      "osis:attempt:form-uji",
      JSON.stringify({ key: "attempt-old", claimToken: "claim-token-old" }),
    );
    mocks.getMine.current = baseMine({
      status: "rejected",
      reviewerNote: "Bukti kurang jelas",
      completedAt: Date.now(),
    });
    const user = userEvent.setup();
    renderWizard(baseForm());
    await user.click(
      await screen.findByRole("button", { name: idMessages.Register.restart }),
    );
    await waitFor(() =>
      expect(mocks.startRegistration).toHaveBeenCalledWith(
        expect.objectContaining({ formSlug: "form-uji" }),
      ),
    );
    const attemptArg = mocks.startRegistration.mock.calls.at(-1)?.[0] as {
      attemptKey?: string;
    };
    expect(attemptArg.attemptKey).not.toBe("attempt-old");
  });

  it("a returning claim bypasses the closed-form gate", () => {
    seedClaim();
    mocks.getMine.current = baseMine();
    renderWizard(baseForm({ isOpen: false, closedReason: "full" }));
    expect(screen.queryByText(idMessages.Register.closedFull)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Nama/)).toBeInTheDocument();
  });
});

describe("Wizard reaudit round3 flows", () => {
  it("pending_review shows the awaiting-approval card", () => {
    seedClaim();
    mocks.getMine.current = baseMine({ status: "pending_review" });
    renderWizard(baseForm());
    expect(screen.getByText(idMessages.Register.awaitingReview)).toBeInTheDocument();
  });

  it("back button goes to the previous step", async () => {
    seedClaim();
    mocks.getMine.current = baseMine({
      currentStepIndex: 1,
      totalStages: 2,
      stage: { kind: "form", formStepIndex: 1 },
    });
    const form = baseForm({
      steps: [
        { id: "s1", title: { id: "Satu" }, fields: [{ id: "f1", key: "full_name", label: { id: "Nama" }, type: "text", required: true }] },
        { id: "s2", title: { id: "Dua" }, fields: [{ id: "f2", key: "city", label: { id: "Kota" }, type: "text", required: true }] },
      ],
    });
    const user = userEvent.setup();
    renderWizard(form);
    await user.click(await screen.findByRole("button", { name: idMessages.Register.back }));
    await waitFor(() =>
      expect(mocks.goBack).toHaveBeenCalledWith({
        code: claim.code,
        claimToken: claim.claimToken,
        stepIndex: 0,
      }),
    );
  });
});
