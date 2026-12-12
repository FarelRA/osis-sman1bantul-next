// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  users: { current: undefined as unknown },
  invites: { current: undefined as unknown },
  me: { current: undefined as unknown },
  setRole: vi.fn(),
  createInvite: vi.fn(),
  revokeInvite: vi.fn(),
  deleteUser: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const byName: Record<string, unknown> = {
    "users:setUserRole": mocks.setRole,
    "users:createInvite": mocks.createInvite,
    "users:revokeInvite": mocks.revokeInvite,
    "users:deleteUser": mocks.deleteUser,
  };
  return {
    useQuery: (ref: unknown) => {
      const name = getFunctionName(ref as never);
      if (name === "users:listUsers") return mocks.users.current;
      if (name === "users:listInvites") return mocks.invites.current;
      if (name === "users:getMe") return mocks.me.current;
      throw new Error(`unexpected query ${name}`);
    },
    useMutation: (ref: unknown) => byName[getFunctionName(ref as never)],
  };
});
vi.mock("sonner", () => ({ toast: { success: mocks.toastSuccess, error: mocks.toastError } }));
vi.mock("@/components/ui/select", async () => await import("@/test/selectMock"));

import { UsersDashboard } from "./UsersDashboard";
import idMessages from "../../../messages/id.json";
import enMessages from "../../../messages/en.json";

const users = [
  { _id: "u1", name: "Admin", role: "site_admin", preferredLocale: "id", email: "admin@example.com", lastSignInAt: Date.UTC(2026, 0, 5, 3, 30, 0) },
  { _id: "u2", role: "pending", preferredLocale: "id", email: null },
];

const invites = [
  { _id: "i1", email: "baru@example.com", role: "form_admin", expiresAt: 1 },
  { _id: "i2", email: "lama@example.com", role: "site_admin", expiresAt: 1, acceptedAt: 123 },
];

beforeEach(() => {
  mocks.users.current = undefined;
  mocks.invites.current = undefined;
  mocks.me.current = { _id: "u1", name: "Admin", role: "site_admin", preferredLocale: "id", email: "admin@example.com" };
  for (const fn of [mocks.setRole, mocks.createInvite, mocks.revokeInvite, mocks.deleteUser, mocks.toastSuccess, mocks.toastError]) {
    fn.mockReset();
  }
  mocks.setRole.mockResolvedValue(null);
  mocks.createInvite.mockResolvedValue("invite-1");
  mocks.revokeInvite.mockResolvedValue(null);
  mocks.deleteUser.mockResolvedValue(null);
});

afterEach(cleanup);

function renderUsers(locale: "id" | "en" = "id") {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? enMessages : idMessages}>
      <UsersDashboard />
    </NextIntlClientProvider>,
  );
}

describe("UsersDashboard", () => {
  it("shows loading until both users and invites arrive", () => {
    renderUsers();
    expect(screen.getByText(idMessages.Admin.loading)).toBeInTheDocument();
    cleanup();
    mocks.users.current = users;
    renderUsers();
    expect(screen.getByText(idMessages.Admin.loading)).toBeInTheDocument();
  });

  it("lists users with emails and pending invites only", () => {
    mocks.users.current = users;
    mocks.invites.current = invites;
    renderUsers();
    expect(screen.getByText("admin@example.com")).toBeInTheDocument();
    expect(screen.getByText("baru@example.com")).toBeInTheDocument();
    expect(screen.queryByText("lama@example.com")).not.toBeInTheDocument();
    expect(screen.getAllByText(idMessages.Admin.roleFormAdmin).length).toBeGreaterThan(0);
  });

  it("formats last sign-in in the UI locale", () => {
    mocks.users.current = users;
    mocks.invites.current = [];
    renderUsers("en");
    // January in English locale formatting.
    expect(screen.getByText(/Jan/)).toBeInTheDocument();
  });

  it("empty users shows the no-users note", () => {
    mocks.users.current = [];
    mocks.invites.current = [];
    renderUsers();
    expect(screen.getByText(idMessages.Admin.noUsers)).toBeInTheDocument();
  });

  it("invite submit creates the invite, toasts, and clears the email", async () => {
    mocks.users.current = users;
    mocks.invites.current = [];
    const user = userEvent.setup();
    renderUsers();
    await user.type(screen.getByLabelText(idMessages.Admin.email), "calon@example.com");
    const selects = document.querySelectorAll("select");
    await user.selectOptions(selects[0] as HTMLElement, "site_admin");
    await user.click(screen.getByRole("button", { name: idMessages.Admin.invite }));
    await waitFor(() =>
      expect(mocks.createInvite).toHaveBeenCalledWith({ email: "calon@example.com", role: "site_admin" }),
    );
    expect(mocks.toastSuccess).toHaveBeenCalledWith(idMessages.Admin.saved);
    await waitFor(() => expect(screen.getByLabelText(idMessages.Admin.email)).toHaveValue(""));
  });

  it("invite failure toasts the server message", async () => {
    mocks.users.current = users;
    mocks.invites.current = [];
    mocks.createInvite.mockRejectedValue(new Error("An active invite already exists for this email"));
    const user = userEvent.setup();
    renderUsers();
    await user.type(screen.getByLabelText(idMessages.Admin.email), "ada@example.com");
    await user.click(screen.getByRole("button", { name: idMessages.Admin.invite }));
    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith("An active invite already exists for this email"),
    );
  });

  it("revoke calls the mutation and failure toasts instead of rejecting", async () => {
    mocks.users.current = users;
    mocks.invites.current = invites;
    const user = userEvent.setup();
    renderUsers();
    await user.click(screen.getByRole("button", { name: idMessages.Admin.revoke }));
    await waitFor(() => expect(mocks.revokeInvite).toHaveBeenCalledWith({ inviteId: "i1" }));

    cleanup();
    mocks.invites.current = invites;
    mocks.revokeInvite.mockRejectedValue(new Error("invite gone"));
    renderUsers();
    await user.click(screen.getByRole("button", { name: idMessages.Admin.revoke }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("invite gone"));
  });

  it("changing a user role calls setUserRole and toasts", async () => {
    mocks.users.current = users;
    mocks.invites.current = [];
    const user = userEvent.setup();
    renderUsers();
    const selects = document.querySelectorAll("select");
    // First select is the invite role; user rows follow in order.
    const userSelect = selects[1] as HTMLElement;
    await user.selectOptions(userSelect, "form_admin");
    await waitFor(() =>
      expect(mocks.setRole).toHaveBeenCalledWith({ userId: "u1", role: "form_admin" }),
    );
    expect(mocks.toastSuccess).toHaveBeenCalledWith(idMessages.Admin.saved);
  });

  it("delete user asks for confirmation, calls the mutation, and hides the button on the signed-in row", async () => {
    mocks.users.current = users;
    mocks.invites.current = [];
    const user = userEvent.setup();
    renderUsers();
    // Only the other user (u2) gets a delete button, never your own row.
    const triggers = screen.getAllByRole("button", { name: idMessages.Admin.deleteUser });
    expect(triggers).toHaveLength(1);
    await user.click(triggers[0] as HTMLElement);
    expect(mocks.deleteUser).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: idMessages.Admin.deleteUserConfirm }));
    await waitFor(() => expect(mocks.deleteUser).toHaveBeenCalledWith({ userId: "u2" }));
    expect(mocks.toastSuccess).toHaveBeenCalledWith(idMessages.Admin.saved);
  });

  it("delete user failure toasts instead of rejecting", async () => {
    mocks.users.current = users;
    mocks.invites.current = [];
    mocks.deleteUser.mockRejectedValue(new Error("You cannot delete yourself"));
    const user = userEvent.setup();
    renderUsers();
    await user.click(screen.getByRole("button", { name: idMessages.Admin.deleteUser }));
    await user.click(screen.getByRole("button", { name: idMessages.Admin.deleteUserConfirm }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("You cannot delete yourself"));
  });

  it("self-demotion failure from the server toasts its message", async () => {
    mocks.users.current = users;
    mocks.invites.current = [];
    mocks.setRole.mockRejectedValue(new Error("You cannot demote yourself"));
    const user = userEvent.setup();
    renderUsers();
    const userSelect = document.querySelectorAll("select")[1] as HTMLElement;
    await user.selectOptions(userSelect, "pending");
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("You cannot demote yourself"));
  });
});
