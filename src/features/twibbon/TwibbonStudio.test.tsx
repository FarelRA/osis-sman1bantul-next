// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  clipboardWrite: vi.fn(),
  createObjectURL: vi.fn(),
  revokeObjectURL: vi.fn(),
  drawImage: vi.fn(),
  toDataURL: vi.fn(),
  failFrameLoad: false,
}));

vi.mock("react-easy-crop", () => ({
  default: ({
    image,
    zoom,
    onCropComplete,
  }: {
    image: string;
    zoom: number;
    onCropComplete: (area: unknown, pixels: unknown) => void;
  }) => (
    <div data-testid="cropper" data-image={image} data-zoom={zoom}>
      <button
        type="button"
        onClick={() =>
          onCropComplete(
            { x: 0, y: 0, width: 100, height: 100 },
            { x: 10, y: 20, width: 300, height: 300 },
          )
        }
      >
        Selesaikan crop
      </button>
    </div>
  ),
}));

import { TwibbonStudio } from "./TwibbonStudio";
import idMessages from "../../../messages/id.json";

class FakeImage {
  crossOrigin: string | null = null;
  naturalWidth = 800;
  naturalHeight = 600;
  onload: (() => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  #src = "";
  set src(value: string) {
    this.#src = value;
    queueMicrotask(() => {
      if (mocks.failFrameLoad && value.includes("frame")) {
        this.onerror?.(new Error("frame load failed"));
      } else {
        this.onload?.();
      }
    });
  }
  get src() {
    return this.#src;
  }
}

beforeEach(() => {
  mocks.clipboardWrite.mockReset();
  mocks.createObjectURL.mockReset();
  mocks.revokeObjectURL.mockReset();
  mocks.drawImage.mockReset();
  mocks.toDataURL.mockReset();
  mocks.failFrameLoad = false;
  mocks.clipboardWrite.mockResolvedValue(undefined);
  let counter = 0;
  mocks.createObjectURL.mockImplementation(() => `blob:photo-${++counter}`);
  mocks.toDataURL.mockReturnValue("data:image/png;base64,composed");
  vi.stubGlobal("Image", FakeImage);
  vi.stubGlobal("URL", {
    ...URL,
    createObjectURL: mocks.createObjectURL,
    revokeObjectURL: mocks.revokeObjectURL,
  });
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: mocks.clipboardWrite },
    configurable: true,
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: mocks.drawImage,
  } as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockImplementation(
    (type?: string) => mocks.toDataURL(type as never) as string,
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const props = {
  name: "Twibbon Sekolah",
  frameUrl: "https://files.example/frame.png",
  captionTemplate: "Halo, saya {nama} dari {kelas}! {tidakada}",
  fields: [
    { key: "nama", label: "Nama kamu", placeholder: "Tulis nama" },
    { key: "kelas", label: "Kelas", placeholder: "XII-A" },
  ],
};

function renderStudio() {
  return render(
    <NextIntlClientProvider locale="id" messages={idMessages}>
      <TwibbonStudio {...props} />
    </NextIntlClientProvider>,
  );
}

function installClipboard() {
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: mocks.clipboardWrite },
    configurable: true,
  });
}

async function uploadPhoto(user: ReturnType<typeof userEvent.setup>) {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  await user.upload(input, new File(["img"], "foto.jpg", { type: "image/jpeg" }));
}

describe("TwibbonStudio caption", () => {
  it("shows the frame preview and field inputs initially, no compose button", () => {
    renderStudio();
    expect(screen.getByRole("img")).toHaveAttribute("src", props.frameUrl);
    expect(screen.getByLabelText("Nama kamu")).toHaveAttribute("placeholder", "Tulis nama");
    expect(screen.getByLabelText("Kelas")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: new RegExp(idMessages.Twibbon.download) })).not.toBeInTheDocument();
  });

  it("keeps placeholders for empty and whitespace-only values, substitutes trimmed values", async () => {
    const user = userEvent.setup();
    renderStudio();
    expect(screen.getByText("Halo, saya {nama} dari {kelas}! {tidakada}")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Nama kamu"), "  Budi  ");
    await user.type(screen.getByLabelText("Kelas"), "   ");
    expect(screen.getByText("Halo, saya Budi dari {kelas}! {tidakada}")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Kelas"), "XII-A");
    expect(screen.getByText("Halo, saya Budi dari XII-A! {tidakada}")).toBeInTheDocument();
  });

  it("dollar patterns in values are inserted literally", async () => {
    const user = userEvent.setup();
    renderStudio();
    await user.type(screen.getByLabelText("Nama kamu"), "$&$`");
    expect(screen.getByText(/\$&\$`/)).toBeInTheDocument();
  });

  it("copy button writes the substituted caption and resets after 2s", async () => {
    vi.useFakeTimers();
    installClipboard();
    renderStudio();
    fireEvent.change(screen.getByLabelText("Nama kamu"), { target: { value: "Budi" } });
    fireEvent.change(screen.getByLabelText("Kelas"), { target: { value: "XII-A" } });
    fireEvent.click(screen.getByRole("button", { name: new RegExp(idMessages.Twibbon.copyCaption) }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(mocks.clipboardWrite).toHaveBeenCalledWith("Halo, saya Budi dari XII-A! {tidakada}");
    expect(screen.getByRole("button", { name: new RegExp(idMessages.Twibbon.copied) })).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(screen.getByRole("button", { name: new RegExp(idMessages.Twibbon.copyCaption) })).toBeInTheDocument();
  });

  it("clipboard failure leaves the button in copy state", async () => {
    mocks.clipboardWrite.mockRejectedValue(new Error("denied"));
    const user = userEvent.setup();
    installClipboard();
    renderStudio();
    await user.type(screen.getByLabelText("Nama kamu"), "Budi");
    await user.type(screen.getByLabelText("Kelas"), "XII-A");
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Twibbon.copyCaption) }));
    expect(screen.getByRole("button", { name: new RegExp(idMessages.Twibbon.copyCaption) })).toBeInTheDocument();
    expect(await screen.findByText(idMessages.Twibbon.copyFailed)).toBeInTheDocument();
  });
});

describe("TwibbonStudio compose flow", () => {
  it("uploading a photo shows the cropper and zoom control", async () => {
    const user = userEvent.setup();
    renderStudio();
    await uploadPhoto(user);
    const cropper = await screen.findByTestId("cropper");
    expect(cropper).toHaveAttribute("data-image", "blob:photo-1");
    expect(screen.getByLabelText("Zoom")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: new RegExp(idMessages.Twibbon.download) })).toBeInTheDocument();
  });

  it("zoom slider updates the cropper zoom", async () => {
    const user = userEvent.setup();
    renderStudio();
    await uploadPhoto(user);
    const slider = screen.getByLabelText("Zoom");
    await user.click(slider);
    // jsdom range handling: set value directly through fireEvent equivalent
    const { fireEvent } = await import("@testing-library/react");
    fireEvent.change(slider, { target: { value: "2" } });
    await waitFor(() =>
      expect(screen.getByTestId("cropper")).toHaveAttribute("data-zoom", "2"),
    );
  });

  it("compose draws the cropped photo and frame and shows the result download", async () => {
    const user = userEvent.setup();
    renderStudio();
    await uploadPhoto(user);
    await user.click(screen.getByRole("button", { name: "Selesaikan crop" }));
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Twibbon.download) }));
    await waitFor(() =>
      expect(screen.getByRole("link", { name: "twibbon-sekolah.png" }).getAttribute("href")).toMatch(
        /^data:image\/png;base64,/,
      ),
    );
    expect(screen.getByRole("link", { name: "twibbon-sekolah.png" })).toHaveAttribute("download", "twibbon-sekolah.png");
    expect(mocks.toDataURL).toHaveBeenCalledWith("image/png");
    expect(mocks.drawImage).toHaveBeenCalledTimes(2);
    // First draw: cropped source rect -> full frame; second: frame itself.
    const first = mocks.drawImage.mock.calls[0] as unknown[];
    expect(first.slice(1)).toEqual([10, 20, 300, 300, 0, 0, 800, 600]);
    const second = mocks.drawImage.mock.calls[1] as unknown[];
    expect(second.slice(1)).toEqual([0, 0, 800, 600]);
    expect(screen.getByAltText(idMessages.Twibbon.download)).toBeInTheDocument();
  });

  it("compose without a completed crop does nothing", async () => {
    const user = userEvent.setup();
    renderStudio();
    await uploadPhoto(user);
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Twibbon.download) }));
    await new Promise((r) => setTimeout(r, 30));
    expect(mocks.drawImage).not.toHaveBeenCalled();
    expect(screen.queryByRole("link", { name: "twibbon-sekolah.png" })).not.toBeInTheDocument();
  });

  it("frame load failure shows an alert instead of rejecting unhandled", async () => {
    mocks.failFrameLoad = true;
    const user = userEvent.setup();
    renderStudio();
    await uploadPhoto(user);
    await user.click(screen.getByRole("button", { name: "Selesaikan crop" }));
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Twibbon.download) }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "twibbon-sekolah.png" })).not.toBeInTheDocument();
  });

  it("choosing a new photo clears the previous result", async () => {
    const user = userEvent.setup();
    renderStudio();
    await uploadPhoto(user);
    await user.click(screen.getByRole("button", { name: "Selesaikan crop" }));
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Twibbon.download) }));
    expect(await screen.findByRole("link", { name: "twibbon-sekolah.png" })).toBeInTheDocument();
    await uploadPhoto(user);
    await waitFor(() =>
      expect(screen.queryByRole("link", { name: "twibbon-sekolah.png" })).not.toBeInTheDocument(),
    );
  });
});

describe("TwibbonStudio in-app browser gate", () => {
  it("shows the open-externally card with a copy-link action inside webviews", async () => {
    const original = Object.getOwnPropertyDescriptor(window.navigator, "userAgent");
    Object.defineProperty(window.navigator, "userAgent", {
      value: "Mozilla/5.0 Instagram 300.0",
      configurable: true,
    });
    try {
      const user = userEvent.setup();
      installClipboard();
      renderStudio();
      expect(screen.getByText(idMessages.Twibbon.openExternalTitle)).toBeInTheDocument();
      expect(screen.getByText(idMessages.Twibbon.openExternalBody)).toBeInTheDocument();
      expect(screen.queryByText(idMessages.Twibbon.uploadPhoto)).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Twibbon.copyUrl) }));
      await waitFor(() =>
        expect(mocks.clipboardWrite).toHaveBeenCalledWith(window.location.href),
      );
    } finally {
      if (original) Object.defineProperty(window.navigator, "userAgent", original);
    }
  });
});
