// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  page: { current: { results: [] as unknown[], status: "Exhausted" as string, loadMore: vi.fn() } },
  paginatedArgs: [] as Array<Record<string, unknown>>,
  exportRows: { current: undefined as unknown },
  detail: { current: undefined as unknown },
  stats: { current: { total: 2, byStatus: {}, duplicates: 0 } as unknown },
  me: { current: { _id: "admin1", name: "Admin", role: "site_admin", preferredLocale: "id", email: "admin@example.com" } as unknown },
  formsList: { current: [] as unknown },
  approve: vi.fn(),
  reject: vi.fn(),
  remove: vi.fn(),
  setAssignment: vi.fn(),
  mintShare: vi.fn(),
  editValues: vi.fn(),
  addRegistration: vi.fn(),
  fetchQuery: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const byName: Record<string, unknown> = {
    "registrations/dashboard:approveRegistration": mocks.approve,
    "registrations/dashboard:rejectRegistration": mocks.reject,
    "registrations/dashboard:deleteRegistration": mocks.remove,
    "registrations/dashboard:setAssignment": mocks.setAssignment,
    "registrations/dashboard:mintShareLink": mocks.mintShare,
    "registrations/dashboard:editRegistrationValues": mocks.editValues,
    "registrations/dashboard:addRegistration": mocks.addRegistration,
  };
  return {
    usePaginatedQuery: (_ref: unknown, args: Record<string, unknown>) => {
      mocks.paginatedArgs.push(args);
      return mocks.page.current;
    },
    useQuery: (ref: unknown) => {
      const name = getFunctionName(ref as never);
      if (name === "registrations/dashboard:exportRows") return mocks.exportRows.current;
      if (name === "registrations/dashboard:getRegistrationDetail") return mocks.detail.current;
      if (name === "registrations/dashboard:getInboxStats") return mocks.stats.current;
      if (name === "users:getMe") return mocks.me.current;
      if (name === "forms/forms:listForms") return mocks.formsList.current;
      throw new Error(`unexpected query ${name}`);
    },
    useMutation: (ref: unknown) => byName[getFunctionName(ref as never)],
    useConvex: () => ({ query: mocks.fetchQuery }),
  };
});
vi.mock("sonner", () => ({ toast: { success: mocks.toastSuccess, error: mocks.toastError } }));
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
  usePathname: () => "/dashboard/forms/form1/registrations",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  redirect: vi.fn(),
  getPathname: ({ pathname }: { pathname: string }) => pathname,
}));
vi.mock("@/components/ui/dialog", async () => {
  const React = await import("react");
  return {
    Dialog: ({ children, open }: { children?: React.ReactNode; open?: boolean }) =>
      open ? <>{children}</> : null,
    DialogContent: ({ children, ...props }: { children?: React.ReactNode }) => (
      <div role="dialog" {...props}>
        {children}
      </div>
    ),
    DialogHeader: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
    DialogTitle: ({ children }: { children?: React.ReactNode }) => <h2>{children}</h2>,
    DialogFooter: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
    DialogDescription: ({ children }: { children?: React.ReactNode }) => <p>{children}</p>,
    DialogTrigger: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
    DialogClose: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  };
});

import { RegistrationsDashboard } from "./RegistrationsDashboard";
import idMessages from "../../../messages/id.json";
import type { Id } from "@/convex/_generated/dataModel";

const formId = "form-uji" as unknown as Id<"forms">;

const rows = [
  {
    _id: "r1", code: "REG-0000000001", status: "verified", name: "Budi Santoso",
    phone: "628120000001", paymentMethod: "online", assignedClass: "XII-A", assignedGate: "Utara",
    hasDocument: true, hasPaymentProof: true, createdAt: 1700000000000, updatedAt: 1700000000000,
  },
  {
    _id: "r2", code: "REG-0000000002", status: "awaiting_payment_online", name: "Ani Lestari",
    studentNumber: "12345", paymentMethod: null, assignedClass: null, assignedGate: null,
    hasDocument: true, hasPaymentProof: false, createdAt: 1700001000000, updatedAt: 1700001000000,
  },
];

const detail = {
  registration: {
    _id: "r2", code: "REG-0000000002", status: "awaiting_payment_online", currentStepIndex: 2,
    identity: { name: "Ani Lestari", studentNumber: "12345" }, paymentMethod: "online",
    assignedClass: null, assignedGate: null, reviewerNote: null,
    aiAttempts: { document: 1, payment: 0 }, createdAt: 1700001000000, updatedAt: 1700001000000, completedAt: null,
  },
  formTitle: { id: "Sintesa 2026" },
  values: [
    { key: "full_name", label: { id: "Nama" }, type: "text", value: "Ani Lestari", display: "Ani Lestari", fileUrl: null },
    { key: "hobi", label: { id: "Hobi" }, type: "checkbox", value: ["Baca", "Lari"], display: "Baca, Lari", fileUrl: null, options: [{ value: "Baca", label: { id: "Baca" } }, { value: "Lari", label: { id: "Lari" } }] },
    { key: "berkas", label: { id: "Berkas" }, type: "file", value: "storage-berkas", display: "storage-berkas-yang-panjang-sekali.pdf", fileUrl: "https://files.example/berkas.pdf" },
  ],
  documentUrl: "https://files.example/kartu.jpg",
  paymentProofUrl: null,
  events: [
    { _id: "e1", type: "created", actorKind: "public", fromStatus: null, toStatus: "in_progress", detail: null, createdAt: 1700001000000 },
    { _id: "e2", type: "document_uploaded", actorKind: "public", fromStatus: null, toStatus: null, detail: "kartu.jpg", createdAt: 1700002000000 },
  ],
  aiVerifications: [
    { _id: "a1", kind: "student_id", status: "passed", confidence: 93, checks: { name_match: true }, detected: { name: "Ani" }, issues: [], model: "test-model", createdAt: 1700002000000 },
    { _id: "a2", kind: "payment", status: "failed", confidence: 40, checks: {}, detected: {}, issues: ["blurry", "wrong amount"], model: "test-model", createdAt: 1700003000000 },
  ],
};

beforeEach(() => {
  mocks.page.current = { results: rows, status: "Exhausted", loadMore: vi.fn() };
  mocks.paginatedArgs = [];
  mocks.exportRows.current = undefined;
  mocks.detail.current = undefined;
  for (const fn of [mocks.approve, mocks.reject, mocks.remove, mocks.setAssignment, mocks.mintShare, mocks.editValues, mocks.addRegistration, mocks.toastSuccess, mocks.toastError]) {
    fn.mockReset();
  }
  mocks.mintShare.mockResolvedValue({ token: "tok123", expiresAt: 1 });
  mocks.editValues.mockResolvedValue(null);
  mocks.addRegistration.mockResolvedValue({ registrationId: "r-new", code: "REG-NEW0000001" });
  mocks.approve.mockResolvedValue("verified");
  mocks.reject.mockResolvedValue("rejected");
  mocks.remove.mockResolvedValue(null);
  mocks.fetchQuery.mockReset();
  mocks.fetchQuery.mockImplementation(async () =>
    mocks.exportRows.current ?? { headers: [], rows: [], truncated: false },
  );
  mocks.setAssignment.mockResolvedValue(null);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function renderDashboard() {
  return render(
    <NextIntlClientProvider locale="id" messages={idMessages}>
      <RegistrationsDashboard formId={formId} locale="id" />
    </NextIntlClientProvider>,
  );
}

async function openDetail(user: ReturnType<typeof userEvent.setup>) {
  const eyeButtons = screen.getAllByRole("button");
  // Eye buttons are the icon-only buttons in each row (last cells).
  const eye = eyeButtons.find(
    (b) => b.querySelector("svg") !== null && b.closest("tr") !== null,
  );
  if (!eye) throw new Error("eye button missing");
  await user.click(eye);
}

describe("RegistrationsDashboard list", () => {
  it("renders localized title, headers, and rows", () => {
    renderDashboard();
    expect(screen.getByRole("heading", { name: idMessages.Admin.registrationsTitle })).toBeInTheDocument();
    expect(screen.getByText("REG-0000000001")).toBeInTheDocument();
    expect(screen.getByText("Budi Santoso")).toBeInTheDocument();
    expect(screen.getByText("628120000001")).toBeInTheDocument();
    expect(screen.getByText("XII-A / Utara")).toBeInTheDocument();
    expect(screen.getByText("Ani Lestari")).toBeInTheDocument();
    expect(screen.getByText("12345")).toBeInTheDocument();
    expect(screen.getByText(idMessages.Register.paymentStage)).toBeInTheDocument();
  });

  it("shows Load more only when the page can load more and wires it", async () => {
    const loadMore = vi.fn();
    mocks.page.current = { results: rows, status: "CanLoadMore", loadMore };
    const user = userEvent.setup();
    renderDashboard();
    await user.click(screen.getByRole("button", { name: idMessages.Register.loadMore }));
    expect(loadMore).toHaveBeenCalledWith(25);
  });

  it("status filter maps all to undefined and specific statuses through", async () => {
    const user = userEvent.setup();
    renderDashboard();
    expect(mocks.paginatedArgs.at(-1)).toMatchObject({ formId, status: undefined, search: undefined });
    const select = document.querySelectorAll("select")[1] as HTMLSelectElement;
    await user.selectOptions(select, "verified");
    expect(mocks.paginatedArgs.at(-1)).toMatchObject({ status: "verified" });
  });

  it("search is trimmed before querying", async () => {
    const user = userEvent.setup();
    renderDashboard();
    await user.type(screen.getByLabelText(idMessages.Common.search), "  budi  ");
    await waitFor(() =>
      expect(mocks.paginatedArgs.at(-1)).toMatchObject({ search: "budi" }),
    );
  });

  it("CSV button downloads a quoted BOM-prefixed csv and revokes the url", async () => {
    mocks.exportRows.current = {
      headers: ["code", "full_name"],
      rows: [["REG-1", 'Budi "Hebat", Jr'], ["REG-2", "Ani"]],
    };
    const created: Blob[] = [];
    const createObjectURL = vi.fn((blob: Blob) => {
      created.push(blob);
      return "blob:csv-1";
    });
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const user = userEvent.setup();
    renderDashboard();
    await user.click(screen.getByRole("button", { name: /CSV/ }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const text = await created[0]!.text();
    expect(text.startsWith("\uFEFF")).toBe(true);
    expect(text).toContain('"code","full_name"');
    expect(text).toContain('"REG-1","Budi ""Hebat"", Jr"');
    expect(clickSpy.mock.contexts.length + clickSpy.mock.calls.length).toBeGreaterThan(0);
    await waitFor(
      () => expect(revokeObjectURL).toHaveBeenCalledWith("blob:csv-1"),
      { timeout: 3000 },
    );
    void clickSpy;
  });

  it("CSV button fetches rows lazily on click", async () => {
    mocks.fetchQuery.mockResolvedValue({ headers: [], rows: [], truncated: false });
    const user = userEvent.setup();
    renderDashboard();
    const button = screen.getByRole("button", { name: /CSV/ });
    expect(button).toBeEnabled();
    await user.click(button);
    await waitFor(() => expect(mocks.fetchQuery).toHaveBeenCalledTimes(1));
    expect(mocks.fetchQuery.mock.calls[0]?.[1]).toMatchObject({ formId });
  });
});

describe("Registration detail dialog", () => {
  it("renders nothing while detail loads or is null dialog shows placeholder", async () => {
    mocks.detail.current = undefined;
    const user = userEvent.setup();
    renderDashboard();
    await openDetail(user);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    cleanup();
    mocks.detail.current = null;
    renderDashboard();
    await openDetail(user);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("…")).toBeInTheDocument();
  });

  it("renders values, documents, AI rows, assignment, and timeline", async () => {
    mocks.detail.current = detail;
    const user = userEvent.setup();
    renderDashboard();
    await openDetail(user);
    // Code appears in both the table row and the dialog title.
    expect(screen.getAllByText("REG-0000000002")).toHaveLength(2);
    expect(screen.getByText("Sintesa 2026")).toBeInTheDocument();
    expect(screen.getAllByText(/Ani Lestari/).length).toBeGreaterThan(0);
    expect(screen.getByAltText(idMessages.Register.document)).toHaveAttribute("src", "https://files.example/kartu.jpg");
    expect(screen.queryByAltText("Payment proof")).not.toBeInTheDocument();
    expect(screen.getByText(/student_id: passed/)).toBeInTheDocument();
    expect(screen.getByText(/93% · test-model/)).toBeInTheDocument();
    expect(screen.getByText(/blurry; wrong amount/)).toBeInTheDocument();
    expect(screen.getByText(/document_uploaded/)).toBeInTheDocument();
    // File values render as truncated links.
    expect(screen.getByRole("link", { name: /storage-berkas/ })).toHaveAttribute(
      "href",
      "https://files.example/berkas.pdf",
    );
  });

  it("approve, reject with note, and assignment save call mutations and toast", async () => {
    mocks.detail.current = detail;
    const user = userEvent.setup();
    renderDashboard();
    await openDetail(user);

    await user.type(screen.getByLabelText(idMessages.Register.classLabel), "XII-B");
    await user.type(screen.getByLabelText(idMessages.Register.gateLabel), "Selatan");
    await user.click(screen.getByRole("button", { name: idMessages.Register.saveAssignment }));
    await waitFor(() =>
      expect(mocks.setAssignment).toHaveBeenCalledWith({
        registrationId: "r1",
        assignedClass: "XII-B",
        assignedGate: "Selatan",
      }),
    );
    // Eye button opened the first row in this render (r1), payload uses its id.
    expect(mocks.toastSuccess).toHaveBeenCalledWith(idMessages.Admin.saved);

    vi.stubGlobal("confirm", vi.fn().mockReturnValue(true));
    await user.type(screen.getByLabelText(idMessages.Register.reviewerNote), "Bukti kurang jelas");
    await user.click(screen.getByRole("button", { name: idMessages.Register.reject }));
    await waitFor(() =>
      expect(mocks.reject).toHaveBeenCalledWith({
        registrationId: "r1",
        note: "Bukti kurang jelas",
      }),
    );
    expect(mocks.toastSuccess).toHaveBeenCalledWith(idMessages.Register.rejectDone);

    await user.click(screen.getByRole("button", { name: idMessages.Register.approve }));
    await waitFor(() => expect(mocks.approve).toHaveBeenCalledWith({ registrationId: "r1" }));
    expect(mocks.toastSuccess).toHaveBeenCalledWith(idMessages.Register.approveDone);
  });

  it("assignment with blank fields sends nulls", async () => {
    mocks.detail.current = detail;
    const user = userEvent.setup();
    renderDashboard();
    await openDetail(user);
    await user.click(screen.getByRole("button", { name: idMessages.Register.saveAssignment }));
    await waitFor(() =>
      expect(mocks.setAssignment).toHaveBeenCalledWith({
        registrationId: "r1",
        assignedClass: null,
        assignedGate: null,
      }),
    );
  });

  it("action failures toast errors instead of rejecting silently", async () => {
    mocks.detail.current = detail;
    mocks.approve.mockRejectedValue(new Error("approval exploded"));
    const user = userEvent.setup();
    renderDashboard();
    await openDetail(user);
    await user.click(screen.getByRole("button", { name: idMessages.Register.approve }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("approval exploded"));
  });

  it("delete asks for confirmation and closes on success", async () => {
    mocks.detail.current = detail;
    const user = userEvent.setup();
    renderDashboard();
    await openDetail(user);
    await user.click(screen.getByRole("button", { name: idMessages.Admin.delete }));
    expect(await screen.findByText(idMessages.Admin.confirmDelete)).toBeInTheDocument();
    expect(mocks.remove).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: idMessages.Admin.confirmDelete }));
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith({ registrationId: "r1" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("delete is skipped when confirmation is declined", async () => {
    mocks.detail.current = detail;
    const user = userEvent.setup();
    renderDashboard();
    await openDetail(user);
    await user.click(screen.getByRole("button", { name: idMessages.Admin.delete }));
    await user.click(await screen.findByRole("button", { name: idMessages.Common.cancel }));
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("hides delete for form admins", async () => {
    mocks.me.current = { _id: "fa1", name: "FA", role: "form_admin", preferredLocale: "id", email: "fa@example.com" };
    mocks.detail.current = detail;
    const user = userEvent.setup();
    renderDashboard();
    await openDetail(user);
    expect(screen.queryByRole("button", { name: idMessages.Admin.delete })).not.toBeInTheDocument();
  });

  it("share link mints a token and copies the restore URL", async () => {
    mocks.detail.current = detail;
    const writeText = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    renderDashboard();
    await openDetail(user);
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Admin.shareLink) }));
    await waitFor(() => expect(mocks.mintShare).toHaveBeenCalledWith({ registrationId: "r1" }));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining("/restore/tok123")),
    );
  });

  it("editing a value saves converted values for the registration", async () => {
    mocks.detail.current = detail;
    const user = userEvent.setup();
    renderDashboard();
    await openDetail(user);
    const nameInput = screen.getByLabelText("Nama");
    await user.clear(nameInput);
    await user.type(nameInput, "Ani Diperbaiki");
    await user.click(screen.getByRole("button", { name: idMessages.Admin.editValues }));
    await waitFor(() =>
      expect(mocks.editValues).toHaveBeenCalledWith({
        registrationId: "r1",
        values: { full_name: "Ani Diperbaiki" },
      }),
    );
  });
});

describe("RegistrationsDashboard manual add", () => {
  it("submits converted values with the verified flag", async () => {
    mocks.formsList.current = [
      {
        _id: formId,
        slug: "form-uji",
        title: { id: "Form Uji" },
        status: "active",
        quota: 0,
        steps: [
          {
            id: "s1",
            title: { id: "Data" },
            fields: [
              { id: "f1", key: "full_name", label: { id: "Nama" }, type: "text", required: true },
              { id: "f2", key: "hobi", label: { id: "Hobi" }, type: "checkbox", required: false, options: [{ value: "Baca", label: { id: "Baca" } }] },
              { id: "f3", key: "berkas", label: { id: "Berkas" }, type: "file", required: false },
            ],
          },
        ],
        settings: { uniqueFieldKeys: [], identityFieldKeys: { name: "full_name" }, stepTimeoutSec: 900 },
        createdBy: "admin1",
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    const user = userEvent.setup();
    renderDashboard();
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Admin.addRegistration) }));
    await user.type(screen.getByLabelText(/Nama/), "Manual Orang");
    await user.type(screen.getByLabelText(/Hobi/), "Baca");
    await user.click(screen.getAllByRole("button", { name: idMessages.Admin.addRegistration }).at(-1) as HTMLElement);
    await waitFor(() =>
      expect(mocks.addRegistration).toHaveBeenCalledWith({
        formId: "form-uji",
        values: { full_name: "Manual Orang", hobi: ["Baca"] },
        verified: false,
      }),
    );
  });
});

describe("RegistrationsDashboard reaudit", () => {
  it("duplicates badge toggles the duplicates-only filter", async () => {
    const user = userEvent.setup();
    renderDashboard();
    await user.click(
      screen.getByRole("button", { name: new RegExp(idMessages.Admin.inboxDuplicates) }),
    );
    expect(mocks.paginatedArgs.at(-1)).toMatchObject({ duplicatesOnly: true });
  });

  it("edit failures surface per-field errors from the server", async () => {
    mocks.detail.current = detail;
    mocks.editValues.mockRejectedValue(
      new ConvexError({
        code: "VALIDATION",
        message: "validation failed",
        data: { fieldErrors: { full_name: "required" } },
      }),
    );
    const user = userEvent.setup();
    renderDashboard();
    await openDetail(user);
    const nameInput = screen.getByLabelText("Nama");
    await user.clear(nameInput);
    await user.click(screen.getByRole("button", { name: idMessages.Admin.editValues }));
    expect(await screen.findByText("required")).toBeInTheDocument();
  });
});

describe("RegistrationsDashboard reaudit manual add errors", () => {
  it("manual add surfaces duplicate field errors from the server", async () => {
    mocks.formsList.current = [
      {
        _id: formId,
        slug: "form-uji",
        title: { id: "Form Uji" },
        status: "active",
        quota: 0,
        steps: [
          {
            id: "s1",
            title: { id: "Data" },
            fields: [
              { id: "f2", key: "whatsapp", label: { id: "WA" }, type: "phone", required: true },
            ],
          },
        ],
        settings: { uniqueFieldKeys: [], identityFieldKeys: { name: "whatsapp" }, stepTimeoutSec: 900 },
      },
    ];
    mocks.addRegistration.mockRejectedValue(
      new ConvexError({
        code: "VALIDATION",
        message: "validation failed",
        data: { fieldErrors: { whatsapp: "duplicate" } },
      }),
    );
    const user = userEvent.setup();
    renderDashboard();
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Admin.addRegistration) }));
    await user.type(screen.getByLabelText(/WA/), "081200000001");
    await user.click(screen.getAllByRole("button", { name: idMessages.Admin.addRegistration }).at(-1) as HTMLElement);
    expect(
      await screen.findByText(/whatsapp: duplicate/),
    ).toBeInTheDocument();
  });
});

describe("RegistrationsDashboard bulk download", () => {
  it("zips document and proof files from the export rows", async () => {
    mocks.fetchQuery.mockResolvedValue({
      headers: ["code", "document_url", "payment_proof_url", "status"],
      rows: [
        ["REG-1", "https://files.example/doc.pdf", "", "verified"],
        ["REG-2", "", "https://files.example/proof.jpg", "verified"],
      ],
      truncated: false,
    });
    const fetched: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        fetched.push(url);
        return {
          ok: true,
          blob: async () => new Blob(["data"], { type: "application/pdf" }),
        };
      }),
    );
    const createObjectURL = vi.fn(() => "blob:zip-1");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const user = userEvent.setup();
    renderDashboard();
    await user.click(
      screen.getByRole("button", { name: new RegExp(idMessages.Admin.downloadAllFiles) }),
    );
    await waitFor(() => expect(createObjectURL).toHaveBeenCalledTimes(1));
    expect(fetched).toEqual([
      "https://files.example/doc.pdf",
      "https://files.example/proof.jpg",
    ]);
    clickSpy.mockRestore();
  });
});
