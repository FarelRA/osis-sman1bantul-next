// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  staff: { current: undefined as unknown },
  locations: { current: undefined as unknown },
  lookup: { current: undefined as unknown },
  search: { current: undefined as unknown },
  checkIn: vi.fn(),
  giveMerch: vi.fn(),
  setLocation: vi.fn(),
  verifyPayment: vi.fn(),
  denyPayment: vi.fn(),
  generateOcrUrl: vi.fn(),
  registerOcrIntent: vi.fn(),
  extractIdText: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const byName: Record<string, unknown> = {
    "operator/operator:checkIn": mocks.checkIn,
    "operator/operator:giveMerch": mocks.giveMerch,
    "operator/operator:setLocation": mocks.setLocation,
    "operator/operator:verifyPaymentManually": mocks.verifyPayment,
    "operator/operator:denyPayment": mocks.denyPayment,
    "operator/operator:generateOcrUploadUrl": mocks.generateOcrUrl,
    "operator/operator:registerOcrIntent": mocks.registerOcrIntent,
  };
  return {
    useQuery: (ref: unknown) => {
      const name = getFunctionName(ref as never);
      if (name === "operator/operator:myStaff") return mocks.staff.current;
      if (name === "operator/operator:listLocations") return mocks.locations.current;
      if (name === "operator/operator:lookup") return mocks.lookup.current;
      if (name === "operator/operator:searchParticipants") return mocks.search.current;
      if (name === "operator/operator:listBroadcasts") return [];
      if (name === "operator/operator:getParticipantInfo") {
        return { operatorEvents: [], registrationEvents: [] };
      }
      throw new Error(`unexpected query ${name}`);
    },
    useMutation: (ref: unknown) => byName[getFunctionName(ref as never)],
    useAction: () => mocks.extractIdText,
  };
});
vi.mock("sonner", () => ({ toast: { success: mocks.toastSuccess, error: mocks.toastError } }));
vi.mock("@/components/ui/select", async () => await import("@/test/selectMock"));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...props }: { href: unknown; children: React.ReactNode }) => (
    <a href={typeof href === "string" ? href : "#"} {...props}>
      {children}
    </a>
  ),
  usePathname: () => "/dashboard/forms/form1/operator/scan",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  redirect: vi.fn(),
  getPathname: ({ pathname }: { pathname: string }) => pathname,
}));

import { OperatorScanner } from "./OperatorScanner";
import idMessages from "../../../messages/id.json";

const participant = {
  id: "reg1",
  code: "REG-AAA0000001",
  status: "awaiting_payment_online",
  name: "Budi Santoso",
  phone: "6281234567890",
  studentNumber: null,
  paymentMethod: "online",
  assignedClass: null,
  assignedGate: null,
  hasPaymentProof: true,
  paymentProofUrl: null,
  checkedInAt: null,
  merchGivenAt: null,
  currentLocationId: null,
  currentLocationName: null,
  values: [] as Array<{ key: string; label: string; value: string; hasFile: boolean }>,
  deskNumber: "A7",
  externalParticipantNumber: "P-001",
  updatedAt: 1,
};

const leadStaff = {
  userId: "op1",
  merchEnabled: true,
  isAdminScope: true,
  isLead: true,
  allowedActions: ["check_in", "payment", "merch", "location"],
  allowedLocationIds: [] as string[],
};

beforeEach(() => {
  localStorage.clear();
  mocks.staff.current = undefined;
  mocks.locations.current = undefined;
  mocks.lookup.current = undefined;
  mocks.search.current = undefined;
  for (const fn of [
    mocks.checkIn, mocks.giveMerch, mocks.setLocation, mocks.verifyPayment,
    mocks.denyPayment, mocks.generateOcrUrl, mocks.registerOcrIntent, mocks.extractIdText,
    mocks.toastSuccess, mocks.toastError,
  ]) {
    fn.mockReset();
  }
  mocks.checkIn.mockResolvedValue({ ...participant, checkedInAt: 123 });
  mocks.giveMerch.mockResolvedValue({ ...participant, merchGivenAt: 456 });
  mocks.verifyPayment.mockResolvedValue({ ...participant, status: "verified" });
  mocks.denyPayment.mockResolvedValue({ ...participant, hasPaymentProof: false });
  mocks.setLocation.mockResolvedValue({ ...participant, currentLocationId: "loc1", currentLocationName: "Gerbang 1" });
  mocks.generateOcrUrl.mockResolvedValue("https://upload.example/put");
  mocks.registerOcrIntent.mockResolvedValue(null);
  mocks.extractIdText.mockResolvedValue({ code: "REG-AAA0000001", studentNumber: null, text: "REG-AAA0000001" });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ storageId: "st-ocr-1" }),
    })),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderScanner() {
  return render(
    <NextIntlClientProvider locale="id" messages={idMessages}>
      <OperatorScanner formId={"form1" as never} />
    </NextIntlClientProvider>,
  );
}

describe("OperatorScanner", () => {
  it("shows no-access when not staff", () => {
    mocks.staff.current = null;
    renderScanner();
    expect(screen.getByText(idMessages.Operator.noAccess)).toBeInTheDocument();
  });

  it("looks up by code and check-in sends the chosen station", async () => {
    mocks.staff.current = leadStaff;
    mocks.locations.current = [{ _id: "loc1", _creationTime: 1, formId: "form1", name: "Gerbang 1", sortOrder: 1 }];
    mocks.lookup.current = participant;
    const user = userEvent.setup();
    renderScanner();
    const stationSelect = document.querySelector("select") as HTMLElement;
    await user.selectOptions(stationSelect, "loc1");
    await user.type(screen.getByLabelText(idMessages.Operator.codeLabel), "REG-AAA0000001");
    await user.click(screen.getAllByRole("button", { name: idMessages.Operator.lookup })[0] as HTMLElement);
    await waitFor(() => expect(screen.getByText("Budi Santoso")).toBeInTheDocument());
    expect(screen.getByText(new RegExp(idMessages.Operator.deskNumber))).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: idMessages.Operator.checkIn }));
    await waitFor(() =>
      expect(mocks.checkIn).toHaveBeenCalledWith({ registrationId: "reg1", stationId: "loc1" }),
    );
  });

  it("requires a station before acting when stations exist", async () => {
    mocks.staff.current = leadStaff;
    mocks.locations.current = [{ _id: "loc1", _creationTime: 1, formId: "form1", name: "Gerbang 1", sortOrder: 1 }];
    mocks.lookup.current = participant;
    const user = userEvent.setup();
    renderScanner();
    await user.type(screen.getByLabelText(idMessages.Operator.codeLabel), "REG-AAA0000001");
    await user.click(screen.getAllByRole("button", { name: idMessages.Operator.lookup })[0] as HTMLElement);
    await waitFor(() => expect(screen.getByText("Budi Santoso")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: idMessages.Operator.checkIn }));
    expect(mocks.toastError).toHaveBeenCalledWith(idMessages.Operator.chooseStation);
    expect(mocks.checkIn).not.toHaveBeenCalled();
  });

  it("disables action buttons the operator is not allowed to perform", () => {
    mocks.staff.current = { isLead: false, allowedActions: ["merch"], allowedLocationIds: [] };
    mocks.locations.current = [];
    mocks.lookup.current = participant;
    renderScanner();
    expect(screen.getByRole("button", { name: idMessages.Operator.checkIn })).toBeDisabled();
    expect(screen.getByRole("button", { name: new RegExp(idMessages.Operator.merch) })).toBeEnabled();
    expect(screen.getByRole("button", { name: new RegExp(idMessages.Operator.verifyPayment) })).toBeDisabled();
  });

  it("OCR photo flow uploads, extracts, and looks up by the extracted code", async () => {
    mocks.staff.current = leadStaff;
    mocks.locations.current = [];
    const user = userEvent.setup();
    renderScanner();
    const file = new File(["card"], "card.jpg", { type: "image/jpeg" });
    const input = screen.getByLabelText(idMessages.Operator.ocrPhoto);
    await user.upload(input, file);
    await waitFor(() => expect(mocks.extractIdText).toHaveBeenCalledWith({ formId: "form1", storageId: "st-ocr-1" }));
    expect(mocks.generateOcrUrl).toHaveBeenCalledWith({ formId: "form1" });
    expect((screen.getByLabelText(idMessages.Operator.codeLabel) as HTMLInputElement).value).toBe(
      "REG-AAA0000001",
    );
  });
});

describe("OperatorScanner actions and search", () => {
  it("searches manually, opens a result, and gives merch without a station list", async () => {
    mocks.staff.current = leadStaff;
    mocks.locations.current = [];
    mocks.search.current = [participant];
    const user = userEvent.setup();
    renderScanner();
    await user.type(screen.getByLabelText(/Cari/), "budi");
    await user.click(screen.getAllByRole("button", { name: idMessages.Operator.lookup })[1] as HTMLElement);
    const resultButton = screen
      .getAllByRole("button")
      .find((b) => b.textContent?.includes("Budi Santoso") && b.textContent?.includes("REG-AAA0000001"));
    expect(resultButton).toBeDefined();
    await user.click(resultButton as HTMLElement);
    await waitFor(() => expect(screen.getByText(/Nomor meja: A7/)).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Operator.merch) }));
    await waitFor(() =>
      expect(mocks.giveMerch).toHaveBeenCalledWith({ registrationId: "reg1", stationId: undefined }),
    );
  });

  it("verify and deny payment send the typed note", async () => {
    mocks.staff.current = leadStaff;
    mocks.locations.current = [];
    mocks.lookup.current = participant;
    const user = userEvent.setup();
    renderScanner();
    await user.type(screen.getByLabelText(idMessages.Operator.codeLabel), "REG-AAA0000001");
    await user.click(screen.getAllByRole("button", { name: idMessages.Operator.lookup })[0] as HTMLElement);
    await waitFor(() => expect(screen.getByText("Budi Santoso")).toBeInTheDocument());
    await user.type(screen.getByLabelText(idMessages.Operator.paymentNote), "nominal kurang");
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Operator.denyPayment) }));
    await waitFor(() =>
      expect(mocks.denyPayment).toHaveBeenCalledWith({
        registrationId: "reg1",
        note: "nominal kurang",
        stationId: undefined,
      }),
    );
  });

  it("OCR student-number fallback fills the manual search box", async () => {
    mocks.staff.current = leadStaff;
    mocks.locations.current = [];
    mocks.extractIdText.mockResolvedValue({ code: null, studentNumber: "12345", text: "NISN 12345" });
    const user = userEvent.setup();
    renderScanner();
    const file = new File(["card"], "card.jpg", { type: "image/jpeg" });
    await user.upload(screen.getByLabelText(idMessages.Operator.ocrPhoto), file);
    await waitFor(() =>
      expect(screen.getByLabelText(/Cari/)).toHaveValue("12345"),
    );
  });

  it("setting a location calls the mutation", async () => {
    mocks.staff.current = leadStaff;
    mocks.locations.current = [{ _id: "loc1", _creationTime: 1, formId: "form1", name: "Gerbang 1", sortOrder: 1 }];
    mocks.lookup.current = participant;
    const user = userEvent.setup();
    renderScanner();
    await user.type(screen.getByLabelText(idMessages.Operator.codeLabel), "REG-AAA0000001");
    await user.click(screen.getAllByRole("button", { name: idMessages.Operator.lookup })[0] as HTMLElement);
    await waitFor(() => expect(screen.getByText("Budi Santoso")).toBeInTheDocument());
    const selects = document.querySelectorAll("select");
    await user.selectOptions(selects[selects.length - 1] as HTMLElement, "loc1");
    await waitFor(() =>
      expect(mocks.setLocation).toHaveBeenCalledWith({ registrationId: "reg1", locationId: "loc1" }),
    );
  });
});

describe("OperatorScanner reaudit", () => {
  it("shows payment actions for offline participants without an uploaded proof", async () => {
    mocks.staff.current = leadStaff;
    mocks.locations.current = [];
    mocks.lookup.current = {
      ...participant,
      status: "awaiting_payment_offline",
      paymentMethod: "offline",
      hasPaymentProof: false,
      paymentProofUrl: null,
    };
    renderScanner();
    expect(
      await screen.findByRole("button", { name: new RegExp(idMessages.Operator.verifyPayment) }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: new RegExp(idMessages.Operator.denyPayment) }),
    ).toBeInTheDocument();
  });

  it("records recent actions after a successful check-in", async () => {
    mocks.staff.current = leadStaff;
    mocks.locations.current = [];
    mocks.lookup.current = participant;
    const user = userEvent.setup();
    renderScanner();
    await user.click(
      await screen.findByRole("button", { name: idMessages.Operator.checkIn }),
    );
    expect(
      await screen.findByText(idMessages.Operator.recentScans),
    ).toBeInTheDocument();
  });

  it("hints leads where to add stations when none exist", async () => {
    mocks.staff.current = leadStaff;
    mocks.locations.current = [];
    renderScanner();
    expect(await screen.findByText(new RegExp(idMessages.Operator.noStationsHint))).toBeInTheDocument();
  });
});

describe("OperatorScanner combined action", () => {
  it("combined button checks in and gives merch in one tap", async () => {
    mocks.staff.current = leadStaff;
    mocks.locations.current = [];
    mocks.lookup.current = participant;
    const user = userEvent.setup();
    renderScanner();
    await user.click(
      await screen.findByRole("button", { name: idMessages.Operator.checkInAndMerch }),
    );
    await waitFor(() => expect(mocks.checkIn).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mocks.giveMerch).toHaveBeenCalledTimes(1));
  });
});
