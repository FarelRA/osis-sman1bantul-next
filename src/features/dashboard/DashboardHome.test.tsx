// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  me: { current: undefined as unknown },
  claimRole: vi.fn(),
}));

vi.mock("convex/react", () => ({
  useQuery: () => mocks.me.current,
  useMutation: () => mocks.claimRole,
}));

import { DashboardHome } from "./DashboardHome";
import idMessages from "../../../messages/id.json";

beforeEach(() => {
  mocks.me.current = undefined;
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

  it("swallows claim failures", async () => {
    mocks.me.current = { _id: "u1", name: "Budi", role: "pending", preferredLocale: "id", email: "budi@example.com" };
    mocks.claimRole.mockRejectedValue(new Error("claim down"));
    renderHome();
    await waitFor(() => expect(mocks.claimRole).toHaveBeenCalledTimes(1));
    expect(screen.getByText("Budi")).toBeInTheDocument();
  });

  it("does not claim for established roles and hides the pending card", () => {
    mocks.me.current = { _id: "u1", name: "Sinta", role: "site_admin", preferredLocale: "id", email: null };
    renderHome();
    expect(screen.getByText("Sinta")).toBeInTheDocument();
    expect(screen.getByText("site_admin")).toBeInTheDocument();
    expect(screen.queryByText(idMessages.Pending.title)).not.toBeInTheDocument();
    expect(mocks.claimRole).not.toHaveBeenCalled();
  });

  it("falls back to email for the title when name is missing", () => {
    mocks.me.current = { _id: "u1", role: "form_admin", preferredLocale: "id", email: "fa@example.com" };
    renderHome();
    expect(screen.getAllByText("fa@example.com").length).toBeGreaterThan(0);
  });
});
