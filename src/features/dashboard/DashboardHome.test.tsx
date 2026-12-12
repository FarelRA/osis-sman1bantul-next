// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  me: { current: undefined as unknown },
  myForms: { current: undefined as unknown },
  stats: { current: undefined as unknown },
  toastError: vi.fn(),
  claimRole: vi.fn(),
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: (ref: unknown) => {
      const name = getFunctionName(ref as never);
      if (name === "users:getMe") return mocks.me.current;
      if (name === "operator/operator:myForms") return mocks.myForms.current;
      if (name === "analytics:getDashboardStats") return mocks.stats.current;
      throw new Error(`unexpected query ${name}`);
    },
    useMutation: () => mocks.claimRole,
  };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: mocks.toastError } }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...props }: { href: unknown; children: React.ReactNode }) => {
    let resolved = "#";
    if (typeof href === "string") resolved = href;
    else if (href && typeof href === "object") {
      const h = href as { pathname: string; params?: Record<string, string> };
      resolved = Object.entries(h.params ?? {}).reduce(
        (acc, [k, v]) => acc.replace(`[${k}]`, v),
        h.pathname,
      );
    }
    return (
      <a href={resolved} {...props}>
        {children}
      </a>
    );
  },
  usePathname: () => "/dashboard",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  redirect: vi.fn(),
  getPathname: ({ pathname }: { pathname: string }) => pathname,
}));

import { DashboardHome } from "./DashboardHome";
import idMessages from "../../../messages/id.json";

beforeEach(() => {
  mocks.me.current = undefined;
  mocks.myForms.current = undefined;
  mocks.stats.current = undefined;
  mocks.claimRole.mockReset();
  mocks.claimRole.mockResolvedValue("pending");
});

afterEach(cleanup);

function renderHome() {
  return render(
    <NextIntlClientProvider locale="id" messages={idMessages}>
      <DashboardHome />
    </NextIntlClientProvider>,
  );
}

describe("DashboardHome", () => {
  it("shows loading while the profile loads", () => {
    renderHome();
    expect(screen.getByText(idMessages.Common.loading)).toBeInTheDocument();
  });

  it("renders nothing when signed out (me null)", () => {
    mocks.me.current = null;
    const { container } = renderHome();
    expect(container).toBeEmptyDOMElement();
  });

  it("claims the role once for a pending user and shows the pending card", async () => {
    mocks.me.current = { _id: "u1", name: "Budi", role: "pending", preferredLocale: "id", email: "budi@example.com" };
    renderHome();
    expect(screen.getByText("Budi")).toBeInTheDocument();
    expect(screen.getByText("pending")).toBeInTheDocument();
    expect(screen.getByText(idMessages.Pending.title)).toBeInTheDocument();
    expect(screen.getByText(idMessages.Pending.body)).toBeInTheDocument();
    await waitFor(() => expect(mocks.claimRole).toHaveBeenCalledTimes(1));
    expect(mocks.claimRole).toHaveBeenCalledWith();
  });

  it("claim failures toast instead of rejecting silently", async () => {
    mocks.me.current = { _id: "u1", name: "Budi", role: "pending", preferredLocale: "id", email: "budi@example.com" };
    mocks.claimRole.mockRejectedValue(new Error("claim down"));
    renderHome();
    await waitFor(() => expect(mocks.claimRole).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("claim down"));
    expect(screen.getByText("Budi")).toBeInTheDocument();
  });

  it("claims once for established roles (operator-invite consumption) and hides the pending card", async () => {
    mocks.me.current = { _id: "u1", name: "Sinta", role: "site_admin", preferredLocale: "id", email: null };
    renderHome();
    expect(screen.getByText("Sinta")).toBeInTheDocument();
    expect(screen.getByText("site_admin")).toBeInTheDocument();
    expect(screen.queryByText(idMessages.Pending.title)).not.toBeInTheDocument();
    await waitFor(() => expect(mocks.claimRole).toHaveBeenCalledTimes(1));
  });

  it("lists assigned forms with console and scanner links for operators", () => {
    mocks.me.current = { _id: "u9", name: "Operator Satu", role: "operator", preferredLocale: "id", email: "op@example.com" };
    mocks.myForms.current = [
      { formId: "form1", slug: "sintesa", title: { id: "Form Sintesa" }, isLead: true },
      { formId: "form2", slug: "pstt", title: { id: "Form PSTT" }, isLead: false },
    ];
    renderHome();
    expect(screen.getByText(idMessages.Operator.myForms)).toBeInTheDocument();
    expect(screen.getByText("Form Sintesa")).toBeInTheDocument();
    const scanLinks = screen.getAllByRole("link", { name: new RegExp(idMessages.Operator.scanPage) });
    expect(scanLinks).toHaveLength(2);
    expect(scanLinks[0]).toHaveAttribute("href", "/dashboard/forms/form1/operator/scan");
    const teamLinks = screen.getAllByRole("link", { name: new RegExp(idMessages.Operator.teamPage) });
    expect(teamLinks).toHaveLength(1);
    expect(teamLinks[0]).toHaveAttribute("href", "/dashboard/forms/form1/operator/accounts");
  });

  it("shows stats cards and quick actions for site admins", () => {
    mocks.me.current = { _id: "u1", name: "Sinta", role: "site_admin", preferredLocale: "id", email: null };
    mocks.stats.current = {
      viewsToday: 42,
      registrationsToday: 3,
      pendingVerification: 5,
      upcomingEvents: 2,
      dailyViews: [],
      topPaths: [],
      totalForms: 9,
    };
    renderHome();
    expect(screen.getByText("42")).toBeInTheDocument();
    expect(screen.getByText(idMessages.Admin.viewsToday)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: idMessages.Admin.events })).toHaveAttribute("href", "/dashboard/events");
    expect(screen.getByRole("link", { name: idMessages.Admin.forms })).toHaveAttribute("href", "/dashboard/forms");
  });

  it("falls back to email for the title when name is missing", () => {
    mocks.me.current = { _id: "u1", role: "form_admin", preferredLocale: "id", email: "fa@example.com" };
    renderHome();
    expect(screen.getAllByText("fa@example.com").length).toBeGreaterThan(0);
  });
});
