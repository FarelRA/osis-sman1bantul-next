// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  useQuery: vi.fn(),
}));

vi.mock("convex/react", () => ({
  useQuery: (...args: unknown[]) => mocks.useQuery(...args),
  useMutation: vi.fn(),
}));

import { StatusCheck } from "./StatusCheck";
import idMessages from "../../../messages/id.json";

afterEach(() => {
  cleanup();
  mocks.useQuery.mockReset();
});

function renderCheck(locale: "id" | "en" = "id", initialCode?: string) {
  return render(
    <NextIntlClientProvider locale={locale} messages={idMessages}>
      <StatusCheck locale={locale} initialCode={initialCode} />
    </NextIntlClientProvider>,
  );
}

describe("StatusCheck", () => {
  it("skips the query until a code is submitted", () => {
    mocks.useQuery.mockReturnValue(undefined);
    renderCheck();
    expect(mocks.useQuery).toHaveBeenCalledWith(expect.anything(), "skip");
    expect(screen.queryByText("Kode tidak ditemukan.")).not.toBeInTheDocument();
  });

  it("initial code queries immediately", () => {
    mocks.useQuery.mockReturnValue({ status: "verified", formTitle: { id: "Form Uji", en: "Trial Form" } });
    renderCheck("id", "REG-ABC1234567");
    expect(mocks.useQuery).toHaveBeenCalledWith(expect.anything(), { code: "REG-ABC1234567" });
    expect(screen.getByText("Form Uji")).toBeInTheDocument();
    expect(screen.getByText("Pendaftaran terverifikasi")).toBeInTheDocument();
  });

  it("shows not-found when the query resolves null for a submitted code", async () => {
    const user = userEvent.setup();
    mocks.useQuery.mockReturnValue(undefined);
    renderCheck();
    await user.type(screen.getByLabelText(/Kode pendaftaran/), "reg-xyz");
    mocks.useQuery.mockReturnValue(null);
    await user.click(screen.getByRole("button", { name: "Periksa" }));
    expect(mocks.useQuery).toHaveBeenLastCalledWith(expect.anything(), { code: "REG-XYZ" });
    expect(await screen.findByText("Kode tidak ditemukan.")).toBeInTheDocument();
  });

  it("trims and uppercases submitted codes", async () => {
    const user = userEvent.setup();
    mocks.useQuery.mockReturnValue(undefined);
    renderCheck();
    await user.type(screen.getByLabelText(/Kode pendaftaran/), "  reg-abc1234567 ");
    await user.click(screen.getByRole("button", { name: "Periksa" }));
    expect(mocks.useQuery).toHaveBeenLastCalledWith(expect.anything(), { code: "REG-ABC1234567" });
  });

  it.each([
    ["verified", "Pendaftaran terverifikasi"],
    ["rejected", "Pendaftaran ditolak"],
    ["expired", "Pendaftaran kedaluwarsa"],
    ["failed", "Pendaftaran gagal verifikasi"],
    ["awaiting_document", "Menunggu dokumen"],
    ["awaiting_payment_online", "Menunggu bukti pembayaran"],
    ["awaiting_payment_offline", "Menunggu pembayaran offline"],
    ["in_progress", "Sedang diisi"],
    ["status_aneh", "Sedang diisi"],
  ] as const)("maps status %s to its label", (status, label) => {
    mocks.useQuery.mockReturnValue({ status, formTitle: { id: "Form Uji" } });
    renderCheck("id", "REG-0000000001");
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it("picks the English form title in en locale with id fallback", () => {
    mocks.useQuery.mockReturnValue({ status: "verified", formTitle: { id: "Form Uji", en: "Trial Form" } });
    renderCheck("en", "REG-0000000001");
    expect(screen.getByText("Trial Form")).toBeInTheDocument();
    cleanup();
    mocks.useQuery.mockReturnValue({ status: "verified", formTitle: { id: "Form Uji" } });
    renderCheck("en", "REG-0000000001");
    expect(screen.getByText("Form Uji")).toBeInTheDocument();
  });
});
