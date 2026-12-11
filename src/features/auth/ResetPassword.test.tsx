// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  code: { current: null as string | null },
  state: { current: null as Record<string, unknown> | null },
  completePasswordRecovery: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => ({
    get: (name: string) => (name === "code" ? mocks.code.current : null),
  }),
  usePathname: () => "/reset-password",
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@convex-dev/auth/methods/email-password/react", () => ({
  useCompletePasswordRecovery: () => mocks.state.current,
}));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace, push: vi.fn() }),
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  usePathname: () => "/reset-password",
  redirect: vi.fn(),
  getPathname: ({ pathname }: { pathname: string }) => pathname,
}));

import { ResetPassword } from "./ResetPassword";
import idMessages from "../../../messages/id.json";

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  mocks.code.current = "code-123";
  mocks.completePasswordRecovery.mockReset();
  mocks.completePasswordRecovery.mockResolvedValue({ status: "complete" });
  mocks.replace.mockReset();
  mocks.state.current = {
    status: "idle",
    completePasswordRecovery: mocks.completePasswordRecovery,
  };
});

function renderReset() {
  return render(
    <NextIntlClientProvider locale="id" messages={idMessages}>
      <ResetPassword />
    </NextIntlClientProvider>,
  );
}

describe("ResetPassword", () => {
  it("missing code shows the incomplete-link card", () => {
    mocks.code.current = null;
    renderReset();
    expect(screen.getByText(idMessages.Auth.linkIncomplete)).toBeInTheDocument();
  });

  it("loading shows the signing-in card", () => {
    mocks.state.current = { status: "loading" };
    renderReset();
    expect(screen.getByText(idMessages.Auth.signingIn)).toBeInTheDocument();
  });

  it("complete state redirects to the dashboard during render", () => {
    mocks.state.current = { status: "complete" };
    const { container } = renderReset();
    expect(mocks.replace).toHaveBeenCalledWith("/dashboard");
    expect(container).toBeEmptyDOMElement();
  });

  it.each([
    ["MISSING_SECRET", idMessages.Auth.linkWrongBrowser],
    ["INVALID_CHALLENGE", idMessages.Auth.linkInvalid],
    ["INCORRECT_CODE", idMessages.Auth.linkNotLatest],
    ["OTHER_ERROR", idMessages.Auth.genericError],
  ] as const)("error state %s shows its message", (code, expected) => {
    mocks.state.current = { status: "error", userError: { error: code } };
    renderReset();
    expect(screen.getByText(expected)).toBeInTheDocument();
    expect(screen.getByText(idMessages.Auth.resetTitle)).toBeInTheDocument();
  });

  it("password mismatch is rejected locally", async () => {
    const user = userEvent.setup();
    renderReset();
    await user.type(screen.getByLabelText(idMessages.Auth.newPasswordLabel), "rahasia123");
    await user.type(screen.getByLabelText(idMessages.Auth.confirmPasswordLabel), "berbeda123");
    await user.click(screen.getByRole("button", { name: idMessages.Auth.resetSubmit }));
    expect(await screen.findByRole("alert")).toHaveTextContent(idMessages.Auth.passwordMismatch);
    expect(mocks.completePasswordRecovery).not.toHaveBeenCalled();
  });

  it("successful reset navigates to the dashboard", async () => {
    const user = userEvent.setup();
    renderReset();
    await user.type(screen.getByLabelText(idMessages.Auth.newPasswordLabel), "rahasia123");
    await user.type(screen.getByLabelText(idMessages.Auth.confirmPasswordLabel), "rahasia123");
    await user.click(screen.getByRole("button", { name: idMessages.Auth.resetSubmit }));
    expect(mocks.completePasswordRecovery).toHaveBeenCalledWith({ newPassword: "rahasia123" });
    await vi.waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/dashboard"));
  });

  it("short password error maps with the minimum length", async () => {
    mocks.completePasswordRecovery.mockResolvedValue({
      status: "error",
      userError: { error: "PASSWORD_TOO_SHORT" },
    });
    const user = userEvent.setup();
    renderReset();
    await user.type(screen.getByLabelText(idMessages.Auth.newPasswordLabel), "pendek");
    await user.type(screen.getByLabelText(idMessages.Auth.confirmPasswordLabel), "pendek");
    await user.click(screen.getByRole("button", { name: idMessages.Auth.resetSubmit }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Kata sandi minimal 8 karakter.");
  });

  it("other completion errors show the generic message", async () => {
    mocks.completePasswordRecovery.mockResolvedValue({
      status: "error",
      userError: { error: "OTHER_ERROR" },
    });
    const user = userEvent.setup();
    renderReset();
    await user.type(screen.getByLabelText(idMessages.Auth.newPasswordLabel), "rahasia123");
    await user.type(screen.getByLabelText(idMessages.Auth.confirmPasswordLabel), "rahasia123");
    await user.click(screen.getByRole("button", { name: idMessages.Auth.resetSubmit }));
    expect(await screen.findByRole("alert")).toHaveTextContent(idMessages.Auth.genericError);
  });
});
