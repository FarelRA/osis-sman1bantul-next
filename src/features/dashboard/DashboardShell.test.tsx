// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  me: { current: undefined as unknown },
  pathname: { current: "/dashboard" },
  signOut: vi.fn(),
  push: vi.fn(),
}));

vi.mock("convex/react", () => ({
  useQuery: () => mocks.me.current,
  useMutation: vi.fn(),
}));
vi.mock("@convex-dev/auth/react", () => ({
  useAuthActions: () => ({ signOut: mocks.signOut }),
}));
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => mocks.pathname.current,
  useRouter: () => ({ push: mocks.push, replace: vi.fn() }),
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  redirect: vi.fn(),
  getPathname: ({ pathname }: { pathname: string }) => pathname,
}));
vi.mock("@/components/language-switcher", () => ({
  LanguageSwitcher: () => <button type="button">EN</button>,
}));
vi.mock("@/components/ui/sidebar", async () => {
  const React = await import("react");
  const passthrough = (tag = "div") => {
    const Passthrough = ({ children, ...props }: { children?: React.ReactNode }) =>
      React.createElement(tag, props, children);
    Passthrough.displayName = `Passthrough(${tag})`;
    return Passthrough;
  };
  return {
    SidebarProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    Sidebar: passthrough(),
    SidebarHeader: passthrough(),
    SidebarContent: passthrough("nav"),
    SidebarFooter: passthrough(),
    SidebarGroup: passthrough(),
    SidebarGroupContent: passthrough(),
    SidebarGroupLabel: passthrough(),
    SidebarMenu: passthrough("ul"),
    SidebarMenuItem: passthrough("li"),
    SidebarInset: passthrough("main"),
    SidebarTrigger: () => (
      <button type="button" aria-label="Toggle Sidebar">
        =
      </button>
    ),
    SidebarMenuButton: ({
      children,
      isActive,
    }: {
      children?: React.ReactNode;
      isActive?: boolean;
    }) => <div data-active={isActive ? "true" : "false"}>{children}</div>,
  };
});

import { DashboardShell } from "./DashboardShell";
import idMessages from "../../../messages/id.json";

const meAs = (role: string) => ({
  _id: "u1",
  name: "Budi",
  role,
  preferredLocale: "id",
  email: "budi@example.com",
});

beforeEach(() => {
  mocks.me.current = undefined;
  mocks.pathname.current = "/dashboard";
  mocks.signOut.mockReset();
  mocks.signOut.mockResolvedValue(undefined);
  mocks.push.mockReset();
});

afterEach(cleanup);

function renderShell() {
  return render(
    <NextIntlClientProvider locale="id" messages={idMessages}>
      <DashboardShell>
        <p>konten halaman</p>
      </DashboardShell>
    </NextIntlClientProvider>,
  );
}

describe("DashboardShell", () => {
  it("shows loading while the profile loads", () => {
    renderShell();
    expect(screen.getByText(idMessages.Common.loading)).toBeInTheDocument();
  });

  it("renders a signed-out explanation with a login link when signed out", () => {
    mocks.me.current = null;
    renderShell();
    expect(screen.getByText(idMessages.Admin.signedOutBody)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: idMessages.Nav.login })).toBeInTheDocument();
  });

  it("site_admin sees every nav item plus children and footer identity", () => {
    mocks.me.current = meAs("site_admin");
    renderShell();
    for (const label of [
      idMessages.Admin.dashboard,
      idMessages.Admin.events,
      idMessages.Admin.blog,
      idMessages.Admin.organizations,
      idMessages.Admin.divisions,
      idMessages.Admin.twibbons,
      idMessages.Admin.about,
      idMessages.Admin.media,
      idMessages.Admin.users,
      idMessages.Admin.forms,
      idMessages.Admin.analytics,
      idMessages.Admin.security,
    ]) {
      expect(screen.getByRole("link", { name: new RegExp(label) })).toBeInTheDocument();
    }
    expect(screen.getByText("konten halaman")).toBeInTheDocument();
    expect(screen.getByText(/budi@example\.com · site_admin/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: new RegExp(idMessages.Nav.home) })).toBeInTheDocument();
  });

  it("form_admin and pending see only dashboard, forms, and security", () => {
    mocks.me.current = meAs("form_admin");
    const view = renderShell();
    expect(screen.getByRole("link", { name: new RegExp(idMessages.Admin.forms) })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: new RegExp(idMessages.Admin.users) })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: new RegExp(idMessages.Admin.blog) })).not.toBeInTheDocument();
    view.unmount();

    mocks.me.current = meAs("pending");
    renderShell();
    expect(screen.queryByRole("link", { name: new RegExp(idMessages.Admin.analytics) })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: new RegExp(idMessages.Admin.security) })).toBeInTheDocument();
  });

  it("marks the exact current pathname active only", () => {
    mocks.me.current = meAs("site_admin");
    mocks.pathname.current = "/dashboard/forms";
    renderShell();
    const formsLink = screen.getByRole("link", { name: new RegExp(idMessages.Admin.forms) });
    expect(formsLink.closest("[data-active]")).toHaveAttribute("data-active", "true");
    const blogLink = screen.getByRole("link", { name: new RegExp(idMessages.Admin.blog) });
    expect(blogLink.closest("[data-active]")).toHaveAttribute("data-active", "false");
  });

  it("gates site-admin pages for form admins and pending users instead of rendering children", () => {
    mocks.me.current = meAs("form_admin");
    mocks.pathname.current = "/dashboard/users";
    renderShell();
    expect(screen.getByText(idMessages.Admin.noAccessTitle)).toBeInTheDocument();
    expect(screen.queryByText("konten halaman")).not.toBeInTheDocument();
    cleanup();
    mocks.me.current = meAs("pending");
    mocks.pathname.current = "/dashboard/forms";
    renderShell();
    expect(screen.getByText(idMessages.Admin.noAccessTitle)).toBeInTheDocument();
    expect(screen.queryByText("konten halaman")).not.toBeInTheDocument();
  });

  it("operators can open operator pages but not the forms list", () => {
    mocks.me.current = meAs("operator");
    mocks.pathname.current = "/dashboard/forms/form1/operator/scan";
    renderShell();
    expect(screen.getByText("konten halaman")).toBeInTheDocument();
    cleanup();
    mocks.pathname.current = "/dashboard/forms";
    renderShell();
    expect(screen.getByText(idMessages.Admin.noAccessTitle)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: new RegExp(idMessages.Admin.forms) })).not.toBeInTheDocument();
  });

  it("sign out calls the auth action then navigates to login", async () => {
    mocks.me.current = meAs("site_admin");
    const user = userEvent.setup();
    renderShell();
    await user.click(screen.getByRole("button", { name: idMessages.Common.signOut }));
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
    expect(mocks.push).toHaveBeenCalledWith("/login");
  });
});
