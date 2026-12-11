// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  twibbons: { current: undefined as unknown },
  upsert: vi.fn(),
  remove: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: () => mocks.twibbons.current,
    useMutation: (ref: unknown) => {
      const name = getFunctionName(ref as never);
      if (name === "content/twibbons:upsert") return mocks.upsert;
      if (name === "content/twibbons:remove") return mocks.remove;
      throw new Error(`unexpected mutation ${name}`);
    },
  };
});
vi.mock("sonner", () => ({ toast: { success: mocks.toastSuccess, error: mocks.toastError } }));
vi.mock("@/features/dashboard/useMediaUpload", async () => {
  const React = await import("react");
  return {
    useMediaUpload: () => ({ upload: vi.fn() }),
    ImageUploadField: ({ id, label, onChange }: { id: string; label: string; onChange: (v: string) => void }) =>
      React.createElement(
        "button",
        { id, type: "button", onClick: () => onChange("frame-storage") },
        label,
      ),
  };
});

import { TwibbonsDashboard } from "./TwibbonsDashboard";
import idMessages from "../../../messages/id.json";

const existingTwibbon = {
  _id: "tw1",
  _creationTime: 1,
  frameStorageId: "frame-1",
  published: true,
  sortOrder: 2,
  translations: [
    {
      _id: "t1", _creationTime: 1, twibbonId: "tw1", locale: "id", slug: "siswi-2026",
      name: "Siswi 2026", captionTemplate: "Saya {nama}",
      fields: [{ key: "nama", label: "Nama", placeholder: "Nama kamu" }],
    },
  ],
};

beforeEach(() => {
  mocks.twibbons.current = undefined;
  mocks.upsert.mockReset();
  mocks.remove.mockReset();
  mocks.toastSuccess.mockReset();
  mocks.toastError.mockReset();
  mocks.upsert.mockResolvedValue("tw-new");
  mocks.remove.mockResolvedValue(null);
});

afterEach(cleanup);

function renderTwibbons() {
  return render(
    <NextIntlClientProvider locale="id" messages={idMessages}>
      <TwibbonsDashboard />
    </NextIntlClientProvider>,
  );
}

describe("TwibbonsDashboard", () => {
  it("shows loading while twibbons load", () => {
    renderTwibbons();
    expect(screen.getByText(idMessages.Admin.loading)).toBeInTheDocument();
  });

  it("lists twibbons and seeds fields on select", async () => {
    mocks.twibbons.current = [existingTwibbon];
    const user = userEvent.setup();
    renderTwibbons();
    await user.click(screen.getByText("Siswi 2026"));
    expect(screen.getByLabelText(idMessages.Admin.name)).toHaveValue("Siswi 2026");
    expect((document.getElementById("tw-caption") as HTMLTextAreaElement)).toHaveValue("Saya {nama}");
    expect(screen.getByPlaceholderText(idMessages.Admin.fieldKey)).toHaveValue("nama");
    expect(screen.getByPlaceholderText(idMessages.Admin.fieldLabel)).toHaveValue("Nama");
    expect(screen.getByPlaceholderText(idMessages.Admin.fieldPlaceholder)).toHaveValue("Nama kamu");
  });

  it("save without a frame is refused locally with the localized toast", async () => {
    mocks.twibbons.current = [];
    const user = userEvent.setup();
    renderTwibbons();
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Admin.newItem) }));
    await user.click(screen.getByRole("button", { name: idMessages.Admin.save }));
    expect(mocks.toastError).toHaveBeenCalledWith(idMessages.Admin.frameRequired);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("save with a frame sends base, fields, and en only with an en name", async () => {
    mocks.twibbons.current = [];
    const user = userEvent.setup();
    renderTwibbons();
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Admin.newItem) }));
    await user.click(screen.getByRole("button", { name: idMessages.Admin.frame }));
    await user.type(screen.getByLabelText(idMessages.Admin.name), "Twibbon Baru");
    await user.click(screen.getByRole("button", { name: idMessages.Admin.fields }));
    await user.type(screen.getByPlaceholderText(idMessages.Admin.fieldKey), "nama");
    await user.type(screen.getByPlaceholderText(idMessages.Admin.fieldLabel), "Nama");
    await user.type(screen.getByPlaceholderText(idMessages.Admin.fieldPlaceholder), "Isi nama");
    await user.click(screen.getByRole("button", { name: idMessages.Admin.save }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const arg = mocks.upsert.mock.calls[0]?.[0] as {
      base: Record<string, unknown>;
      translations: Array<Record<string, unknown>>;
    };
    expect(arg.base.frameStorageId).toBe("frame-storage");
    expect(arg.base.sortOrder).toBe(1);
    expect(arg.translations).toEqual([
      {
        locale: "id",
        slug: undefined,
        name: "Twibbon Baru",
        captionTemplate: "",
        fields: [{ key: "nama", label: "Nama", placeholder: "Isi nama" }],
      },
    ]);
    expect(mocks.toastSuccess).toHaveBeenCalledWith(idMessages.Admin.saved);
  });

  it("removing a field row drops it from the payload", async () => {
    mocks.twibbons.current = [existingTwibbon];
    const user = userEvent.setup();
    renderTwibbons();
    await user.click(screen.getByText("Siswi 2026"));
    const rowDelete = screen
      .getAllByRole("button", { name: idMessages.Admin.delete })
      .find((b) => b.getAttribute("data-slot") === "button");
    if (!rowDelete) throw new Error("field row delete button missing");
    await user.click(rowDelete);
    await waitFor(() =>
      expect(screen.queryByPlaceholderText(idMessages.Admin.fieldKey)).not.toBeInTheDocument(),
    );
    await user.click(screen.getByRole("button", { name: idMessages.Admin.save }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const arg = mocks.upsert.mock.calls[0]?.[0] as { translations: Array<{ fields: unknown[] }> };
    expect(arg.translations[0]?.fields).toEqual([]);
  });

  it("delete flow after confirmation", async () => {
    mocks.twibbons.current = [existingTwibbon];
    const user = userEvent.setup();
    renderTwibbons();
    await user.click(screen.getByText("Siswi 2026"));
    const deleteButtons = screen.getAllByRole("button", { name: idMessages.Admin.delete });
    await user.click(deleteButtons.at(-1)!);
    await user.click(screen.getByRole("button", { name: idMessages.Admin.confirmDelete }));
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith({ id: "tw1" }));
  });
});
