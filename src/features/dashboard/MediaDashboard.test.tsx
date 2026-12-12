// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  assets: { current: undefined as unknown },
  unused: { current: { count: 0, totalBytes: 0 } as unknown },
  queryArgs: [] as Array<Record<string, unknown>>,
  remove: vi.fn(),
  deleteUnused: vi.fn(),
  upload: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: (ref: unknown, args: Record<string, unknown>) => {
      const name = getFunctionName(ref as never);
      if (name === "media:listAssets") {
        mocks.queryArgs.push(args);
        return mocks.assets.current;
      }
      if (name === "media:listUnusedStorage") return mocks.unused.current;
      throw new Error(`unexpected query ${name}`);
    },
    useMutation: (ref: unknown) => {
      const name = getFunctionName(ref as never);
      if (name === "media:deleteAsset") return mocks.remove;
      if (name === "media:deleteUnusedStorage") return mocks.deleteUnused;
      throw new Error("unexpected mutation");
    },
  };
});
vi.mock("sonner", () => ({ toast: { success: mocks.toastSuccess, error: mocks.toastError } }));
vi.mock("@/features/dashboard/useMediaUpload", () => ({
  useMediaUpload: () => ({ upload: mocks.upload }),
}));

import { MediaDashboard } from "./MediaDashboard";
import idMessages from "../../../messages/id.json";

const imageAsset = {
  _id: "a1", _creationTime: 1, uploadedBy: "u1", storageId: "s1", name: "logo.webp",
  mimeType: "image/webp", size: 2048, createdAt: 1, url: "https://files.example/logo.webp",
};
const pdfAsset = {
  _id: "a2", _creationTime: 2, uploadedBy: "u1", storageId: "s2", name: "surat.pdf",
  mimeType: "application/pdf", size: 1024 * 1024, createdAt: 2, url: null,
};

beforeEach(() => {
  mocks.assets.current = undefined;
  mocks.unused.current = { count: 0, totalBytes: 0 };
  mocks.queryArgs = [];
  mocks.remove.mockReset();
  mocks.deleteUnused.mockReset();
  mocks.upload.mockReset();
  mocks.toastSuccess.mockReset();
  mocks.toastError.mockReset();
  mocks.remove.mockResolvedValue(null);
  mocks.deleteUnused.mockResolvedValue({ deleted: 3 });
  mocks.upload.mockResolvedValue("storage-x");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function renderMedia() {
  return render(
    <NextIntlClientProvider locale="id" messages={idMessages}>
      <MediaDashboard />
    </NextIntlClientProvider>,
  );
}

describe("MediaDashboard", () => {
  it("shows loading, then the empty note", () => {
    const view = renderMedia();
    expect(screen.getByText(idMessages.Admin.loading)).toBeInTheDocument();
    cleanup();
    view.unmount();
    mocks.assets.current = [];
    renderMedia();
    expect(screen.getByText(idMessages.Admin.noMedia)).toBeInTheDocument();
  });

  it("renders image assets with previews and pdf assets with a file placeholder", () => {
    mocks.assets.current = [imageAsset, pdfAsset];
    renderMedia();
    const img = screen.getByAltText("logo.webp");
    expect(img).toHaveAttribute("src", "https://files.example/logo.webp");
    expect(screen.getByText("surat.pdf")).toBeInTheDocument();
    expect(screen.getByText(/image\/webp · 2 KB/)).toBeInTheDocument();
    expect(screen.getByText(/application\/pdf · 1024 KB/)).toBeInTheDocument();
  });

  it("search text is trimmed before querying, blank becomes undefined", async () => {
    mocks.assets.current = [];
    const user = userEvent.setup();
    renderMedia();
    expect(mocks.queryArgs.at(-1)).toEqual({ search: undefined });
    await user.type(screen.getByLabelText(idMessages.Common.search), "   ");
    expect(mocks.queryArgs.at(-1)).toEqual({ search: undefined });
    await user.type(screen.getByLabelText(idMessages.Common.search), " logo ");
    await waitFor(() => expect(mocks.queryArgs.at(-1)).toEqual({ search: "logo" }));
  });

  it("uploading multiple files uploads sequentially and toasts once", async () => {
    mocks.assets.current = [];
    const user = userEvent.setup();
    const { container } = renderMedia();
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const f1 = new File(["a"], "a.jpg", { type: "image/jpeg" });
    const f2 = new File(["b"], "b.pdf", { type: "application/pdf" });
    await user.upload(input, [f1, f2]);
    await waitFor(() => expect(mocks.toastSuccess).toHaveBeenCalledWith(idMessages.Admin.saved));
    expect(mocks.upload).toHaveBeenCalledTimes(2);
    expect(mocks.upload.mock.calls[0]?.[0]).toBe(f1);
    expect(mocks.upload.mock.calls[1]?.[0]).toBe(f2);
  });

  it("a mid-list upload failure stops the rest and toasts", async () => {
    mocks.assets.current = [];
    mocks.upload.mockRejectedValueOnce(new Error("Upload failed (500)"));
    const user = userEvent.setup();
    const { container } = renderMedia();
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, [
      new File(["a"], "a.jpg", { type: "image/jpeg" }),
      new File(["b"], "b.jpg", { type: "image/jpeg" }),
    ]);
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("Upload failed (500)"));
    expect(mocks.upload).toHaveBeenCalledTimes(1);
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
  });

  it("delete asks for confirmation first", async () => {
    mocks.assets.current = [imageAsset];
    const confirmFn = vi.fn().mockReturnValue(false);
    vi.stubGlobal("confirm", confirmFn);
    const user = userEvent.setup();
    renderMedia();
    await user.click(screen.getByRole("button", { name: idMessages.Admin.delete }));
    expect(confirmFn).toHaveBeenCalledWith(idMessages.Admin.confirmDelete);
    expect(mocks.remove).not.toHaveBeenCalled();

    confirmFn.mockReturnValue(true);
    await user.click(screen.getByRole("button", { name: idMessages.Admin.delete }));
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith({ id: "a1" }));
  });

  it("unused files button is disabled at zero and sweeps after confirmation", async () => {
    mocks.assets.current = [imageAsset];
    const user = userEvent.setup();
    renderMedia();
    const trigger = screen.getByRole("button", { name: idMessages.Admin.deleteUnusedFiles });
    expect(trigger).toBeDisabled();

    cleanup();
    mocks.unused.current = { count: 3, totalBytes: 4096 };
    renderMedia();
    const enabled = screen.getByRole("button", { name: idMessages.Admin.deleteUnusedFiles });
    expect(enabled).toBeEnabled();
    await user.click(enabled);
    expect(mocks.deleteUnused).not.toHaveBeenCalled();
    const confirmName = idMessages.Admin.deleteUnusedConfirm.replace("{count}", "3");
    await user.click(screen.getByRole("button", { name: confirmName }));
    await waitFor(() => expect(mocks.deleteUnused).toHaveBeenCalledWith({}));
    expect(mocks.toastSuccess).toHaveBeenCalledWith(idMessages.Admin.saved);
  });

  it("unused files sweep failure toasts instead of rejecting", async () => {
    mocks.assets.current = [imageAsset];
    mocks.unused.current = { count: 1, totalBytes: 10 };
    mocks.deleteUnused.mockRejectedValue(new Error("sweep failed"));
    const user = userEvent.setup();
    renderMedia();
    await user.click(screen.getByRole("button", { name: idMessages.Admin.deleteUnusedFiles }));
    const confirmName = idMessages.Admin.deleteUnusedConfirm.replace("{count}", "1");
    await user.click(screen.getByRole("button", { name: confirmName }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("sweep failed"));
  });

  it("delete failure toasts instead of rejecting", async () => {
    mocks.assets.current = [imageAsset];
    vi.stubGlobal("confirm", vi.fn().mockReturnValue(true));
    mocks.remove.mockRejectedValue(new Error("storage backend down"));
    const user = userEvent.setup();
    renderMedia();
    await user.click(screen.getByRole("button", { name: idMessages.Admin.delete }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("storage backend down"));
  });
});
