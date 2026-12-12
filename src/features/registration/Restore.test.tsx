// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  redeem: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("convex/react", () => ({
  useMutation: () => mocks.redeem,
  useQuery: vi.fn(),
}));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace, push: vi.fn() }),
  Link: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  usePathname: () => "/",
  redirect: vi.fn(),
  getPathname: ({ pathname }: { pathname: string }) => pathname,
}));

import { Restore } from "./Restore";
import idMessages from "../../../messages/id.json";

afterEach(() => {
  cleanup();
  localStorage.clear();
  mocks.redeem.mockReset();
  mocks.replace.mockReset();
});

function renderRestore() {
  return render(
    <NextIntlClientProvider locale="id" messages={idMessages}>
      <Restore token="token-abc" />
    </NextIntlClientProvider>,
  );
}

describe("Restore", () => {
  beforeEach(() => {
    mocks.redeem.mockResolvedValue({
      code: "REG-ABC1234567",
      claimToken: "claim baru",
      slug: "form-sintesa",
    });
  });

  it("redeems once, stores the claim, and navigates to the wizard", async () => {
    renderRestore();
    expect(screen.getByText(/Memulihkan pendaftaran/)).toBeInTheDocument();
    await vi.waitFor(() => {
      expect(mocks.redeem).toHaveBeenCalledTimes(1);
    });
    expect(mocks.redeem).toHaveBeenCalledWith({ token: "token-abc" });
    await vi.waitFor(() => {
      expect(mocks.replace).toHaveBeenCalledWith({
        pathname: "/register/[formSlug]",
        params: { formSlug: "form-sintesa" },
      });
    });
    expect(localStorage.getItem("osis:claim:form-sintesa")).toBe(
      JSON.stringify({ code: "REG-ABC1234567", claimToken: "claim baru" }),
    );
  });

  it("failed redemption shows an explaining error card instead of navigating", async () => {
    mocks.redeem.mockRejectedValue(new Error("invalid token"));
    renderRestore();
    expect(
      await screen.findByText(idMessages.Register.restoreFailed),
    ).toBeInTheDocument();
    expect(mocks.replace).not.toHaveBeenCalledWith("/");
    expect(localStorage.getItem("osis:claim:form-sintesa")).toBeNull();
  });

  it("a second render does not redeem twice (StrictMode-safe guard)", async () => {
    const view = renderRestore();
    await vi.waitFor(() => expect(mocks.replace).toHaveBeenCalledTimes(1));
    view.rerender(
      <NextIntlClientProvider locale="id" messages={idMessages}>
        <Restore token="token-abc" />
      </NextIntlClientProvider>,
    );
    await new Promise((r) => setTimeout(r, 50));
    expect(mocks.redeem).toHaveBeenCalledTimes(1);
  });
});
