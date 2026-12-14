// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  forms: { current: undefined as unknown },
  me: { current: { _id: "admin1", name: "Admin", role: "site_admin", preferredLocale: "id", email: "admin@example.com" } as unknown },
  adminEvents: { current: [] as unknown },
  adminOrgs: { current: [] as unknown },
  upsert: vi.fn(),
  setStatus: vi.fn(),
  uploadPdf: vi.fn(),
  deleteForm: vi.fn(),
  formAdmins: { current: [] as unknown },
  assignFormAdmin: vi.fn(),
  removeFormAdmin: vi.fn(),
  generateFormPdfUrl: vi.fn(),
  setEventPdf: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  clipboardWrite: vi.fn(),
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: (ref: unknown) => {
      const name = getFunctionName(ref as never);
      if (name === "forms/forms:listForms") return mocks.forms.current;
      if (name === "users:getMe") return mocks.me.current;
      if (name === "content/events:listAdmin") return mocks.adminEvents.current;
      if (name === "content/organizations:listAdmin") return mocks.adminOrgs.current;
      if (name === "media:getUrl") return null;
      if (name === "media:formPdfUrl") return null;
      if (name === "users:listFormAdmins") return mocks.formAdmins.current;
      if (name === "users:listFormAdminCandidates") return [];
      throw new Error(`unexpected query ${name}`);
    },
    useMutation: (ref: unknown) => {
      const name = getFunctionName(ref as never);
      if (name === "forms/forms:upsertForm") return mocks.upsert;
      if (name === "forms/forms:setFormStatus") return mocks.setStatus;
      if (name === "forms/forms:deleteForm") return mocks.deleteForm;
      if (name === "media:generateFormPdfUploadUrl") return mocks.generateFormPdfUrl;
      if (name === "media:setEventPdf") return mocks.setEventPdf;
      if (name === "users:assignFormAdmin") return mocks.assignFormAdmin;
      if (name === "users:removeFormAdmin") return mocks.removeFormAdmin;
      throw new Error(`unexpected mutation ${name}`);
    },
  };
});
vi.mock("sonner", () => ({ toast: { success: mocks.toastSuccess, error: mocks.toastError } }));
vi.mock("@/features/dashboard/useMediaUpload", async () => {
  const React = await import("react");
  return {
    useMediaUpload: () => ({ upload: mocks.uploadPdf }),
    ImageUploadField: ({ id, label }: { id: string; label: string }) =>
      React.createElement("button", { id, type: "button" }, label),
  };
});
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
  usePathname: () => "/dashboard/forms",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  redirect: vi.fn(),
  getPathname: ({ pathname }: { pathname: string }) => pathname,
}));

import {
  FormsDashboard,
  applyDragEnd,
  slugKeyFromLabel,
  toLocalInput,
} from "./FormsDashboard";
import idMessages from "../../../messages/id.json";
import type { StepDef } from "@/convex/lib/validators";

const existingForm = {
  _id: "form1",
  _creationTime: 1,
  slug: "sintesa-2026",
  title: { id: "Sintesa 2026", en: "Sintesa 2026 EN" },
  description: { id: "Deskripsi sintesa" },
  status: "active",
  quota: 100,
  context: { kind: "event", refId: "acaraku" },
  steps: [
    {
      id: "step-1",
      title: { id: "Data Diri" },
      fields: [
        { id: "fld-1", key: "full_name", label: { id: "Nama lengkap" }, type: "text", required: true },
        { id: "fld-2", key: "ukuran", label: { id: "Ukuran kaos" }, type: "select", required: false, options: [{ value: "m", label: { id: "Sedang" } }, { value: "l", label: { id: "Besar" } }] },
      ],
    },
    {
      id: "step-2",
      title: { id: "Detail" },
      fields: [
        { id: "fld-3", key: "school_origin", label: { id: "Asal sekolah" }, type: "text", required: true },
      ],
    },
  ],
  settings: {
    uniqueFieldKeys: ["full_name"],
    identityFieldKeys: { name: "full_name" },
    stepTimeoutSec: 600,
  },
  createdBy: "u1",
  createdAt: 1,
  updatedAt: 1,
  registrationCount: 3,
};

beforeEach(() => {
  mocks.forms.current = undefined;
  mocks.upsert.mockReset();
  mocks.setStatus.mockReset();
  mocks.toastSuccess.mockReset();
  mocks.toastError.mockReset();
  mocks.clipboardWrite.mockReset();
  mocks.upsert.mockResolvedValue("form-new");
  mocks.setStatus.mockResolvedValue(null);
  mocks.clipboardWrite.mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: mocks.clipboardWrite },
    configurable: true,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderForms() {
  return render(
    <NextIntlClientProvider locale="id" messages={idMessages}>
      <FormsDashboard />
    </NextIntlClientProvider>,
  );
}

function installClipboard() {
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: mocks.clipboardWrite },
    configurable: true,
  });
}

describe("slugKeyFromLabel", () => {
  it("derives snake_case keys from labels", () => {
    expect(slugKeyFromLabel("Nama Lengkap")).toBe("nama_lengkap");
    expect(slugKeyFromLabel("Café Déjà Vu")).toBe("cafe_deja_vu");
    expect(slugKeyFromLabel("  Nomor   HP (WhatsApp) ")).toBe("nomor_hp_whatsapp");
    expect(slugKeyFromLabel("Kelas 12 RPL 2")).toBe("kelas_12_rpl_2");
  });

  it("returns empty for empty or symbol-only labels", () => {
    expect(slugKeyFromLabel("")).toBe("");
    expect(slugKeyFromLabel("!!!")).toBe("");
    expect(slugKeyFromLabel("   ")).toBe("");
  });

  it("caps at 40 characters", () => {
    expect(slugKeyFromLabel("a".repeat(60))).toHaveLength(40);
  });
});

describe("toLocalInput", () => {
  it("empty for undefined and zero timestamps", () => {
    expect(toLocalInput(undefined)).toBe("");
    expect(toLocalInput(0)).toBe("");
  });

  it("formats a datetime-local value", () => {
    const value = toLocalInput(Date.UTC(2027, 0, 15, 3, 30, 0));
    expect(value).toMatch(/^2027-01-15T/);
    expect(value).toHaveLength(16);
  });
});

describe("applyDragEnd", () => {
  const fld = (id: string) => ({ id, key: id, label: { id }, type: "text" as const, required: false });
  const steps = (): StepDef[] => [
    { id: "s1", title: { id: "S1" }, fields: [fld("f1"), fld("f2"), fld("f3")] },
    { id: "s2", title: { id: "S2" }, fields: [fld("f4"), fld("f5")] },
    { id: "s3", title: { id: "S3" }, fields: [] },
  ];
  const stepDrag = (activeId: string, overId: string | null) => ({
    active: { id: activeId, data: { current: { type: "step" } } },
    over: overId === null ? null : { id: overId, data: { current: { type: "step" } } },
  });
  const fieldDrag = (fieldId: string, stepId: string, over: { id: string; data?: { current?: unknown } } | null) => ({
    active: { id: fieldId, data: { current: { type: "field", stepId } } },
    over,
  });

  it("no-ops return the same array reference", () => {
    const input = steps();
    expect(applyDragEnd(input, stepDrag("s1", null))).toBe(input);
    expect(applyDragEnd(input, stepDrag("s1", "s1"))).toBe(input);
    expect(applyDragEnd(input, { active: { id: "s1" }, over: { id: "s2" } })).toBe(input);
    expect(applyDragEnd(input, stepDrag("missing", "s1"))).toBe(input);
  });

  it("reorders steps forward and backward", () => {
    expect(applyDragEnd(steps(), stepDrag("s1", "s3")).map((s) => s.id)).toEqual(["s2", "s3", "s1"]);
    expect(applyDragEnd(steps(), stepDrag("s3", "s1")).map((s) => s.id)).toEqual(["s3", "s1", "s2"]);
    expect(applyDragEnd(steps(), stepDrag("s2", "s1")).map((s) => s.id)).toEqual(["s2", "s1", "s3"]);
  });

  it("moves a field down and up within its step", () => {
    const down = applyDragEnd(steps(), fieldDrag("f1", "s1", { id: "f3", data: { current: { type: "field", stepId: "s1" } } }));
    expect(down[0]?.fields.map((f) => f.id)).toEqual(["f2", "f3", "f1"]);
    const up = applyDragEnd(steps(), fieldDrag("f3", "s1", { id: "f1", data: { current: { type: "field", stepId: "s1" } } }));
    expect(up[0]?.fields.map((f) => f.id)).toEqual(["f3", "f1", "f2"]);
  });

  it("moves a field across steps onto another field", () => {
    const out = applyDragEnd(steps(), fieldDrag("f2", "s1", { id: "f5", data: { current: { type: "field", stepId: "s2" } } }));
    expect(out[0]?.fields.map((f) => f.id)).toEqual(["f1", "f3"]);
    expect(out[1]?.fields.map((f) => f.id)).toEqual(["f4", "f2", "f5"]);
  });

  it("moves a field to the end of a step when dropped on the step", () => {
    const out = applyDragEnd(steps(), fieldDrag("f1", "s1", { id: "s3", data: { current: { type: "step" } } }));
    expect(out[0]?.fields.map((f) => f.id)).toEqual(["f2", "f3"]);
    expect(out[2]?.fields.map((f) => f.id)).toEqual(["f1"]);
  });

  it("unknown field or source step is a no-op", () => {
    const input = steps();
    expect(
      applyDragEnd(input, fieldDrag("missing", "s1", { id: "f1", data: { current: { type: "field", stepId: "s1" } } })),
    ).toBe(input);
    expect(
      applyDragEnd(input, fieldDrag("f1", "missing-step", { id: "f2", data: { current: { type: "field", stepId: "s1" } } })),
    ).toBe(input);
  });

  it("does not mutate the input steps when moving fields", () => {
    const input = steps();
    const out = applyDragEnd(input, fieldDrag("f1", "s1", { id: "f3", data: { current: { type: "field", stepId: "s1" } } }));
    expect(input[0]?.fields.map((f) => f.id)).toEqual(["f1", "f2", "f3"]);
    expect(out).not.toBe(input);
  });
});

describe("FormsDashboard list", () => {
  it("shows the common loading label while forms load", () => {
    renderForms();
    expect(screen.getByText(idMessages.Common.loading)).toBeInTheDocument();
  });

  it("empty list shows the no-forms note", () => {
    mocks.forms.current = [];
    renderForms();
    expect(screen.getByText(idMessages.Forms.noForms)).toBeInTheDocument();
  });

  it("renders rows with slug badge, count, and registrations link", () => {
    mocks.forms.current = [existingForm];
    renderForms();
    expect(screen.getByText("Sintesa 2026")).toBeInTheDocument();
    expect(screen.getByText("/sintesa-2026")).toBeInTheDocument();
    expect(screen.getByText(/3 pendaftar/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: new RegExp(idMessages.Forms.registrations) })).toHaveAttribute(
      "href",
      "/dashboard/forms/form1/registrations",
    );
  });

  it("copy link button copies the register url and toasts linkCopied", async () => {
    mocks.forms.current = [existingForm];
    const user = userEvent.setup();
    installClipboard();
    renderForms();
    await user.click(screen.getByRole("button", { name: idMessages.Forms.copyLink }));
    expect(mocks.clipboardWrite).toHaveBeenCalledWith(`${window.location.origin}/register/sintesa-2026`);
    expect(mocks.toastSuccess).toHaveBeenCalledWith(idMessages.Forms.linkCopied);
  });

  it("list status select calls setFormStatus and failure toasts", async () => {
    mocks.forms.current = [existingForm];
    const user = userEvent.setup();
    renderForms();
    await user.selectOptions(
      screen.getByLabelText(`${idMessages.Forms.status}: sintesa-2026`),
      "paused",
    );
    await waitFor(() =>
      expect(mocks.setStatus).toHaveBeenCalledWith({ id: "form1", status: "paused" }),
    );

    cleanup();
    mocks.setStatus.mockRejectedValue(new Error("status down"));
    renderForms();
    await user.selectOptions(
      screen.getByLabelText(`${idMessages.Forms.status}: sintesa-2026`),
      "archived",
    );
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("status down"));
  });
});

describe("FormsDashboard editor basics", () => {
  it("new form defaults: one required full_name field, save sends standalone payload without description", async () => {
    mocks.forms.current = [];
    const user = userEvent.setup();
    renderForms();
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Forms.newForm) }));
    const titleInput = screen.getByLabelText(`${idMessages.Forms.fieldLabel} (Title)`);
    await user.type(titleInput, "Form Baru");
    await user.type(screen.getByLabelText("Slug (URL)"), "form-baru");
    await user.click(screen.getByRole("button", { name: idMessages.Forms.saveForm }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const arg = mocks.upsert.mock.calls[0]?.[0] as {
      id?: string;
      form: Record<string, unknown> & { steps: Array<{ fields: Array<Record<string, unknown>> }> };
    };
    expect(arg.id).toBeUndefined();
    expect(arg.form.title).toEqual({ id: "Form Baru" });
    expect(arg.form.description).toBeUndefined();
    expect(arg.form.context).toBeUndefined();
    expect(arg.form.steps).toHaveLength(1);
    expect(arg.form.steps[0]?.fields[0]).toMatchObject({ key: "full_name", required: true, type: "text" });
    expect(mocks.toastSuccess).toHaveBeenCalledWith(idMessages.Forms.saveForm);
  });

  it("selecting an existing form seeds basics including window and context", async () => {
    const withWindow = {
      ...existingForm,
      opensAt: Date.UTC(2027, 0, 1, 3, 0, 0),
      closesAt: Date.UTC(2027, 1, 1, 3, 0, 0),
    };
    mocks.forms.current = [withWindow];
    const user = userEvent.setup();
    renderForms();
    await user.click(screen.getByRole("button", { name: "Sintesa 2026" }));
    expect(screen.getByLabelText(`${idMessages.Forms.fieldLabel} (Title)`)).toHaveValue("Sintesa 2026");
    expect(screen.getByLabelText("Slug (URL)")).toHaveValue("sintesa-2026");
    expect(screen.getByLabelText(idMessages.Forms.quota)).toHaveValue(100);
    expect(screen.getByLabelText(idMessages.Forms.description)).toHaveValue("Deskripsi sintesa");
    expect(screen.getByLabelText(idMessages.Forms.contextSlug)).toHaveValue("acaraku");
    const opens = screen.getByLabelText(new RegExp(idMessages.Forms.opens)) as HTMLInputElement;
    expect(opens.value).toContain("2027-01-01");
  });

  it("context event with ref and window edits flow into the save payload", async () => {
    mocks.forms.current = [existingForm];
    const user = userEvent.setup();
    renderForms();
    await user.click(screen.getByRole("button", { name: "Sintesa 2026" }));
    await user.clear(screen.getByLabelText(idMessages.Forms.quota));
    await user.type(screen.getByLabelText(idMessages.Forms.quota), "250");
    await user.click(screen.getByRole("button", { name: idMessages.Forms.saveForm }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const arg = mocks.upsert.mock.calls[0]?.[0] as {
      form: { quota: number; context?: unknown; description?: unknown };
    };
    expect(arg.form.quota).toBe(250);
    expect(arg.form.context).toEqual({ kind: "event", refId: "acaraku" });
    expect(arg.form.description).toEqual({ id: "Deskripsi sintesa" });
  });

  it("save failure toasts the server validation message", async () => {
    mocks.forms.current = [];
    mocks.upsert.mockRejectedValue(new Error("slug: invalid format"));
    const user = userEvent.setup();
    renderForms();
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Forms.newForm) }));
    await user.click(screen.getByRole("button", { name: idMessages.Forms.saveForm }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("slug: invalid format"));
  });
});

describe("FormsDashboard steps and fields", () => {
  async function openExisting(user: ReturnType<typeof userEvent.setup>) {
    mocks.forms.current = [existingForm];
    renderForms();
    await user.click(screen.getByRole("button", { name: "Sintesa 2026" }));
  }

  it("adds and deletes steps", async () => {
    const user = userEvent.setup();
    await openExisting(user);
    expect(screen.getAllByLabelText(idMessages.Forms.stepTitle)).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Forms.addStep) }));
    expect(screen.getAllByLabelText(idMessages.Forms.stepTitle)).toHaveLength(3);
    const stepDelete = screen.getAllByRole("button", { name: idMessages.Forms.deleteStep });
    await user.click(stepDelete.at(-1)!);
    expect(screen.getAllByLabelText(idMessages.Forms.stepTitle)).toHaveLength(2);
  });

  it("step title editing flows into the save payload", async () => {
    const user = userEvent.setup();
    await openExisting(user);
    const titleInput = screen.getAllByLabelText(idMessages.Forms.stepTitle)[0] as HTMLInputElement;
    await user.clear(titleInput);
    await user.type(titleInput, "Identitas Peserta");
    await user.click(screen.getByRole("button", { name: idMessages.Forms.saveForm }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const arg = mocks.upsert.mock.calls[0]?.[0] as { form: { steps: Array<{ title: { id: string } }> } };
    expect(arg.form.steps[0]?.title.id).toBe("Identitas Peserta");
  });

  it("adding a field appends a blank row that auto-derives its key from the label", async () => {
    const user = userEvent.setup();
    await openExisting(user);
    await user.click(screen.getAllByRole("button", { name: new RegExp(idMessages.Forms.addField) })[0]!);
    // Expand the new field row (its summary button shows the default label).
    await user.click(screen.getByRole("button", { name: /Field baru/ }));
    const labelInput = screen.getByLabelText(idMessages.Forms.fieldLabel);
    await user.clear(labelInput);
    await user.type(labelInput, "Nama Ibu Kandung");
    expect(screen.getByLabelText(idMessages.Forms.fieldKey)).toHaveValue("nama_ibu_kandung");
  });

  it("a manually edited key is not overwritten by later label edits", async () => {
    const user = userEvent.setup();
    await openExisting(user);
    await user.click(screen.getAllByRole("button", { name: new RegExp(idMessages.Forms.addField) })[0]!);
    await user.click(screen.getByRole("button", { name: /Field baru/ }));
    const keyInput = screen.getByLabelText(idMessages.Forms.fieldKey);
    await user.type(keyInput, "custom_key");
    await user.type(screen.getByLabelText(idMessages.Forms.fieldLabel), "Label Apa Pun");
    expect(keyInput).toHaveValue("custom_key");
  });

  it("choice field options text parses into value/label pairs on save", async () => {
    const user = userEvent.setup();
    await openExisting(user);
    // Expand the existing ukuran select field.
    await user.click(screen.getByRole("button", { name: /Ukuran kaos/ }));
    expect(screen.getByLabelText(idMessages.Forms.options)).toHaveValue("m|Sedang|\nl|Besar|");
    await user.clear(screen.getByLabelText(idMessages.Forms.options));
    await user.type(
      screen.getByLabelText(idMessages.Forms.options),
      "s|Sangat Kecil|Extra Small\nxl|Ekstra Besar|Extra Large\nXXL",
    );
    await user.click(screen.getByRole("button", { name: idMessages.Forms.saveForm }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const arg = mocks.upsert.mock.calls[0]?.[0] as {
      form: { steps: Array<{ fields: Array<{ key: string; options?: Array<{ value: string; label: { id: string; en?: string } }> }> }> };
    };
    const ukuran = arg.form.steps[0]?.fields.find((f) => f.key === "ukuran");
    expect(ukuran?.options).toEqual([
      { value: "s", label: { id: "Sangat Kecil", en: "Extra Small" } },
      { value: "xl", label: { id: "Ekstra Besar", en: "Extra Large" } },
      { value: "XXL", label: { id: "" } },
    ]);
  });

  it("required switch toggles the field in the payload", async () => {
    const user = userEvent.setup();
    await openExisting(user);
    await user.click(screen.getByRole("button", { name: /Ukuran kaos/ }));
    const requiredSwitch = screen.getByRole("switch", { name: idMessages.Forms.required });
    expect(requiredSwitch).toHaveAttribute("data-state", "unchecked");
    await user.click(requiredSwitch);
    await user.click(screen.getByRole("button", { name: idMessages.Forms.saveForm }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const arg = mocks.upsert.mock.calls[0]?.[0] as {
      form: { steps: Array<{ fields: Array<{ key: string; required: boolean }> }> };
    };
    expect(arg.form.steps[0]?.fields.find((f) => f.key === "ukuran")?.required).toBe(true);
  });
});

describe("FormsDashboard settings sections", () => {
  async function openExisting(user: ReturnType<typeof userEvent.setup>) {
    mocks.forms.current = [existingForm];
    renderForms();
    await user.click(screen.getByRole("button", { name: "Sintesa 2026" }));
  }

  it("step timeout and unique fields flow into settings", async () => {
    const user = userEvent.setup();
    await openExisting(user);
    await user.clear(screen.getByLabelText(idMessages.Forms.stepTimeout));
    await user.type(screen.getByLabelText(idMessages.Forms.stepTimeout), "30");
    const uniqueCheckbox = screen.getByLabelText("ukuran", { exact: false });
    await user.click(uniqueCheckbox);
    await user.click(screen.getByRole("button", { name: idMessages.Forms.saveForm }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const arg = mocks.upsert.mock.calls[0]?.[0] as {
      form: { settings: { stepTimeoutSec: number; uniqueFieldKeys: string[] } };
    };
    expect(arg.form.settings.stepTimeoutSec).toBe(30);
    expect(arg.form.settings.uniqueFieldKeys).toContain("ukuran");
    expect(arg.form.settings.uniqueFieldKeys).toContain("full_name");
  });

  it("document verification switch adds defaults and AI flag flows through", async () => {
    const user = userEvent.setup();
    await openExisting(user);
    await user.click(screen.getByRole("switch", { name: idMessages.Forms.enableDocumentVerification }));
    expect(screen.getByLabelText(idMessages.Forms.maxAttempts)).toBeInTheDocument();
    await user.click(screen.getByRole("switch", { name: idMessages.Forms.aiVerification }));
    await user.click(screen.getByRole("button", { name: idMessages.Forms.saveForm }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const arg = mocks.upsert.mock.calls[0]?.[0] as {
      form: { settings: { documentVerification?: Record<string, unknown> } };
    };
    expect(arg.form.settings.documentVerification).toMatchObject({
      aiVerify: true,
      maxAttempts: 3,
      timeoutSec: 3600,
    });
    expect((arg.form.settings.documentVerification?.title as { id: string }).id).toBe("Verifikasi identitas");
  });

  it("payment switch adds defaults; account rows edit and remove", async () => {
    const user = userEvent.setup();
    await openExisting(user);
    await user.click(screen.getByRole("switch", { name: idMessages.Forms.enablePayment }));
    expect(screen.getByLabelText(idMessages.Forms.feeIdr)).toHaveValue(150000);
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Forms.account) }));
    await user.type(screen.getByPlaceholderText(idMessages.Forms.bank), "BNI");
    await user.type(screen.getByPlaceholderText(idMessages.Forms.accountNumber), "12345");
    await user.type(screen.getByPlaceholderText(idMessages.Forms.accountHolder), "Bendahara OSIS");
    await user.click(screen.getByRole("button", { name: idMessages.Forms.saveForm }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    let arg = mocks.upsert.mock.calls[0]?.[0] as {
      form: { settings: { payment?: { feeIDR: number; accounts: Array<Record<string, string>> } } };
    };
    expect(arg.form.settings.payment?.accounts).toEqual([
      { bankName: "BNI", accountNumber: "12345", accountHolder: "Bendahara OSIS" },
    ]);

    cleanup();
    mocks.upsert.mockClear();
    await openExisting(user);
    await user.click(screen.getByRole("switch", { name: idMessages.Forms.enablePayment }));
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Forms.account) }));
    await user.click(screen.getByRole("button", { name: idMessages.Forms.removeAccount }));
    await user.click(screen.getByRole("button", { name: idMessages.Forms.saveForm }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    arg = mocks.upsert.mock.calls[0]?.[0] as typeof arg;
    expect(arg.form.settings.payment?.accounts).toEqual([]);
  });

  it("assignment switch parses class and gate lines into the payload", async () => {
    const user = userEvent.setup();
    await openExisting(user);
    await user.click(screen.getByRole("switch", { name: idMessages.Forms.enableAssignment }));
    await user.type(screen.getByLabelText(idMessages.Forms.classesLines), "XII-A|30\nXII-B");
    await user.type(screen.getByLabelText(idMessages.Forms.gatesLines), "Utara|100");
    await user.click(screen.getByRole("button", { name: idMessages.Forms.saveForm }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const arg = mocks.upsert.mock.calls[0]?.[0] as {
      form: { settings: { assignment?: { classes: unknown[]; gates: unknown[] } } };
    };
    expect(arg.form.settings.assignment).toEqual({
      classes: [
        { name: "XII-A", max: 30 },
        { name: "XII-B", max: 0 },
      ],
      gates: [{ name: "Utara", max: 100 }],
    });
  });

  it("identity selects offer field keys and update settings", async () => {
    const user = userEvent.setup();
    await openExisting(user);
    await user.selectOptions(
      screen.getByLabelText(`${idMessages.Forms.identityFields} (name)`),
      "school_origin",
    );
    await user.click(screen.getByRole("button", { name: idMessages.Forms.saveForm }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const arg = mocks.upsert.mock.calls[0]?.[0] as {
      form: { settings: { identityFieldKeys: { name: string } } };
    };
    expect(arg.form.settings.identityFieldKeys.name).toBe("school_origin");
  });
});

describe("FormsDashboard preview", () => {
  it("preview tab renders the selected step through FormRenderer and switches steps", async () => {
    mocks.forms.current = [existingForm];
    const user = userEvent.setup();
    renderForms();
    await user.click(screen.getByRole("button", { name: "Sintesa 2026" }));
    await user.click(screen.getByRole("tab", { name: idMessages.Forms.preview }));
    expect(screen.getByLabelText(/Nama lengkap/)).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: idMessages.Forms.preview }).length).toBeGreaterThan(0);
    await user.selectOptions(screen.getByRole("combobox", { name: idMessages.Forms.preview }), "1");
    expect(screen.getByLabelText(/Asal sekolah/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Nama lengkap/)).not.toBeInTheDocument();
  });
});

describe("FormsDashboard builder completeness", () => {
  async function openExisting(user: ReturnType<typeof userEvent.setup>) {
    renderForms();
    await user.click(screen.getByRole("button", { name: "Sintesa 2026" }));
  }

  it("context picker offers real event slugs and saves the chosen ref", async () => {
    mocks.forms.current = [existingForm];
    mocks.adminEvents.current = [
      { _id: "ev1", translations: [{ locale: "id", slug: "acara-baru", title: "Acara Baru" }] },
    ];
    const user = userEvent.setup();
    await openExisting(user);
    await user.selectOptions(screen.getByLabelText(idMessages.Forms.contextSlug), "acara-baru");
    await user.click(screen.getByRole("button", { name: idMessages.Forms.saveForm }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const arg = mocks.upsert.mock.calls[0]?.[0] as {
      form: { context?: { kind: string; refId?: string } };
    };
    expect(arg.form.context).toEqual({ kind: "event", refId: "acara-baru" });
  });

  it("field validation bounds flow into the save payload", async () => {
    mocks.forms.current = [existingForm];
    const user = userEvent.setup();
    await openExisting(user);
    await user.click(screen.getByRole("button", { name: /Nama lengkap/ }));
    await user.type(screen.getByLabelText(idMessages.Forms.minLength), "3");
    await user.type(screen.getByLabelText(idMessages.Forms.maxLength), "20");
    await user.click(screen.getByRole("button", { name: idMessages.Forms.saveForm }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const arg = mocks.upsert.mock.calls[0]?.[0] as {
      form: { steps: Array<{ fields: Array<Record<string, unknown>> }> };
    };
    expect(arg.form.steps[0]?.fields[0]?.validation).toEqual({ minLength: 3, maxLength: 20 });
  });

  it("special-needs assignment edits flow into settings", async () => {
    mocks.forms.current = [existingForm];
    const user = userEvent.setup();
    await openExisting(user);
    await user.click(screen.getByRole("switch", { name: idMessages.Forms.enableAssignment }));
    await user.click(screen.getByRole("switch", { name: idMessages.Forms.specialNeeds }));
    await user.type(screen.getByLabelText(idMessages.Forms.specialNeedsValue), "Ya");
    await user.type(screen.getByLabelText(idMessages.Forms.specialNeedsClass), "Cue");
    await user.type(screen.getByLabelText(idMessages.Forms.specialNeedsGate), "Gate khusus");
    await user.click(screen.getByRole("button", { name: idMessages.Forms.saveForm }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const arg = mocks.upsert.mock.calls[0]?.[0] as {
      form: { settings: { assignment?: { specialNeeds?: Record<string, string> } } };
    };
    expect(arg.form.settings.assignment?.specialNeeds).toEqual({
      fieldKey: "full_name",
      value: "Ya",
      className: "Cue",
      gateName: "Gate khusus",
    });
  });

  it("event PDF upload stores the registered storage id", async () => {
    mocks.forms.current = [existingForm];
    mocks.uploadPdf.mockResolvedValue("pdf-storage-1");
    const user = userEvent.setup();
    await openExisting(user);
    await user.click(screen.getByRole("switch", { name: idMessages.Forms.enablePayment }));
    const file = new File(["%PDF"], "rundown.pdf", { type: "application/pdf" });
    await user.upload(screen.getByLabelText(idMessages.Forms.uploadEventPdf), file);
    await waitFor(() => expect(mocks.uploadPdf).toHaveBeenCalledWith(file));
    await user.click(screen.getByRole("button", { name: idMessages.Forms.saveForm }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const arg = mocks.upsert.mock.calls[0]?.[0] as {
      form: { settings: { eventPdfStorageId?: string } };
    };
    expect(arg.form.settings.eventPdfStorageId).toBe("pdf-storage-1");
  });
});

describe("FormsDashboard merch toggle", () => {
  it("toggling merchandise off flows into the save payload", async () => {
    mocks.forms.current = [existingForm];
    const user = userEvent.setup();
    renderForms();
    await user.click(screen.getByRole("button", { name: "Sintesa 2026" }));
    const merchSwitch = screen.getByRole("switch", { name: idMessages.Forms.merchEnabled });
    expect(merchSwitch).toHaveAttribute("aria-checked", "true");
    await user.click(merchSwitch);
    await user.click(screen.getByRole("button", { name: idMessages.Forms.saveForm }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const arg = mocks.upsert.mock.calls.at(-1)?.[0] as {
      form: { settings: { merchEnabled?: boolean } };
    };
    expect(arg.form.settings.merchEnabled).toBe(false);
  });
});
