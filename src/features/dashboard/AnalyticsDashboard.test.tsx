// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  stats: { current: undefined as unknown },
  clearViews: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  recent: { current: [] as unknown },
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: (ref: unknown) => {
      const name = getFunctionName(ref as never);
      if (name === "analytics:listRecentVisits") return mocks.recent.current;
      return mocks.stats.current;
    },
    useMutation: () => mocks.clearViews,
  };
});
vi.mock("sonner", () => ({ toast: { success: mocks.toastSuccess, error: mocks.toastError } }));
vi.mock("@/components/ui/select", async () => await import("@/test/selectMock"));

import { AnalyticsDashboard } from "./AnalyticsDashboard";
import idMessages from "../../../messages/id.json";

beforeEach(() => {
  mocks.stats.current = undefined;
  mocks.clearViews.mockReset();
  mocks.clearViews.mockResolvedValue({ deleted: 3 });
  mocks.toastSuccess.mockReset();
  mocks.toastError.mockReset();
});

afterEach(cleanup);

function renderAnalytics() {
  return render(
    <NextIntlClientProvider locale="id" messages={idMessages}>
      <AnalyticsDashboard />
    </NextIntlClientProvider>,
  );
}

const stats = {
  viewsToday: 42,
  uniqueVisitors: 17,
  truncated: false,
  series: [
    { day: "2026-12-06", count: 10 },
    { day: "2026-12-07", count: 20 },
    { day: "2026-12-08", count: 5 },
    { day: "2026-12-09", count: 0 },
    { day: "2026-12-10", count: 30 },
    { day: "2026-12-11", count: 42 },
    { day: "2026-12-12", count: 42 },
  ],
  topPaths: [
    { path: "/acara", count: 12 },
    { path: "/blog", count: 3 },
  ],
  registrationsToday: 7,
  pendingVerification: 4,
  upcomingEvents: 2,
  totalForms: 9,
};

describe("AnalyticsDashboard", () => {
  it("shows loading while stats load", () => {
    renderAnalytics();
    expect(screen.getByText(idMessages.Admin.loading)).toBeInTheDocument();
  });

  it("renders localized stat cards, bars, top paths, and retention footer", () => {
    mocks.stats.current = stats;
    const { container } = renderAnalytics();
    expect(screen.getByText(idMessages.Admin.viewsToday)).toBeInTheDocument();
    expect(screen.getAllByText("42").length).toBeGreaterThan(0);
    expect(screen.getByText(idMessages.Admin.registrationsToday)).toBeInTheDocument();
    expect(screen.getByText(idMessages.Admin.pendingVerification)).toBeInTheDocument();
    expect(screen.getByText(idMessages.Admin.upcomingEvents)).toBeInTheDocument();
    expect(screen.getByText(idMessages.Admin.viewsSeries)).toBeInTheDocument();
    expect(screen.getByText(idMessages.Admin.topPaths)).toBeInTheDocument();
    expect(screen.getByText("/acara")).toBeInTheDocument();
    expect(screen.getByText(`${idMessages.Admin.totalForms}: 9 · ${idMessages.Admin.analyticsRetention}`)).toBeInTheDocument();
    // Bar widths scale to the max day (42 -> 100%, 21 would be 50%).
    const bars = container.querySelectorAll<HTMLElement>("[style*='width']");
    const widths = [...bars].map((b) => b.style.width);
    expect(widths).toContain("100%");
    expect(widths).toContain("24%");
    expect(widths).toContain("0%");
  });

  it("empty top paths shows the localized no-data note", () => {
    mocks.stats.current = { ...stats, topPaths: [] };
    renderAnalytics();
    expect(screen.getAllByText(idMessages.Admin.noDataYet).length).toBeGreaterThan(0);
  });

  it("all-zero week still renders bars at 0% without dividing by zero", () => {
    mocks.stats.current = {
      ...stats,
      viewsToday: 0,
      series: stats.series.map((d) => ({ ...d, count: 0 })),
    };
    const { container } = renderAnalytics();
    const bars = container.querySelectorAll<HTMLElement>("[style*='width']");
    for (const bar of bars) expect(bar.style.width).toBe("0%");
  });
});

describe("AnalyticsDashboard range and clear", () => {
  it("clear button asks for confirmation then wipes views", async () => {
    const { default: userEvent } = await import("@testing-library/user-event");
    const { waitFor } = await import("@testing-library/react");
    mocks.stats.current = stats;
    const user = userEvent.setup();
    renderAnalytics();
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Admin.clearViews) }));
    await user.click(screen.getByRole("button", { name: idMessages.Admin.confirmDelete }));
    await waitFor(() => expect(mocks.clearViews).toHaveBeenCalledWith({}));
  });
});
