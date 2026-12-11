// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  code: { current: null as string | null },
  completeState: { current: { status: "loading" } as Record<string, unknown> },
  claimRole: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => ({
    get: (name: string) => (name === "code" ? mocks.code.current : null),
  }),
  usePathname: () => "/verify-email",
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@convex-dev/auth/methods/email-password/react", () => ({
  useCompleteSignUpWithEmailPassword: () => mocks.completeState.current,
}));
vi.mock("convex/react", () => ({
  useMutation: () => mocks.claimRole,
  useQuery: vi.fn(),
}));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace, push: vi.fn() }),
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  usePathname: () => "/verify-email",
  redirect: vi.fn(),
  getPathname: ({ pathname }: { pathname: string }) => pathname,
}));

import { VerificationLink } from "./VerificationLink";
import idMessages from "../../../messages/id.json";

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.code.current = "code-123";
  mocks.completeState.current = { status: "loading" };
  mocks.claimRole.mockReset();
  mocks.claimRole.mockResolvedValue("pending");
  mocks.replace.mockReset();
});

function renderVerify() {
  return render(
    <NextIntlClientProvider locale="id" messages={idMessages}>
      <VerificationLink />
    </NextIntlClientProvider>,
  );
}

function rerenderWith(state: Record<string, unknown>) {
  mocks.completeState.current = state;
  return renderVerify();
}

describe("VerificationLink", () => {
  it("missing code shows the incomplete-link card", () => {
    mocks.code.current = null;
    renderVerify();
    expect(screen.getByText(idMessages.Auth.linkIncomplete)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: idMessages.Auth.backToLogin })).toHaveAttribute("href", "/login");
  });

  it("loading shows the signing-in card", () => {
    renderVerify();
    expect(screen.getByText(idMessages.Auth.signingIn)).toBeInTheDocument();
  });

  it("complete claims the role once and navigates to the dashboard", async () => {
    const view = rerenderWith({ status: "complete" });
    await vi.waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/dashboard"));
    expect(mocks.claimRole).toHaveBeenCalledTimes(1);
    view.rerender(
      <NextIntlClientProvider locale="id" messages={idMessages}>
        <VerificationLink />
      </NextIntlClientProvider>,
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(mocks.claimRole).toHaveBeenCalledTimes(1);
  });

  it("still navigates to the dashboard when role claiming fails", async () => {
    mocks.claimRole.mockRejectedValue(new Error("claim down"));
    rerenderWith({ status: "complete" });
    await vi.waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/dashboard"));
  });

  it.each([
    ["MISSING_SECRET", idMessages.Auth.linkWrongBrowser],
    ["INVALID_CHALLENGE", idMessages.Auth.linkInvalid],
    ["INCORRECT_CODE", idMessages.Auth.linkNotLatest],
    ["EMAIL_TAKEN", idMessages.Auth.errEmailTaken],
    ["OTHER_ERROR", idMessages.Auth.genericError],
    ["UNKNOWN_CODE", idMessages.Auth.genericError],
  ] as const)("error code %s shows its message", (code, expected) => {
    rerenderWith({
      status: "error",
      userError: { error: code, cause: new Error("boom") },
    });
    expect(screen.getByText(expected)).toBeInTheDocument();
    expect(screen.getByText(idMessages.Auth.title)).toBeInTheDocument();
  });
});
