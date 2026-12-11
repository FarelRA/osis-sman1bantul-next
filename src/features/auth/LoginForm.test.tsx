// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  signIn: vi.fn(),
  signUp: vi.fn(),
  startPasswordRecovery: vi.fn(),
  remember: vi.fn(),
  replace: vi.fn(),
  pending: { signIn: false, signUp: false, recovery: false },
  theme: { current: "system" as string | undefined },
}));

vi.mock("@convex-dev/auth/methods/email-password/react", () => ({
  useSignInWithEmailPassword: () => ({ signIn: mocks.signIn, pending: mocks.pending.signIn }),
  useSignUpWithEmailPassword: () => ({ signUp: mocks.signUp, pending: mocks.pending.signUp }),
  useStartPasswordRecovery: () => ({
    startPasswordRecovery: mocks.startPasswordRecovery,
    pending: mocks.pending.recovery,
  }),
}));
vi.mock("convex/react", () => ({
  useMutation: () => mocks.remember,
  useQuery: vi.fn(),
  useConvex: vi.fn(),
  useConvexAuth: () => ({ isAuthenticated: false }),
}));
vi.mock("next-themes", () => ({
  useTheme: () => ({ theme: mocks.theme.current }),
}));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace, push: vi.fn() }),
  Link: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  usePathname: () => "/login",
  redirect: vi.fn(),
  getPathname: ({ pathname }: { pathname: string }) => pathname,
}));

import { LoginForm } from "./LoginForm";
import idMessages from "../../../messages/id.json";

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  mocks.signIn.mockReset();
  mocks.signUp.mockReset();
  mocks.startPasswordRecovery.mockReset();
  mocks.remember.mockReset();
  mocks.replace.mockReset();
  mocks.pending = { signIn: false, signUp: false, recovery: false };
  mocks.theme.current = "system";
  mocks.remember.mockResolvedValue(null);
  mocks.signIn.mockResolvedValue({ status: "complete" });
  mocks.signUp.mockResolvedValue({ success: true });
  mocks.startPasswordRecovery.mockResolvedValue({ success: true });
});

function renderLogin() {
  return render(
    <NextIntlClientProvider locale="id" messages={idMessages}>
      <LoginForm />
    </NextIntlClientProvider>,
  );
}

async function fillLogin(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Email"), "user@example.com");
  await user.type(screen.getByLabelText("Kata sandi"), "rahasia123");
}

function submitButton() {
  // Login submit and the login tab share the "Masuk" label; grab all and
  // use the last one (the form submit).
  return screen.getAllByRole("button", { name: "Masuk" }).at(-1)!;
}

describe("LoginForm login flow", () => {
  it("captures prefs before sign-in and redirects on complete", async () => {
    const user = userEvent.setup();
    renderLogin();
    await fillLogin(user);
    await user.click(submitButton());
    expect(mocks.remember).toHaveBeenCalledWith({
      email: "user@example.com",
      locale: "id",
      theme: "system",
      origin: window.location.origin,
    });
    expect(mocks.signIn).toHaveBeenCalledWith({ email: "user@example.com", password: "rahasia123" });
    expect(mocks.remember.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.signIn.mock.invocationCallOrder[0]!,
    );
    expect(mocks.replace).toHaveBeenCalledWith("/dashboard");
  });

  it("normalizes dark theme preference capture", async () => {
    mocks.theme.current = "dark";
    const user = userEvent.setup();
    renderLogin();
    await fillLogin(user);
    await user.click(submitButton());
    expect(mocks.remember).toHaveBeenCalledWith(expect.objectContaining({ theme: "dark" }));
  });

  it("continues to sign-in when prefs capture fails", async () => {
    mocks.remember.mockRejectedValue(new Error("prefs down"));
    const user = userEvent.setup();
    renderLogin();
    await fillLogin(user);
    await user.click(submitButton());
    expect(mocks.signIn).toHaveBeenCalled();
    expect(mocks.replace).toHaveBeenCalledWith("/dashboard");
  });

  it.each([
    ["INVALID_CREDENTIALS", undefined, "Email atau kata sandi salah."],
    ["EMAIL_TAKEN", undefined, "Email ini sudah terdaftar. Silakan masuk."],
    ["RATE_LIMITED", undefined, "Terjadi kesalahan. Coba lagi."],
    ["SOMETHING_ELSE", undefined, "Terjadi kesalahan. Coba lagi."],
    ["PASSWORD_TOO_SHORT", { minimumLength: 12 }, "Kata sandi minimal 12 karakter."],
    ["PASSWORD_TOO_SHORT", {}, "Kata sandi minimal 8 karakter."],
  ] as const)("maps sign-in error %s to copy", async (code, extra, expected) => {
    mocks.signIn.mockResolvedValue({
      status: "error",
      userError:
        extra !== undefined && typeof extra === "object" ? { error: code, ...extra } : { error: code },
    });
    const user = userEvent.setup();
    renderLogin();
    await fillLogin(user);
    await user.click(submitButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(expected);
    expect(mocks.replace).not.toHaveBeenCalled();
  });
});

describe("LoginForm register flow", () => {
  it("shows confirm field and hint only in register mode", async () => {
    const user = userEvent.setup();
    renderLogin();
    expect(screen.queryByLabelText("Konfirmasi kata sandi")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Daftar" }));
    expect(screen.getByLabelText("Konfirmasi kata sandi")).toBeInTheDocument();
    expect(screen.getByText("Minimal 8 karakter.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Lupa kata sandi?" })).not.toBeInTheDocument();
  });

  it("password mismatch short-circuits before prefs capture and sign-up", async () => {
    const user = userEvent.setup();
    renderLogin();
    await user.click(screen.getByRole("button", { name: "Daftar" }));
    await user.type(screen.getByLabelText("Email"), "user@example.com");
    await user.type(screen.getByLabelText("Kata sandi"), "rahasia123");
    await user.type(screen.getByLabelText("Konfirmasi kata sandi"), "berbeda123");
    await user.click(screen.getByRole("button", { name: "Buat akun" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Konfirmasi kata sandi tidak sama");
    expect(mocks.signUp).not.toHaveBeenCalled();
    expect(mocks.remember).not.toHaveBeenCalled();
  });

  it("successful registration shows the sent card and use-another returns to the form", async () => {
    const user = userEvent.setup();
    renderLogin();
    await user.click(screen.getByRole("button", { name: "Daftar" }));
    await user.type(screen.getByLabelText("Email"), "user@example.com");
    await user.type(screen.getByLabelText("Kata sandi"), "rahasia123");
    await user.type(screen.getByLabelText("Konfirmasi kata sandi"), "rahasia123");
    await user.click(screen.getByRole("button", { name: "Buat akun" }));
    expect(await screen.findByText("Periksa email kamu")).toBeInTheDocument();
    expect(screen.getByText(/user@example.com/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Pakai email lain" }));
    expect(screen.getByLabelText("Email")).toHaveValue("user@example.com");
  });

  it("registration EMAIL_TAKEN maps to the taken message", async () => {
    mocks.signUp.mockResolvedValue({ success: false, userError: { error: "EMAIL_TAKEN" } });
    const user = userEvent.setup();
    renderLogin();
    await user.click(screen.getByRole("button", { name: "Daftar" }));
    await user.type(screen.getByLabelText("Email"), "ada@example.com");
    await user.type(screen.getByLabelText("Kata sandi"), "rahasia123");
    await user.type(screen.getByLabelText("Konfirmasi kata sandi"), "rahasia123");
    await user.click(screen.getByRole("button", { name: "Buat akun" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Email ini sudah terdaftar");
  });

  it("switching tabs clears a visible error", async () => {
    mocks.signIn.mockResolvedValue({ status: "error", userError: { error: "INVALID_CREDENTIALS" } });
    const user = userEvent.setup();
    renderLogin();
    await fillLogin(user);
    await user.click(submitButton());
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Daftar" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("LoginForm forgot password", () => {
  it("invalid email short-circuits without capture or recovery call", async () => {
    const user = userEvent.setup();
    renderLogin();
    await user.type(screen.getByLabelText("Email"), "bukan-email");
    await user.click(screen.getByRole("button", { name: "Lupa kata sandi?" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Alamat email tidak valid.");
    expect(mocks.startPasswordRecovery).not.toHaveBeenCalled();
    expect(mocks.remember).not.toHaveBeenCalled();
  });

  it("successful recovery shows the sent card", async () => {
    const user = userEvent.setup();
    renderLogin();
    await user.type(screen.getByLabelText("Email"), "user@example.com");
    await user.click(screen.getByRole("button", { name: "Lupa kata sandi?" }));
    expect(mocks.startPasswordRecovery).toHaveBeenCalledWith({ email: "user@example.com" });
    expect(await screen.findByText("Periksa email kamu")).toBeInTheDocument();
  });

  it("failed recovery maps the error", async () => {
    mocks.startPasswordRecovery.mockResolvedValue({
      success: false,
      userError: { error: "INVALID_CREDENTIALS" },
    });
    const user = userEvent.setup();
    renderLogin();
    await user.type(screen.getByLabelText("Email"), "user@example.com");
    await user.click(screen.getByRole("button", { name: "Lupa kata sandi?" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Email atau kata sandi salah.");
  });
});

describe("LoginForm pending state", () => {
  it("disables inputs and shows the sending label while any hook is pending", () => {
    mocks.pending.signUp = true;
    renderLogin();
    expect(screen.getByLabelText("Email")).toBeDisabled();
    expect(screen.getByLabelText("Kata sandi")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Mengirim…" })).toBeDisabled();
  });
});
