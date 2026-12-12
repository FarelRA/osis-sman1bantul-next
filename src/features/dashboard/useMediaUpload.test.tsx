// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  generateUploadUrl: vi.fn(),
  registerAsset: vi.fn(),
  getUrl: { current: undefined as unknown },
  fetch: vi.fn(),
  compress: vi.fn(),
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const byName: Record<string, unknown> = {
    "media:generateUploadUrl": mocks.generateUploadUrl,
    "media:registerAsset": mocks.registerAsset,
  };
  return {
    useQuery: (ref: unknown) => {
      const name = getFunctionName(ref as never);
      if (name === "media:getUrl") return mocks.getUrl.current;
      if (name === "users:getMe") return { role: "site_admin" };
      if (name === "media:listAssets") return [];
      return undefined;
    },
    useMutation: (ref: unknown) => byName[getFunctionName(ref as never)],
  };
});
vi.mock("browser-image-compression", () => ({
  default: (...args: unknown[]) => mocks.compress(...args),
}));

import { ImageUploadField, useMediaUpload } from "./useMediaUpload";
import idMessages from "../../../messages/id.json";

beforeEach(() => {
  for (const fn of [mocks.generateUploadUrl, mocks.registerAsset, mocks.fetch, mocks.compress]) {
    fn.mockReset();
  }
  mocks.getUrl.current = undefined;
  mocks.generateUploadUrl.mockResolvedValue("https://storage.example/upload");
  mocks.registerAsset.mockResolvedValue("asset-1");
  mocks.compress.mockImplementation(async (file: File) => file);
  mocks.fetch.mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ storageId: "storage-99" }),
  });
  vi.stubGlobal("fetch", mocks.fetch);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("useMediaUpload", () => {
  it("compresses images before posting and registers the asset", async () => {
    const { result } = renderHook(() => useMediaUpload());
    const file = new File(["img"], "foto.jpg", { type: "image/jpeg" });
    const compressed = new File(["small"], "foto.jpg", { type: "image/jpeg" });
    mocks.compress.mockResolvedValue(compressed);
    await expect(result.current.upload(file)).resolves.toBe("storage-99");
    expect(mocks.compress).toHaveBeenCalledWith(file, {
      maxSizeMB: 1,
      maxWidthOrHeight: 1920,
      useWebWorker: true,
    });
    expect(mocks.fetch).toHaveBeenCalledWith(
      "https://storage.example/upload",
      expect.objectContaining({ method: "POST", body: compressed }),
    );
    expect(mocks.registerAsset).toHaveBeenCalledWith({ storageId: "storage-99", name: "foto.jpg" });
  });

  it("does not compress non-image files", async () => {
    const { result } = renderHook(() => useMediaUpload());
    const file = new File(["pdf"], "surat.pdf", { type: "application/pdf" });
    await expect(result.current.upload(file)).resolves.toBe("storage-99");
    expect(mocks.compress).not.toHaveBeenCalled();
    expect(mocks.registerAsset).toHaveBeenCalledWith({ storageId: "storage-99", name: "surat.pdf" });
  });

  it("throws on a failed storage POST and does not register", async () => {
    mocks.fetch.mockResolvedValue({ ok: false, status: 413, json: async () => ({}) });
    const { result } = renderHook(() => useMediaUpload());
    await expect(
      result.current.upload(new File(["x"], "big.png", { type: "image/png" })),
    ).rejects.toThrow("Upload failed (413)");
    expect(mocks.registerAsset).not.toHaveBeenCalled();
  });

  it("propagates upload-url failures", async () => {
    mocks.generateUploadUrl.mockRejectedValue(new Error("Requires role: site_admin"));
    const { result } = renderHook(() => useMediaUpload());
    await expect(
      result.current.upload(new File(["x"], "a.pdf", { type: "application/pdf" })),
    ).rejects.toThrow(/Requires role/);
  });
});

function renderField(opts: {
  storageId?: string;
  onChange?: (v: string | undefined) => void;
}) {
  return render(
    <NextIntlClientProvider locale="id" messages={idMessages}>
      <ImageUploadField
        id="field-gambar"
        label="Gambar"
        storageId={opts.storageId as never}
        onChange={opts.onChange ?? vi.fn()}
      />
    </NextIntlClientProvider>,
  );
}

describe("ImageUploadField", () => {
  it("shows the upload button with the localized label and placeholder preview", () => {
    mocks.getUrl.current = undefined;
    renderField({});
    expect(screen.getByRole("button", { name: idMessages.Admin.upload })).toBeInTheDocument();
    expect(screen.getByLabelText("Gambar")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: idMessages.Admin.delete })).not.toBeInTheDocument();
  });

  it("shows the resolved image and a labeled clear button when a file exists", async () => {
    mocks.getUrl.current = "https://files.example/gambar.webp";
    const onChange = vi.fn();
    const user = userEvent.setup();
    renderField({ storageId: "s1", onChange });
    const img = document.querySelector('img[src="https://files.example/gambar.webp"]');
    expect(img).not.toBeNull();
    await user.click(screen.getByRole("button", { name: idMessages.Admin.delete }));
    expect(onChange).toHaveBeenCalledWith(undefined);
  });

  it("successful file selection uploads and reports the storage id", async () => {
    mocks.getUrl.current = undefined;
    const onChange = vi.fn();
    const user = userEvent.setup();
    renderField({ onChange });
    const file = new File(["x"], "baru.jpg", { type: "image/jpeg" });
    await user.upload(screen.getByLabelText("Gambar"), file);
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("storage-99"));
  });

  it("failed upload shows an alert and does not call onChange", async () => {
    mocks.fetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
    const onChange = vi.fn();
    const user = userEvent.setup();
    renderField({ onChange });
    await user.upload(screen.getByLabelText("Gambar"), new File(["x"], "gagal.jpg", { type: "image/jpeg" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Upload failed (500)");
    expect(onChange).not.toHaveBeenCalled();
  });
});
