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
  fetchQuery: vi.fn(),
  occupants: { current: [] as unknown },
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
      if (name === "operator/operator:listOccupants") return mocks.occupants.current;
      if (name === "operator/operator:searchParticipants") return [];
      if (name === "operator/operator:getParticipantInfo") return undefined;
      if (
        name === "operator/operator:exportAttendees" ||
        name === "operator/operator:exportOperatorEvents"
      ) {
        return [];
      }
      throw new Error(`unexpected query ${name}`);
    },
    useMutation: (ref: unknown) => byName[getFunctionName(ref as never)],
    useConvex: () => ({ query: mocks.fetchQuery }),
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

const leadStaff = { isLead: true, allowedActions: ["check_in"], allowedLocationIds: [], allStations: true };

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
  mocks.fetchQuery.mockReset();
  mocks.fetchQuery.mockResolvedValue([]);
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
    expect(mocks.toastSuccess).toHaveBeenCalledWith(`${idMessages.Operator.deskImported} (2)`);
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
    await user.click(
      await screen.findByRole("button", { name: idMessages.Admin.confirmDelete }),
    );
    await waitFor(() => expect(mocks.deleteBroadcast).toHaveBeenCalledWith({ id: "b1" }));
  });
});

describe("OperatorConsole reaudit filters", () => {
  it("renders the verified count from byStatus", () => {
    mocks.staff.current = leadStaff;
    mocks.broadcasts.current = [];
    mocks.deskCount.current = 0;
    mocks.stats.current = {
      total: 20,
      byStatus: { verified: 7 },
      checkedIn: 5,
      merchGiven: 3,
      locations: [],
      recentEvents: [],
    };
    renderConsole();
    expect(screen.getByText(idMessages.Operator.verifiedCount)).toBeInTheDocument();
    expect(screen.getByText("7")).toBeInTheDocument();
  });

  it("filters the feed by operator name and hides exports from non-leads", async () => {
    mocks.staff.current = { isLead: false, allowedActions: ["check_in"], allowedLocationIds: [], allStations: true };
    mocks.broadcasts.current = [];
    mocks.deskCount.current = 0;
    mocks.stats.current = {
      total: 2,
      byStatus: {},
      checkedIn: 2,
      merchGiven: 0,
      locations: [],
      recentEvents: [
        { _id: "e1", type: "check_in", code: "REG-1", name: "Budi", operatorName: "Sinta Operator", locationId: null, locationName: null, createdAt: 1 },
        { _id: "e2", type: "check_in", code: "REG-2", name: "Ani", operatorName: "Rudi Operator", locationId: null, locationName: null, createdAt: 2 },
      ],
    };
    const user = userEvent.setup();
    renderConsole();
    expect(screen.queryByRole("button", { name: new RegExp(idMessages.Operator.exportAttendees) })).not.toBeInTheDocument();
    await user.type(
      screen.getByLabelText(idMessages.Operator.feedOperatorPlaceholder),
      "sinta",
    );
    expect(screen.getByText("Budi")).toBeInTheDocument();
    expect(screen.queryByText("Ani")).not.toBeInTheDocument();
  });
});

describe("OperatorConsole location drill-down", () => {
  it("clicking a location filters the feed to that location", async () => {
    mocks.staff.current = leadStaff;
    mocks.broadcasts.current = [];
    mocks.deskCount.current = 0;
    mocks.stats.current = {
      total: 2,
      byStatus: {},
      checkedIn: 2,
      merchGiven: 0,
      locations: [
        { locationId: "loc1", name: "Gerbang 1", count: 1 },
        { locationId: "loc2", name: "Aula", count: 1 },
      ],
      recentEvents: [
        { _id: "e1", type: "check_in", code: "REG-1", name: "Budi", operatorName: null, locationId: "loc1", locationName: "Gerbang 1", createdAt: 1 },
        { _id: "e2", type: "check_in", code: "REG-2", name: "Ani", operatorName: null, locationId: "loc2", locationName: "Aula", createdAt: 2 },
      ],
    };
    const user = userEvent.setup();
    renderConsole();
    await user.click(
      screen.getByRole("button", {
        name: new RegExp(`${idMessages.Operator.occupancy}: Gerbang 1`),
      }),
    );
    expect(screen.getByText("Budi")).toBeInTheDocument();
    expect(screen.queryByText("Ani")).not.toBeInTheDocument();
  });
});

describe("OperatorConsole reaudit exports", () => {
  it("export buttons fetch lazily on click for leads", async () => {
    mocks.staff.current = leadStaff;
    mocks.broadcasts.current = [];
    mocks.deskCount.current = 0;
    mocks.stats.current = { total: 0, byStatus: {}, checkedIn: 0, merchGiven: 0, locations: [], recentEvents: [] };
    mocks.fetchQuery.mockResolvedValue([]);
    const user = userEvent.setup();
    renderConsole();
    await user.click(screen.getByRole("button", { name: idMessages.Operator.exportAttendees }));
    await waitFor(() => expect(mocks.fetchQuery).toHaveBeenCalledTimes(1));
  });
});

describe("OperatorConsole roster", () => {
  it("clicking a location name opens the occupant roster", async () => {
    mocks.staff.current = leadStaff;
    mocks.broadcasts.current = [];
    mocks.deskCount.current = 0;
    mocks.occupants.current = [
      { id: "r1", code: "REG-1", name: "Penghuni Satu", status: "verified", phone: null, checkedInAt: 5, merchGivenAt: null },
    ];
    mocks.stats.current = {
      total: 1,
      byStatus: {},
      checkedIn: 1,
      merchGiven: 0,
      locations: [{ locationId: "loc1", name: "Gerbang 1", count: 1 }],
      recentEvents: [],
    };
    const user = userEvent.setup();
    renderConsole();
    await user.click(screen.getByRole("button", { name: "Gerbang 1" }));
    expect(await screen.findByText("Penghuni Satu")).toBeInTheDocument();
  });
});
