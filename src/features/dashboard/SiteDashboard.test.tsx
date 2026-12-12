// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rows: { current: undefined as unknown },
  upsert: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: () => mocks.rows.current,
    useMutation: (ref: unknown) => {
      if (getFunctionName(ref as never) === "content/site:upsert") return mocks.upsert;
      throw new Error("unexpected mutation");
    },
  };
});
vi.mock("sonner", () => ({ toast: { success: mocks.toastSuccess, error: mocks.toastError } }));

import { SiteDashboard } from "./SiteDashboard";
import idMessages from "../../../messages/id.json";

const rows = [
  {
    _id: "s1", _creationTime: 1, locale: "id", name: "OSIS ID", tagline: "Tagline ID",
    vision: "Visi ID", contact: { email: "id@example.com", instagram: "@osisid" },
  },
  {
    _id: "s2", _creationTime: 2, locale: "en", name: "OSIS EN",
    contact: { whatsapp: "+62812" },
  },
];

beforeEach(() => {
  mocks.rows.current = undefined;
  mocks.upsert.mockReset();
  mocks.toastSuccess.mockReset();
  mocks.toastError.mockReset();
  mocks.upsert.mockResolvedValue("s1");
});

afterEach(cleanup);

function renderSite() {
  return render(
    <NextIntlClientProvider locale="id" messages={idMessages}>
      <SiteDashboard />
    </NextIntlClientProvider>,
  );
}

describe("SiteDashboard", () => {
  it("shows loading while rows load", () => {
    renderSite();
    expect(screen.getByText(idMessages.Admin.loading)).toBeInTheDocument();
  });

  it("seeds both locales from rows, missing fields empty", async () => {
    mocks.rows.current = rows;
    const user = userEvent.setup();
    renderSite();
    expect(screen.getByLabelText(idMessages.Admin.name)).toHaveValue("OSIS ID");
    expect(screen.getByLabelText(idMessages.Admin.contactEmail)).toHaveValue("id@example.com");
    await user.click(screen.getByRole("tab", { name: "English" }));
    expect(screen.getByLabelText(idMessages.Admin.name)).toHaveValue("OSIS EN");
    expect(screen.getByLabelText(idMessages.Admin.whatsappUrl)).toHaveValue("+62812");
    expect(screen.getByLabelText(idMessages.Admin.contactEmail)).toHaveValue("");
  });

  it("later row updates do not clobber in-progress edits", async () => {
    mocks.rows.current = rows;
    const user = userEvent.setup();
    const view = renderSite();
    await user.type(screen.getByLabelText(idMessages.Admin.name), "X");
    mocks.rows.current = [{ ...rows[0]!, name: "Changed Server Side" }, rows[1]!];
    view.rerender(
      <NextIntlClientProvider locale="id" messages={idMessages}>
        <SiteDashboard />
      </NextIntlClientProvider>,
    );
    expect(screen.getByLabelText(idMessages.Admin.name)).toHaveValue("OSIS IDX");
  });

  it("save sends the active locale with empty strings converted to undefined", async () => {
    mocks.rows.current = rows;
    const user = userEvent.setup();
    renderSite();
    await user.clear(screen.getByLabelText(idMessages.Admin.tagline));
    await user.type(screen.getByLabelText(idMessages.Admin.vision), "Visi Baru");
    await user.click(screen.getByRole("button", { name: idMessages.Admin.save }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    expect(mocks.upsert).toHaveBeenCalledWith({
      locale: "id",
      name: "OSIS ID",
      tagline: undefined,
      vision: "Visi IDVisi Baru",
      mission: undefined,
      aboutMarkdown: undefined,
      address: undefined,
      activities: [],
      contact: {
        email: "id@example.com",
        instagram: "@osisid",
        tiktok: undefined,
        facebook: undefined,
        whatsapp: undefined,
      },
    });
    expect(mocks.toastSuccess).toHaveBeenCalledWith(idMessages.Admin.saved);
  });

  it("save on the en tab targets the en locale", async () => {
    mocks.rows.current = rows;
    const user = userEvent.setup();
    renderSite();
    await user.click(screen.getByRole("tab", { name: "English" }));
    await user.click(screen.getByRole("button", { name: idMessages.Admin.save }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const arg = mocks.upsert.mock.calls[0]?.[0] as { locale: string; name: string };
    expect(arg.locale).toBe("en");
    expect(arg.name).toBe("OSIS EN");
  });

  it("save failure toasts the error", async () => {
    mocks.rows.current = rows;
    mocks.upsert.mockRejectedValue(new Error("permission denied"));
    const user = userEvent.setup();
    renderSite();
    await user.click(screen.getByRole("button", { name: idMessages.Admin.save }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("permission denied"));
  });
});
