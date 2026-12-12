// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  events: { current: undefined as unknown },
  forms: { current: [] as unknown },
  rsvps: { current: [] as unknown },
  upsert: vi.fn(),
  remove: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: (ref: unknown) => {
      const name = getFunctionName(ref as never);
      if (name === "content/events:listAdmin") return mocks.events.current;
      if (name === "forms/forms:listForms") return mocks.forms.current;
      if (name === "content/events:listRsvpsAdmin") return mocks.rsvps.current;
      throw new Error(`unexpected query ${name}`);
    },
    useMutation: (ref: unknown) => {
      const name = getFunctionName(ref as never);
      if (name === "content/events:upsert") return mocks.upsert;
      if (name === "content/events:remove") return mocks.remove;
      throw new Error(`unexpected mutation ${name}`);
    },
  };
});
vi.mock("sonner", () => ({ toast: { success: mocks.toastSuccess, error: mocks.toastError } }));
vi.mock("@/components/ui/select", async () => await import("@/test/selectMock"));
vi.mock("@/features/dashboard/useMediaUpload", async () => {
  const React = await import("react");
  return {
    useMediaUpload: () => ({ upload: vi.fn() }),
    ImageUploadField: ({ id, label }: { id: string; label: string }) =>
      React.createElement("button", { id, type: "button" }, label),
  };
});

import { EventsDashboard } from "./EventsDashboard";
import idMessages from "../../../messages/id.json";

const existingEvent = {
  _id: "ev1",
  _creationTime: 1,
  date: Date.UTC(2027, 0, 15, 3, 0, 0),
  location: "Lapangan",
  status: "upcoming",
  published: true,
  formSlug: "form-acara",
  rsvpEnabled: true,
  translations: [
    { _id: "t1", _creationTime: 1, eventId: "ev1", locale: "id", slug: "acara-satu", title: "Acara Satu", description: "Desc", contentMarkdown: "# Isi" },
  ],
};

beforeEach(() => {
  mocks.events.current = undefined;
  mocks.forms.current = [];
  mocks.rsvps.current = [];
  mocks.upsert.mockReset();
  mocks.remove.mockReset();
  mocks.toastSuccess.mockReset();
  mocks.toastError.mockReset();
  mocks.upsert.mockResolvedValue("ev-new");
  mocks.remove.mockResolvedValue(null);
});

afterEach(cleanup);

function renderEvents() {
  return render(
    <NextIntlClientProvider locale="id" messages={idMessages}>
      <EventsDashboard />
    </NextIntlClientProvider>,
  );
}

describe("EventsDashboard", () => {
  it("shows loading, then the empty hint when nothing is selected", () => {
    const view = renderEvents();
    expect(screen.getByText(idMessages.Admin.loading)).toBeInTheDocument();
    cleanup();
    mocks.events.current = [];
    view.unmount();
    renderEvents();
    expect(screen.getByText(idMessages.Admin.noEvents)).toBeInTheDocument();
  });

  it("lists events with published badges and seeds the editor on select", async () => {
    mocks.events.current = [existingEvent];
    const user = userEvent.setup();
    renderEvents();
    await user.click(screen.getByText("Acara Satu"));
    expect(screen.getByLabelText(idMessages.Admin.title)).toHaveValue("Acara Satu");
    expect(screen.getByLabelText(idMessages.Admin.location)).toHaveValue("Lapangan");
    expect(screen.getByLabelText(idMessages.Admin.formSlug)).toHaveValue("form-acara");
    const dateInput = screen.getByLabelText(idMessages.Admin.date) as HTMLInputElement;
    // Date seeded as a local datetime value for 2027-01-15 10:00 Jakarta.
    expect(dateInput.value).toContain("2027-01-15");
    expect(screen.getByRole("switch", { name: idMessages.Admin.published })).toHaveAttribute("data-state", "checked");
    expect(screen.getByRole("switch", { name: idMessages.Admin.rsvpEnabled })).toHaveAttribute("data-state", "checked");
  });

  it("new event save defaults the date a week out and picks formSlug from the picker", async () => {
    mocks.events.current = [];
    mocks.forms.current = [{ _id: "fx", slug: "form-baru" }];
    const user = userEvent.setup();
    renderEvents();
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Admin.newItem) }));
    await user.type(screen.getByLabelText(idMessages.Admin.title), "Acara Baru");
    await user.selectOptions(screen.getByLabelText(idMessages.Admin.formSlug), "form-baru");
    const before = Date.now();
    await user.click(screen.getByRole("button", { name: idMessages.Admin.save }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const arg = mocks.upsert.mock.calls[0]?.[0] as {
      id?: string;
      base: Record<string, unknown>;
      translations: Array<Record<string, unknown>>;
    };
    expect(arg.id).toBeUndefined();
    expect(arg.base.date as number).toBeGreaterThanOrEqual(before + 7 * 86400000 - 1000);
    expect(arg.base.date as number).toBeLessThanOrEqual(Date.now() + 7 * 86400000 + 1000);
    expect(arg.base.formSlug).toBe("form-baru");
    expect(arg.base.location).toBeUndefined();
    expect(arg.base.published).toBe(true);
    expect(arg.base.status).toBe("upcoming");
    expect(arg.translations).toHaveLength(1);
    expect(mocks.toastSuccess).toHaveBeenCalledWith(idMessages.Admin.saved);
  });

  it("lists RSVPs with attendance and guest counts for the selected event", async () => {
    mocks.events.current = [existingEvent];
    mocks.rsvps.current = [
      { _id: "r1", _creationTime: 2, eventId: "ev1", name: "Budi", attendance: "yes", guests: 2, phone: "0812", createdAt: 2 },
      { _id: "r2", _creationTime: 1, eventId: "ev1", name: "Sari", attendance: "no", guests: 1, createdAt: 1 },
    ];
    const user = userEvent.setup();
    renderEvents();
    await user.click(screen.getByText("Acara Satu"));
    expect(screen.getByText(idMessages.Admin.rsvps)).toBeInTheDocument();
    expect(screen.getByText("Budi")).toBeInTheDocument();
    expect(screen.getByText("Sari")).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`${idMessages.Rsvp.yes}: 1`))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: idMessages.Admin.rsvpExport })).toBeEnabled();
  });

  it("status select changes the saved status", async () => {
    mocks.events.current = [existingEvent];
    const user = userEvent.setup();
    renderEvents();
    await user.click(screen.getByText("Acara Satu"));
    const statusSelect = document.querySelector("select") as HTMLSelectElement;
    await user.selectOptions(statusSelect, "done");
    await user.click(screen.getByRole("button", { name: idMessages.Admin.save }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const arg = mocks.upsert.mock.calls[0]?.[0] as { base: { status: string } };
    expect(arg.base.status).toBe("done");
  });

  it("en translation included only with title or description", async () => {
    mocks.events.current = [existingEvent];
    const user = userEvent.setup();
    renderEvents();
    await user.click(screen.getByText("Acara Satu"));
    await user.click(screen.getByRole("tab", { name: "English" }));
    await user.type(screen.getByLabelText(idMessages.Admin.title), "One Event");
    await user.click(screen.getByRole("button", { name: idMessages.Admin.save }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const arg = mocks.upsert.mock.calls[0]?.[0] as { translations: Array<{ locale: string }> };
    expect(arg.translations.map((t) => t.locale)).toEqual(["id", "en"]);
  });

  it("delete flow removes the event after confirmation", async () => {
    mocks.events.current = [existingEvent];
    const user = userEvent.setup();
    renderEvents();
    await user.click(screen.getByText("Acara Satu"));
    await user.click(screen.getByRole("button", { name: idMessages.Admin.delete }));
    await user.click(screen.getByRole("button", { name: idMessages.Admin.confirmDelete }));
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith({ id: "ev1" }));
  });

  it("save failure toasts the error", async () => {
    mocks.events.current = [];
    mocks.upsert.mockRejectedValue(new Error("duplicate locale"));
    const user = userEvent.setup();
    renderEvents();
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Admin.newItem) }));
    await user.click(screen.getByRole("button", { name: idMessages.Admin.save }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("duplicate locale"));
  });
});
