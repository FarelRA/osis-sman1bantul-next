// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  mutation: vi.fn(),
  finish: vi.fn(),
  remember: vi.fn(),
  setSession: vi.fn(),
  replace: vi.fn(),
  authenticate: vi.fn(),
  isCancelled: vi.fn(() => false),
  isAuthenticated: false,
}));

vi.mock("convex/react", () => ({
  useConvex: () => ({ mutation: mocks.mutation }),
  useConvexAuth: () => ({ isAuthenticated: mocks.isAuthenticated }),
  useMutation: () => mocks.remember,
  useQuery: vi.fn(),
}));
vi.mock("@convex-dev/auth/react", () => ({
  useAuthActions: () => ({ setSession: mocks.setSession }),
}));
vi.mock("convex/browser", () => ({
  ConvexHttpClient: class {
    mutation = mocks.finish;
  },
}));
vi.mock("next-themes", () => ({
  useTheme: () => ({ theme: "dark" }),
}));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace, push: vi.fn() }),
  Link: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  usePathname: () => "/login",
  redirect: vi.fn(),
  getPathname: ({ pathname }: { pathname: string }) => pathname,
}));
vi.mock("./passkeyCeremonies", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./passkeyCeremonies")>();
  return {
    ...actual,
    authenticatePasskey: (options: unknown) =>
      (mocks.authenticate as (o: unknown) => unknown)(options),
    isPasskeyCancelled: (e: unknown) =>
      (mocks.isCancelled as (err: unknown) => boolean)(e),
  };
});

import { PasskeyLogin } from "./PasskeyLogin";
import idMessages from "../../../messages/id.json";

const startOptions = {
  challenge: "Y2hhbGxlbmdl",
  timeout: 540000,
  rpId: "farel.is-a.dev",
  allowCredentials: [],
  userVerification: "required" as const,
};
const wireResponse = {
  id: "cred-1",
  rawId: "raw",
  response: { clientDataJSON: "x", authenticatorData: "y", signature: "z" },
  clientExtensionResults: {},
  type: "public-key" as const,
};

function renderPasskey() {
  return render(
    <NextIntlClientProvider locale="id" messages={idMessages}>
      <PasskeyLogin />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.mutation.mockReset();
  mocks.finish.mockReset();
  mocks.remember.mockReset();
  mocks.setSession.mockReset();
  mocks.replace.mockReset();
  mocks.authenticate.mockReset();
  mocks.isCancelled.mockReset();
  mocks.isCancelled.mockReturnValue(false);
  mocks.isAuthenticated = false;
  mocks.remember.mockResolvedValue(null);
  mocks.mutation.mockResolvedValue({ success: true, step: "authenticate", options: startOptions });
  mocks.authenticate.mockResolvedValue(wireResponse);
  mocks.finish.mockResolvedValue({ status: "complete", tokens: { accessToken: "t" } });
  mocks.setSession.mockResolvedValue(undefined);
  Object.defineProperty(window, "PublicKeyCredential", {
    value: class {},
    configurable: true,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  // @ts-expect-error test cleanup of the stubbed browser global
  delete window.PublicKeyCredential;
});

async function submitWithEmail(user: ReturnType<typeof userEvent.setup>, email = "user@example.com") {
  await user.type(screen.getByLabelText("Email"), email);
  await user.click(screen.getByRole("button", { name: /passkey/i }));
}

describe("PasskeyLogin", () => {
  it("renders nothing when WebAuthn is unsupported", () => {
    // @ts-expect-error removing the stubbed global for this case
    delete window.PublicKeyCredential;
    const { container } = renderPasskey();
    expect(container).toBeEmptyDOMElement();
  });

  it("happy path: prefs, start ceremony, authenticate, finish through proxy, setSession, redirect", async () => {
    const user = userEvent.setup();
    renderPasskey();
    await submitWithEmail(user);
    expect(mocks.remember).toHaveBeenCalledWith({
      email: "user@example.com",
      locale: "id",
      theme: "dark",
      origin: window.location.origin,
    });
    expect(mocks.mutation).toHaveBeenCalledWith(expect.anything(), {
      email: "user@example.com",
      origin: window.location.origin,
    });
    expect(mocks.authenticate).toHaveBeenCalledWith(startOptions);
    expect(mocks.finish).toHaveBeenCalledWith(expect.anything(), {
      origin: window.location.origin,
      response: wireResponse,
    });
    expect(mocks.setSession).toHaveBeenCalledWith({ accessToken: "t" });
    expect(mocks.replace).toHaveBeenCalledWith("/dashboard");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("redirects to dashboard when already authenticated", async () => {
    mocks.isAuthenticated = true;
    renderPasskey();
    await vi.waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/dashboard"));
  });

  it("start failure shows the generic error and never authenticates", async () => {
    mocks.mutation.mockResolvedValue({
      success: false,
      userError: { error: "EMAIL_NOT_FOUND" },
    });
    const user = userEvent.setup();
    renderPasskey();
    await submitWithEmail(user);
    expect(await screen.findByRole("alert")).toHaveTextContent("Terjadi kesalahan. Coba lagi.");
    expect(mocks.authenticate).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Email")).not.toBeDisabled();
  });

  it("user-cancelled ceremony stays silent", async () => {
    mocks.authenticate.mockRejectedValue(new DOMException("cancelled", "NotAllowedError"));
    mocks.isCancelled.mockReturnValue(true);
    const user = userEvent.setup();
    renderPasskey();
    await submitWithEmail(user);
    await vi.waitFor(() => expect(mocks.authenticate).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Email")).not.toBeDisabled();
  });

  it("unexpected ceremony errors show the generic error", async () => {
    mocks.authenticate.mockRejectedValue(new Error("hardware exploded"));
    const user = userEvent.setup();
    renderPasskey();
    await submitWithEmail(user);
    expect(await screen.findByRole("alert")).toHaveTextContent("Terjadi kesalahan. Coba lagi.");
  });

  it("finish error status shows the generic error without setSession", async () => {
    mocks.finish.mockResolvedValue({ status: "error", userError: { error: "BAD_RESPONSE" } });
    const user = userEvent.setup();
    renderPasskey();
    await submitWithEmail(user);
    expect(await screen.findByRole("alert")).toHaveTextContent("Terjadi kesalahan. Coba lagi.");
    expect(mocks.setSession).not.toHaveBeenCalled();
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("prefs capture failure does not block the ceremony", async () => {
    mocks.remember.mockRejectedValue(new Error("prefs down"));
    const user = userEvent.setup();
    renderPasskey();
    await submitWithEmail(user);
    await vi.waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/dashboard"));
  });
});
