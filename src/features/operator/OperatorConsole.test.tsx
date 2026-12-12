// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  staff: { current: undefined as unknown },
  stats: { current: undefined as unknown },
  broadcasts: { current: undefined as unknown },
  deskCount: { current: undefined as unknown },
  postBroadcast: vi.fn(),
  deleteBroadcast: vi.fn(),
  importDesk: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const byName: Record<string, unknown> = {
    "operator/operator:postBroadcast": mocks.postBroadcast,
    "operator/operator:deleteBroadcast": mocks.deleteBroadcast,
    "operator/operator:importDeskNumbers": mocks.importDesk,
  };
  return {
    useQuery: (ref: unknown) => {
      const name = getFunctionName(ref as never);
      if (name === "operator/operator:myStaff") return mocks.staff.current;
      if (name === "operator/operator:getStats") return mocks.stats.current;
      if (name === "operator/operator:listBroadcasts") return mocks.broadcasts.current;
      if (name === "operator/operator:deskNumberCount") return mocks.deskCount.current;
      if (
        name === "operator/operator:exportAttendees" ||
        name === "operator/operator:exportOperatorEvents"
      ) {
        return [];
      }
      throw new Error(`unexpected query ${name}`);
    },
    useMutation: (ref: unknown) => byName[getFunctionName(ref as never)],
  };
});
vi.mock("sonner", () => ({ toast: { success: mocks.toastSuccess, error: mocks.toastError } }));
vi.mock("@/components/ui/select", async () => await import("@/test/selectMock"));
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
  usePathname: () => "/dashboard/forms/form1/operator",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  redirect: vi.fn(),
  getPathname: ({ pathname }: { pathname: string }) => pathname,
}));

import { OperatorConsole } from "./OperatorConsole";
import idMessages from "../../../messages/id.json";

const leadStaff = { isLead: true, allowedActions: ["check_in"], allowedLocationIds: [] };

beforeEach(() => {
  mocks.staff.current = undefined;
  mocks.stats.current = undefined;
  mocks.broadcasts.current = undefined;
  mocks.deskCount.current = undefined;
  for (const fn of [mocks.postBroadcast, mocks.deleteBroadcast, mocks.importDesk, mocks.toastSuccess, mocks.toastError]) {
    fn.mockReset();
  }
  mocks.postBroadcast.mockResolvedValue("bc1");
  mocks.deleteBroadcast.mockResolvedValue(null);
  mocks.importDesk.mockResolvedValue({ imported: 2 });
});

afterEach(cleanup);

function renderConsole() {
  return render(
    <NextIntlClientProvider locale="id" messages={idMessages}>
      <OperatorConsole formId={"form1" as never} />
    </NextIntlClientProvider>,
  );
}

describe("OperatorConsole", () => {
  it("shows no-access when not staff", () => {
    mocks.staff.current = null;
    renderConsole();
    expect(screen.getByText(idMessages.Operator.noAccess)).toBeInTheDocument();
  });

  it("renders stats, occupancy, feed, and broadcasts for a lead", () => {
    mocks.staff.current = leadStaff;
    mocks.broadcasts.current = [{ _id: "b1", message: "Gate dibuka", createdAt: 1 }];
    mocks.deskCount.current = 12;
    mocks.stats.current = {
      total: 20,
      byStatus: {},
      checkedIn: 5,
      merchGiven: 3,
      locations: [{ locationId: "loc1", name: "Gerbang 1", count: 4 }],
      recentEvents: [
        { _id: "e1", type: "check_in", code: "REG-AAA0000001", name: "Budi", locationName: "Gerbang 1", createdAt: Date.UTC(2026, 0, 5, 3, 30, 0) },
      ],
    };
    renderConsole();
    expect(screen.getByText("Gate dibuka")).toBeInTheDocument();
    expect(screen.getByText(idMessages.Operator.occupancy)).toBeInTheDocument();
    expect(screen.getAllByText("Gerbang 1").length).toBeGreaterThan(0);
    expect(screen.getByText("Budi")).toBeInTheDocument();
    expect(screen.getByText(idMessages.Operator.deskCount.replace("{count}", "12"))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: new RegExp(idMessages.Operator.openScanner) })).toHaveAttribute(
      "href",
      "/dashboard/forms/form1/operator/scan",
    );
  });

  it("posts a broadcast as lead", async () => {
    mocks.staff.current = leadStaff;
    mocks.broadcasts.current = [];
    mocks.stats.current = { total: 0, byStatus: {}, checkedIn: 0, merchGiven: 0, locations: [], recentEvents: [] };
    mocks.deskCount.current = 0;
    const user = userEvent.setup();
    renderConsole();
    await user.type(
      screen.getByPlaceholderText(idMessages.Operator.broadcastPlaceholder),
      "Mulai antrean dua",
    );
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Operator.postBroadcast) }));
    await waitFor(() =>
      expect(mocks.postBroadcast).toHaveBeenCalledWith({ formId: "form1", message: "Mulai antrean dua" }),
    );
  });

  it("imports desk CSV with header skipped, quoted names, and column mapping", async () => {
    mocks.staff.current = leadStaff;
    mocks.broadcasts.current = [];
    mocks.stats.current = { total: 0, byStatus: {}, checkedIn: 0, merchGiven: 0, locations: [], recentEvents: [] };
    mocks.deskCount.current = 0;
    const user = userEvent.setup();
    renderConsole();
    const csv = 'nomor,nama,kelas,x,meja\nP-001,"Budi, Santoso",XII,foo,A7\nP-002,Sari,XII,bar,B3';
    const file = new File([csv], "desk.csv", { type: "text/csv" });
    const input = screen.getByLabelText(idMessages.Operator.deskTitle, { exact: false });
    await user.upload(input, file);
    await waitFor(() => expect(mocks.importDesk).toHaveBeenCalled());
    expect(mocks.importDesk).toHaveBeenCalledWith({
      formId: "form1",
      rows: [
        { participantNumber: "P-001", name: "Budi, Santoso", deskNumber: "A7" },
        { participantNumber: "P-002", name: "Sari", deskNumber: "B3" },
      ],
    });
    expect(mocks.toastSuccess).toHaveBeenCalledWith(idMessages.Operator.deskImported);
  });
});

describe("OperatorConsole feed and broadcast delete", () => {
  it("deletes a broadcast after confirmation dialog action", async () => {
    mocks.staff.current = leadStaff;
    mocks.broadcasts.current = [{ _id: "b1", message: "Gate dibuka", createdAt: 1 }];
    mocks.stats.current = { total: 0, byStatus: {}, checkedIn: 0, merchGiven: 0, locations: [], recentEvents: [] };
    mocks.deskCount.current = 0;
    const user = userEvent.setup();
    renderConsole();
    await user.click(screen.getByRole("button", { name: idMessages.Operator.deleteBroadcast }));
    await waitFor(() => expect(mocks.deleteBroadcast).toHaveBeenCalledWith({ id: "b1" }));
  });
});
