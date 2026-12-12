// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ConfirmDeleteButton,
  FormSection,
  LocaleTabsList,
  SwitchField,
  TextField,
  TextareaField,
} from "./fields";
import idMessages from "../../../messages/id.json";

afterEach(cleanup);

function renderWithIntl(node: React.ReactNode) {
  return render(<NextIntlClientProvider locale="id" messages={idMessages}>{node}</NextIntlClientProvider>);
}

describe("dashboard fields", () => {
  it("TextField binds label, value, placeholder, and change events", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    renderWithIntl(<TextField id="f-nama" label="Nama" value="Budi" placeholder="Nama kamu" onChange={onChange} />);
    const input = screen.getByLabelText("Nama");
    expect(input).toHaveValue("Budi");
    expect(input).toHaveAttribute("placeholder", "Nama kamu");
    await user.type(input, "X");
    expect(onChange.mock.calls.at(-1)?.[0]).toBe("BudiX");
  });

  it("TextField passes through the input type", () => {
    renderWithIntl(<TextField id="f-tgl" label="Tanggal" type="datetime-local" value="" onChange={vi.fn()} />);
    expect(screen.getByLabelText("Tanggal")).toHaveAttribute("type", "datetime-local");
  });

  it("TextareaField renders rows and binds changes", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    renderWithIntl(<TextareaField id="f-bio" label="Bio" value="halo" rows={7} onChange={onChange} />);
    const area = screen.getByLabelText("Bio");
    expect(area.tagName).toBe("TEXTAREA");
    expect(area).toHaveAttribute("rows", "7");
    await user.type(area, "!");
    expect(onChange).toHaveBeenCalledWith("halo!");
  });

  it("SwitchField reflects checked state and toggles", async () => {
    const onCheckedChange = vi.fn();
    const user = userEvent.setup();
    renderWithIntl(<SwitchField id="f-pub" label="Terbit" checked={false} onCheckedChange={onCheckedChange} />);
    const sw = screen.getByRole("switch", { name: "Terbit" });
    expect(sw).toHaveAttribute("data-state", "unchecked");
    await user.click(sw);
    expect(onCheckedChange).toHaveBeenCalledWith(true);
  });

  it("FormSection renders its title as a heading with children", () => {
    renderWithIntl(
      <FormSection title="Konten">
        <p>isi bagian</p>
      </FormSection>,
    );
    expect(screen.getByRole("heading", { name: "Konten" })).toBeInTheDocument();
    expect(screen.getByText("isi bagian")).toBeInTheDocument();
  });

  it("LocaleTabsList offers both locales and reports changes", async () => {
    const onValueChange = vi.fn();
    const user = userEvent.setup();
    renderWithIntl(<LocaleTabsList value="id" onValueChange={onValueChange} />);
    expect(screen.getByRole("tab", { name: "Bahasa Indonesia" })).toHaveAttribute("data-state", "active");
    await user.click(screen.getByRole("tab", { name: "English" }));
    expect(onValueChange).toHaveBeenCalledWith("en");
  });

  it("ConfirmDeleteButton opens the dialog and confirms with a distinct accessible name", async () => {
    const onConfirm = vi.fn();
    const user = userEvent.setup();
    renderWithIntl(
      <ConfirmDeleteButton label="Hapus" confirmLabel="Hapus item ini secara permanen?" onConfirm={onConfirm} />,
    );
    await user.click(screen.getByRole("button", { name: "Hapus" }));
    expect(await screen.findByText("Hapus item ini secara permanen?")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: idMessages.Common.cancel })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Hapus item ini secara permanen?" }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
  });

  it("ConfirmDeleteButton disabled renders a disabled trigger and never opens", async () => {
    const onConfirm = vi.fn();
    const user = userEvent.setup();
    renderWithIntl(
      <ConfirmDeleteButton label="Hapus" confirmLabel="Hapus item ini secara permanen?" onConfirm={onConfirm} disabled />,
    );
    const trigger = screen.getByRole("button", { name: "Hapus" });
    expect(trigger).toBeDisabled();
    await user.click(trigger);
    expect(screen.queryByText("Hapus item ini secara permanen?")).not.toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("ConfirmDeleteButton cancel does not invoke the callback", async () => {
    const onConfirm = vi.fn();
    const user = userEvent.setup();
    renderWithIntl(
      <ConfirmDeleteButton label="Hapus" confirmLabel="Hapus item ini secara permanen?" onConfirm={onConfirm} />,
    );
    await user.click(screen.getByRole("button", { name: "Hapus" }));
    await user.click(await screen.findByRole("button", { name: idMessages.Common.cancel }));
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
