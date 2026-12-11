// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/ui/select", async () => await import("@/test/selectMock"));

import { FormRenderer, fieldMessages, useRendererLocale } from "./FormRenderer";
import idMessages from "../../../messages/id.json";
import enMessages from "../../../messages/en.json";
import type { FieldDef, StepDef } from "@/convex/lib/validators";

afterEach(cleanup);

let seq = 0;
function makeField(partial: Partial<FieldDef> = {}): FieldDef {
  seq += 1;
  return {
    id: `f${seq}`,
    key: `field_${seq}`,
    label: { id: `Label ${seq}` },
    type: "text",
    required: false,
    ...partial,
  };
}

function makeStep(fields: FieldDef[]): StepDef {
  return { id: "step-1", title: { id: "Langkah" }, fields };
}

function renderForm(
  step: StepDef,
  opts: {
    locale?: "id" | "en";
    onSubmit?: (values: never) => void | Promise<void>;
    onValuesChange?: (values: never) => void;
    onFileSelected?: (key: string, file: File) => void | Promise<void>;
    defaultValues?: Record<string, unknown>;
    serverErrors?: Record<string, string>;
    filePreviews?: Record<string, string>;
    disabled?: boolean;
    submitLabel?: string | false;
  } = {},
) {
  const locale = opts.locale ?? "id";
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? enMessages : idMessages}>
      <FormRenderer
        step={step}
        locale={locale}
        onSubmit={(opts.onSubmit ?? vi.fn()) as never}
        onValuesChange={opts.onValuesChange as never}
        onFileSelected={opts.onFileSelected}
        defaultValues={opts.defaultValues as never}
        serverErrors={opts.serverErrors}
        filePreviews={opts.filePreviews}
        disabled={opts.disabled}
        submitLabel={opts.submitLabel === false ? undefined : (opts.submitLabel ?? "Lanjut")}
      />
    </NextIntlClientProvider>,
  );
}

describe("fieldMessages", () => {
  it("maps every register message key to its field-schema slot", () => {
    const calls: string[] = [];
    const out = fieldMessages(((k: string) => {
      calls.push(k);
      return `msg:${k}`;
    }) as never);
    expect(out).toEqual({
      required: "msg:requiredField",
      invalidEmail: "msg:invalidEmail",
      invalidPhone: "msg:invalidPhone",
      invalidNumber: "msg:invalidNumber",
      invalidOption: "msg:invalidOption",
      tooShort: "msg:tooShort",
      tooLong: "msg:tooLong",
      tooSmall: "msg:tooSmall",
      tooLarge: "msg:tooLarge",
      invalidDate: "msg:invalidDate",
    });
    expect(calls).toHaveLength(10);
  });
});

describe("useRendererLocale", () => {
  it("maps en to en and anything else to id", () => {
    const en = renderHook(() => useRendererLocale(), {
      wrapper: ({ children }) => (
        <NextIntlClientProvider locale="en" messages={enMessages}>
          {children}
        </NextIntlClientProvider>
      ),
    });
    expect(en.result.current).toBe("en");
    en.unmount();
    const id = renderHook(() => useRendererLocale(), {
      wrapper: ({ children }) => (
        <NextIntlClientProvider locale="id" messages={idMessages}>
          {children}
        </NextIntlClientProvider>
      ),
    });
    expect(id.result.current).toBe("id");
  });
});

describe("FormRenderer rendering", () => {
  it("renders localized label, required marker, help, and placeholder with default value", () => {
    const step = makeStep([
      makeField({
        key: "nama",
        label: { id: "Nama Lengkap", en: "Full Name" },
        required: true,
        placeholder: { id: "Tulis nama" },
        helpText: { id: "Sesuai kartu pelajar" },
      }),
    ]);
    renderForm(step, { defaultValues: { nama: "Budi" } });
    const input = screen.getByLabelText(/Nama Lengkap/);
    expect(input).toHaveValue("Budi");
    expect(input).toHaveAttribute("placeholder", "Tulis nama");
    expect(screen.getByText("Sesuai kartu pelajar")).toBeInTheDocument();
    expect(input).toHaveAccessibleDescription("Sesuai kartu pelajar");
  });

  it("falls back to Indonesian labels in en locale when en is missing", () => {
    const step = makeStep([
      makeField({ key: "nama", label: { id: "Nama Lengkap" } }),
      makeField({ key: "kota", label: { id: "Kota", en: "City" } }),
    ]);
    renderForm(step, { locale: "en" });
    expect(screen.getByLabelText("Nama Lengkap")).toBeInTheDocument();
    expect(screen.getByLabelText("City")).toBeInTheDocument();
  });

  it("renders textarea, number, date, email, and phone input types", () => {
    const step = makeStep([
      makeField({ key: "bio", label: { id: "Bio" }, type: "textarea" }),
      makeField({ key: "usia", label: { id: "Usia" }, type: "number" }),
      makeField({ key: "tgl", label: { id: "Tanggal" }, type: "date" }),
      makeField({ key: "email", label: { id: "Email" }, type: "email" }),
      makeField({ key: "wa", label: { id: "WhatsApp" }, type: "phone" }),
    ]);
    renderForm(step);
    expect(screen.getByLabelText("Bio").tagName).toBe("TEXTAREA");
    expect(screen.getByLabelText("Usia")).toHaveAttribute("type", "number");
    expect(screen.getByLabelText("Tanggal")).toHaveAttribute("type", "date");
    expect(screen.getByLabelText(/Email/)).toHaveAttribute("type", "email");
    expect(screen.getByLabelText(/WhatsApp/)).toHaveAttribute("type", "tel");
  });

  it("renders select options with localized labels and submits the chosen value", async () => {
    const onSubmit = vi.fn();
    const step = makeStep([
      makeField({
        key: "ukuran",
        label: { id: "Ukuran" },
        type: "select",
        required: true,
        options: [
          { value: "m", label: { id: "Sedang" } },
          { value: "l", label: { id: "Besar", en: "Large" } },
        ],
      }),
    ]);
    const user = userEvent.setup();
    renderForm(step, { locale: "en", onSubmit });
    const select = screen.getByLabelText(/Ukuran/);
    await user.selectOptions(select, "l");
    await user.click(screen.getByRole("button", { name: "Lanjut" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({ ukuran: "l" });
  });

  it("renders radio options and submits the selection", async () => {
    const onSubmit = vi.fn();
    const step = makeStep([
      makeField({
        key: "jk",
        label: { id: "Jenis" },
        type: "radio",
        required: true,
        options: [
          { value: "p", label: { id: "Putra" } },
          { value: "l", label: { id: "Putri" } },
        ],
      }),
    ]);
    const user = userEvent.setup();
    renderForm(step, { onSubmit });
    await user.click(screen.getByRole("radio", { name: /Putri/ }));
    await user.click(screen.getByRole("button", { name: "Lanjut" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({ jk: "l" });
  });

  it("checkbox toggles accumulate and remove values", async () => {
    const onSubmit = vi.fn();
    const step = makeStep([
      makeField({
        key: "hobi",
        label: { id: "Hobi" },
        type: "checkbox",
        options: [
          { value: "a", label: { id: "Baca" } },
          { value: "b", label: { id: "Lari" } },
        ],
      }),
    ]);
    const user = userEvent.setup();
    renderForm(step, { onSubmit });
    await user.click(screen.getByRole("checkbox", { name: /Baca/ }));
    await user.click(screen.getByRole("checkbox", { name: /Lari/ }));
    await user.click(screen.getByRole("checkbox", { name: /Baca/ }));
    await user.click(screen.getByRole("button", { name: "Lanjut" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({ hobi: ["b"] });
  });

  it("omits the submit button when no label is given", () => {
    renderForm(makeStep([makeField({ key: "nama", label: { id: "Nama" } })]), { submitLabel: false });
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("disabled renders inputs and submit disabled", () => {
    renderForm(makeStep([makeField({ key: "nama", label: { id: "Nama" } })]), { disabled: true });
    expect(screen.getByLabelText("Nama")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Lanjut" })).toBeDisabled();
  });
});

describe("FormRenderer submission and errors", () => {
  it("blocks invalid email with the localized message and aria wiring", async () => {
    const onSubmit = vi.fn();
    const step = makeStep([
      makeField({ key: "email", label: { id: "Email" }, type: "email", required: true }),
    ]);
    const user = userEvent.setup();
    renderForm(step, { onSubmit });
    await user.type(screen.getByLabelText(/Email/), "bukan-email");
    await user.click(screen.getByRole("button", { name: "Lanjut" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(idMessages.Register.invalidEmail);
    expect(onSubmit).not.toHaveBeenCalled();
    const input = screen.getByLabelText(/Email/);
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAttribute("aria-describedby", "field-email-error");
  });

  it("applies serverErrors as alerts linked to their inputs", async () => {
    const step = makeStep([
      makeField({ key: "whatsapp", label: { id: "WhatsApp" }, type: "phone", required: true }),
    ]);
    renderForm(step, { serverErrors: { whatsapp: "duplicate" } });
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("duplicate");
    expect(screen.getByLabelText(/WhatsApp/)).toHaveAttribute("aria-describedby", "field-whatsapp-error");
  });

  it("calls onValuesChange with current values on change (autosave wiring)", async () => {
    const onValuesChange = vi.fn();
    const step = makeStep([makeField({ key: "nama", label: { id: "Nama" } })]);
    const user = userEvent.setup();
    renderForm(step, { onValuesChange });
    await user.type(screen.getByLabelText("Nama"), "Budi");
    await waitFor(() => expect(onValuesChange).toHaveBeenCalled());
    const last = onValuesChange.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(last).toMatchObject({ nama: "Budi" });
  });

  it("number input clears to undefined when emptied", async () => {
    const onSubmit = vi.fn();
    const step = makeStep([makeField({ key: "usia", label: { id: "Usia" }, type: "number" })]);
    const user = userEvent.setup();
    renderForm(step, { onSubmit, defaultValues: { usia: 12 } });
    const input = screen.getByLabelText("Usia");
    await user.clear(input);
    await user.click(screen.getByRole("button", { name: "Lanjut" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    const values = onSubmit.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(values.usia).toBeUndefined();
  });
});

describe("FormRenderer file fields", () => {
  const fileStep = () =>
    makeStep([
      makeField({ key: "berkas", label: { id: "Berkas" }, type: "file", required: true }),
    ]);

  it("uploading a file calls onFileSelected and submits the sentinel value", async () => {
    const onFileSelected = vi.fn().mockResolvedValue(undefined);
    const onSubmit = vi.fn();
    const user = userEvent.setup();
    renderForm(fileStep(), { onSubmit, onFileSelected });
    const file = new File(["x"], "foto.jpg", { type: "image/jpeg" });
    await user.upload(screen.getByLabelText(/Berkas/), file);
    expect(onFileSelected).toHaveBeenCalledWith("berkas", file);
    await user.click(screen.getByRole("button", { name: "Lanjut" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({ berkas: "__uploaded__" });
  });

  it("file input is disabled without an onFileSelected handler (builder preview)", () => {
    renderForm(fileStep());
    expect(screen.getByLabelText(/Berkas/)).toBeDisabled();
  });

  it("shows the existing file preview image when provided", () => {
    renderForm(fileStep(), {
      onFileSelected: vi.fn(),
      filePreviews: { berkas: "https://files.example/berkas.jpg" },
    });
    const img = document.querySelector('img[src="https://files.example/berkas.jpg"]');
    expect(img).not.toBeNull();
  });
});
