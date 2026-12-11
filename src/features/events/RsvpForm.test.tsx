// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ submit: vi.fn() }));

vi.mock("convex/react", () => ({
  useMutation: () => mocks.submit,
  useQuery: vi.fn(),
  useConvex: vi.fn(),
  useConvexAuth: () => ({ isAuthenticated: false }),
}));
vi.mock("@/components/ui/select", async () => await import("@/test/selectMock"));

import { RsvpForm } from "./RsvpForm";
import idMessages from "../../../messages/id.json";
import type { Id } from "@/convex/_generated/dataModel";

afterEach(() => {
  cleanup();
  mocks.submit.mockReset();
});

const eventId = "events:test" as unknown as Id<"events">;

function renderForm() {
  return render(
    <NextIntlClientProvider locale="id" messages={idMessages}>
      <RsvpForm eventId={eventId} />
    </NextIntlClientProvider>,
  );
}

async function fillValid(user: ReturnType<typeof userEvent.setup>, phone = "081234567890") {
  await user.type(screen.getByLabelText("Nama"), "Budi");
  await user.type(screen.getByLabelText("No. WhatsApp"), phone);
}

describe("RsvpForm", () => {
  beforeEach(() => {
    mocks.submit.mockResolvedValue("rsvp-id" as never);
  });

  it("renders fields and submits trimmed values, then shows the sent card", async () => {
    const user = userEvent.setup();
    renderForm();
    await fillValid(user);
    await user.type(screen.getByLabelText("Pesan (opsional)"), "  sampai jumpa  ");
    await user.click(screen.getByRole("button", { name: "Kirim RSVP" }));
    expect(mocks.submit).toHaveBeenCalledWith({
      eventId,
      name: "Budi",
      attendance: "yes",
      guests: 1,
      phone: "081234567890",
      message: "sampai jumpa",
    });
    expect(await screen.findByText("Terima kasih! RSVP kamu tercatat.")).toBeInTheDocument();
  });

  it("short name is rejected locally without calling the mutation", async () => {
    const user = userEvent.setup();
    renderForm();
    await user.type(screen.getByLabelText("Nama"), "B");
    await user.type(screen.getByLabelText("No. WhatsApp"), "0812");
    await user.click(screen.getByRole("button", { name: "Kirim RSVP" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nama wajib diisi.");
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it("phone is required for attendees but waived for attendance no", async () => {
    const user = userEvent.setup();
    renderForm();
    await user.type(screen.getByLabelText("Nama"), "Budi");
    await user.click(screen.getByRole("button", { name: "Kirim RSVP" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nomor WhatsApp wajib diisi");
    expect(mocks.submit).not.toHaveBeenCalled();

    await user.selectOptions(screen.getByLabelText("Kehadiran"), "no");
    await user.click(screen.getByRole("button", { name: "Kirim RSVP" }));
    expect(mocks.submit).toHaveBeenCalledWith(
      expect.objectContaining({ attendance: "no", phone: undefined }),
    );
  });

  it("clamps guest counts into 1..10 in the submitted payload", async () => {
    const user = userEvent.setup();
    const { container } = renderForm();
    await fillValid(user);
    const guests = screen.getByLabelText("Jumlah tamu");
    // fireEvent bypasses native max validation, exercising the payload clamp.
    fireEvent.change(guests, { target: { value: "99" } });
    const form = container.querySelector("form");
    if (!form) throw new Error("form missing");
    fireEvent.submit(form);
    expect(mocks.submit).toHaveBeenCalledWith(expect.objectContaining({ guests: 10 }));
  });

  it("mutation failures show the generic error, not the phone message", async () => {
    const user = userEvent.setup();
    mocks.submit.mockRejectedValue(new Error("server down"));
    renderForm();
    await fillValid(user);
    await user.click(screen.getByRole("button", { name: "Kirim RSVP" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Terjadi kesalahan. Coba lagi.");
    expect(alert).not.toHaveTextContent("Nomor WhatsApp wajib");
  });

  it("maybe attendance still requires a phone number", async () => {
    const user = userEvent.setup();
    renderForm();
    await user.type(screen.getByLabelText("Nama"), "Budi");
    await user.selectOptions(screen.getByLabelText("Kehadiran"), "maybe");
    await user.click(screen.getByRole("button", { name: "Kirim RSVP" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nomor WhatsApp wajib diisi");
    expect(mocks.submit).not.toHaveBeenCalled();
  });
});
