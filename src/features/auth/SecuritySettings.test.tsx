// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  passkeys: { current: undefined as unknown },
  startEnroll: vi.fn(),
  finishEnroll: vi.fn(),
  removePasskey: vi.fn(),
  changePassword: vi.fn(),
  startChangeEmail: vi.fn(),
  rememberPrefs: vi.fn(),
  setMyName: vi.fn(),
  me: { current: { _id: "u1", name: "User Uji", role: "pending", preferredLocale: "id", email: "user@example.com" } as unknown },
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  createCredential: vi.fn(),
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: (ref: unknown) => {
      const name = getFunctionName(ref as never);
      if (name === "users:getMe") return mocks.me.current;
      return mocks.passkeys.current;
    },
    useMutation: (ref: unknown) => {
      const name = getFunctionName(ref as never);
      if (name === "passkeyEnroll:startEnrollPasskey") return mocks.startEnroll;
      if (name === "passkeyEnroll:finishEnrollPasskey") return mocks.finishEnroll;
      if (name === "passkeyEnroll:removeMyPasskey") return mocks.removePasskey;
      if (name === "auth:changePassword") return mocks.changePassword;
      if (name === "auth:startChangeEmail") return mocks.startChangeEmail;
      if (name === "email:rememberEmailPreferences") return mocks.rememberPrefs;
      if (name === "users:setMyName") return mocks.setMyName;
      throw new Error(`unexpected mutation ${name}`);
    },
  };
});
vi.mock("sonner", () => ({
  toast: { success: mocks.toastSuccess, error: mocks.toastError },
}));

import { SecuritySettings } from "./SecuritySettings";
import idMessages from "../../../messages/id.json";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const challengeOpts = {
  challenge: new Uint8Array([1, 2, 3]).buffer,
  userHandle: new Uint8Array([9]).buffer,
  rpId: "farel.is-a.dev",
  rpName: "OSIS SMAN 1 Bantul",
  userName: "user@example.com",
  excludeCredentials: [{ id: new Uint8Array([5, 5]).buffer, transports: ["internal"] }],
};

const fakeCredential = {
  toJSON: () => ({ id: "cred", type: "public-key", response: { attestationObject: "x" } }),
};

beforeEach(() => {
  mocks.startEnroll.mockReset();
  mocks.finishEnroll.mockReset();
  mocks.removePasskey.mockReset();
  mocks.changePassword.mockReset();
  mocks.startChangeEmail.mockReset();
  mocks.rememberPrefs.mockReset();
  mocks.rememberPrefs.mockResolvedValue(null);
  mocks.changePassword.mockResolvedValue({ success: true });
  mocks.startChangeEmail.mockResolvedValue({ success: true, browserSecret: "secret-9" });
  localStorage.clear();
  mocks.toastSuccess.mockReset();
  mocks.toastError.mockReset();
  mocks.createCredential.mockReset();
  mocks.passkeys.current = undefined;
  mocks.startEnroll.mockResolvedValue(challengeOpts);
  mocks.finishEnroll.mockResolvedValue({ success: true, passkeyId: "pk1" });
  mocks.removePasskey.mockResolvedValue(true);
  mocks.createCredential.mockResolvedValue(fakeCredential);
  vi.stubGlobal("navigator", { credentials: { create: mocks.createCredential } });
});

function renderSecurity(locale: "id" | "en" = "id") {
  return render(
    <NextIntlClientProvider locale={locale} messages={idMessages}>
      <SecuritySettings locale={locale} />
    </NextIntlClientProvider>,
  );
}

async function typePassword(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(idMessages.Auth.enrollPasswordLabel), "rahasia123");
}

const listedPasskey = {
  passkeyId: "pk1",
  name: "Laptop",
  credentialId: "c1",
  createdAt: Date.UTC(2026, 0, 2, 3, 0, 0),
};

describe("SecuritySettings", () => {
  it("shows a loading placeholder while passkeys load", () => {
    renderSecurity();
    expect(screen.getByText("…")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Keamanan/ })).toBeInTheDocument();
  });

  it("shows the empty state with no passkeys", () => {
    mocks.passkeys.current = [];
    renderSecurity();
    expect(screen.getByText(idMessages.Auth.noPasskeysYet)).toBeInTheDocument();
  });

  it("lists passkeys with names and formatted dates, unnamed falls back to Passkey", () => {
    mocks.passkeys.current = [
      listedPasskey,
      { passkeyId: "pk2", credentialId: "c2", createdAt: Date.UTC(2026, 0, 3, 3, 0, 0) },
    ];
    renderSecurity();
    expect(screen.getByText(/Laptop/)).toBeInTheDocument();
    expect(screen.getByText(/Passkey ·/)).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Hapus/ })).toHaveLength(2);
  });

  it("enroll button stays disabled until a password is typed", async () => {
    mocks.passkeys.current = [];
    const user = userEvent.setup();
    renderSecurity();
    expect(screen.getByRole("button", { name: /Tambahkan passkey/ })).toBeDisabled();
    await typePassword(user);
    expect(screen.getByRole("button", { name: /Tambahkan passkey/ })).toBeEnabled();
  });

  it("happy enrolment binds credentials.create options and toasts success", async () => {
    mocks.passkeys.current = [];
    const user = userEvent.setup();
    renderSecurity();
    await typePassword(user);
    await user.click(screen.getByRole("button", { name: /Tambahkan passkey/ }));
    expect(mocks.startEnroll).toHaveBeenCalledWith({
      password: "rahasia123",
      origin: window.location.origin,
    });
    const createArg = mocks.createCredential.mock.calls[0]?.[0] as {
      publicKey: {
        rp: unknown;
        user: { name: string; displayName: string };
        pubKeyCredParams: unknown[];
        timeout: number;
        attestation: string;
        excludeCredentials: Array<{ id: Uint8Array; transports?: string[] }>;
      };
    };
    const pk = createArg.publicKey;
    expect(pk.rp).toEqual({ id: "farel.is-a.dev", name: "OSIS SMAN 1 Bantul" });
    expect(pk.user.name).toBe("user@example.com");
    expect(pk.user.displayName).toBe("user@example.com");
    expect(pk.pubKeyCredParams).toEqual([
      { type: "public-key", alg: -7 },
      { type: "public-key", alg: -257 },
    ]);
    expect(pk.timeout).toBe(540000);
    expect(pk.attestation).toBe("none");
    expect([...pk.excludeCredentials[0]!.id]).toEqual([5, 5]);
    expect(pk.excludeCredentials[0]?.transports).toEqual(["internal"]);
    expect(mocks.finishEnroll).toHaveBeenCalledWith({
      response: fakeCredential.toJSON(),
      origin: window.location.origin,
    });
    await vi.waitFor(() =>
      expect(mocks.toastSuccess).toHaveBeenCalledWith(idMessages.Auth.passkeyAdded),
    );
    expect(screen.getByLabelText(idMessages.Auth.enrollPasswordLabel)).toHaveValue("");
  });

  it("cancelled credential creation toasts the cancellation error", async () => {
    mocks.passkeys.current = [];
    mocks.createCredential.mockResolvedValue(null);
    const user = userEvent.setup();
    renderSecurity();
    await typePassword(user);
    await user.click(screen.getByRole("button", { name: /Tambahkan passkey/ }));
    await vi.waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith("Passkey creation was cancelled"),
    );
    expect(mocks.finishEnroll).not.toHaveBeenCalled();
  });

  it("start failure toasts the server message", async () => {
    mocks.passkeys.current = [];
    mocks.startEnroll.mockRejectedValue(new Error("Password verification failed"));
    const user = userEvent.setup();
    renderSecurity();
    await typePassword(user);
    await user.click(screen.getByRole("button", { name: /Tambahkan passkey/ }));
    await vi.waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith("Password verification failed"),
    );
  });

  it("finish failure toasts the returned error string", async () => {
    mocks.passkeys.current = [];
    mocks.finishEnroll.mockResolvedValue({ success: false, error: "attestation rejected" });
    const user = userEvent.setup();
    renderSecurity();
    await typePassword(user);
    await user.click(screen.getByRole("button", { name: /Tambahkan passkey/ }));
    await vi.waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("attestation rejected"));
  });

  it("remove requires a password and toasts passkeyRemoved on success", async () => {
    mocks.passkeys.current = [listedPasskey];
    const user = userEvent.setup();
    renderSecurity();
    expect(screen.getByRole("button", { name: /Hapus/ })).toBeDisabled();
    await typePassword(user);
    await user.click(screen.getByRole("button", { name: /Hapus/ }));
    expect(mocks.removePasskey).toHaveBeenCalledWith({ passkeyId: "pk1", password: "rahasia123" });
    await vi.waitFor(() =>
      expect(mocks.toastSuccess).toHaveBeenCalledWith(idMessages.Auth.passkeyRemoved),
    );
  });

  it("remove failure toasts the server message", async () => {
    mocks.passkeys.current = [listedPasskey];
    mocks.removePasskey.mockRejectedValue(new Error("Password verification failed"));
    const user = userEvent.setup();
    renderSecurity();
    await typePassword(user);
    await user.click(screen.getByRole("button", { name: /Hapus/ }));
    await vi.waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith("Password verification failed"),
    );
  });

  it("change password validates confirmation locally, then calls the mutation", async () => {
    mocks.passkeys.current = [];
    const user = userEvent.setup();
    renderSecurity();
    await user.type(screen.getAllByLabelText(idMessages.Auth.currentPasswordLabel)[0] as HTMLElement, "lama12345");
    await user.type(screen.getByLabelText(idMessages.Auth.newPasswordLabel), "baru12345");
    await user.type(screen.getByLabelText(idMessages.Auth.confirmPasswordLabel), "beda12345");
    await user.click(screen.getByRole("button", { name: idMessages.Auth.changePasswordButton }));
    expect(mocks.toastError).toHaveBeenCalledWith(idMessages.Auth.passwordMismatch);
    expect(mocks.changePassword).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText(idMessages.Auth.confirmPasswordLabel));
    await user.type(screen.getByLabelText(idMessages.Auth.confirmPasswordLabel), "baru12345");
    await user.click(screen.getByRole("button", { name: idMessages.Auth.changePasswordButton }));
    await vi.waitFor(() =>
      expect(mocks.changePassword).toHaveBeenCalledWith({
        currentPassword: "lama12345",
        newPassword: "baru12345",
        signOutOtherSessions: true,
      }),
    );
    await vi.waitFor(() =>
      expect(mocks.toastSuccess).toHaveBeenCalledWith(idMessages.Auth.passwordChanged),
    );
  });

  it("change password failure maps wrong current password", async () => {
    mocks.passkeys.current = [];
    mocks.changePassword.mockResolvedValue({
      success: false,
      userError: { error: "INVALID_CREDENTIALS" },
    });
    const user = userEvent.setup();
    renderSecurity();
    await user.type(screen.getAllByLabelText(idMessages.Auth.currentPasswordLabel)[0] as HTMLElement, "salah123");
    await user.type(screen.getByLabelText(idMessages.Auth.newPasswordLabel), "baru12345");
    await user.type(screen.getByLabelText(idMessages.Auth.confirmPasswordLabel), "baru12345");
    await user.click(screen.getByRole("button", { name: idMessages.Auth.changePasswordButton }));
    await vi.waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(idMessages.Auth.errWrongPassword),
    );
  });

  it("change email stores the browser secret and shows the sent note", async () => {
    mocks.passkeys.current = [];
    const user = userEvent.setup();
    renderSecurity();
    await user.type(screen.getByLabelText(idMessages.Auth.newEmailLabel), "baru@example.com");
    await user.type(screen.getAllByLabelText(idMessages.Auth.currentPasswordLabel)[1] as HTMLElement, "lama12345");
    await user.click(screen.getByRole("button", { name: idMessages.Auth.changeEmailButton }));
    await vi.waitFor(() =>
      expect(mocks.startChangeEmail).toHaveBeenCalledWith({
        newEmail: "baru@example.com",
        currentPassword: "lama12345",
      }),
    );
    expect(await screen.findByText(idMessages.Auth.changeEmailSent)).toBeInTheDocument();
    const stored = JSON.parse(
      localStorage.getItem("osis:change-email-secret") ?? "{}",
    ) as { secret: string; email: string };
    expect(stored.secret).toBe("secret-9");
    expect(stored.email).toBe("baru@example.com");
    expect(mocks.rememberPrefs).toHaveBeenCalledWith(
      expect.objectContaining({ email: "baru@example.com" }),
    );
  });
});
