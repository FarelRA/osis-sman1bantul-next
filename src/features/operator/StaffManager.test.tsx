// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  me: { current: undefined as unknown },
  staffScope: { current: undefined as unknown },
  locations: { current: undefined as unknown },
  staff: { current: undefined as unknown },
  assignable: { current: undefined as unknown },
  upsertLocation: vi.fn(),
  swapLocations: vi.fn(),
  removeLocation: vi.fn(),
  upsertStaff: vi.fn(),
  removeStaff: vi.fn(),
  inviteOperator: vi.fn(),
  revokeOperatorInvite: vi.fn(),
  resendOperatorInvite: vi.fn(),
  pendingInvites: { current: [] as unknown },
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const byName: Record<string, unknown> = {
    "operator/operator:upsertLocation": mocks.upsertLocation,
    "operator/operator:swapLocations": mocks.swapLocations,
    "operator/operator:removeLocation": mocks.removeLocation,
    "operator/operator:upsertStaff": mocks.upsertStaff,
    "operator/operator:removeStaff": mocks.removeStaff,
    "operator/operator:inviteOperator": mocks.inviteOperator,
    "operator/operator:revokeOperatorInvite": mocks.revokeOperatorInvite,
    "operator/operator:resendOperatorInvite": mocks.resendOperatorInvite,
  };
  return {
    useQuery: (ref: unknown) => {
      const name = getFunctionName(ref as never);
      if (name === "users:getMe") return mocks.me.current;
      if (name === "operator/operator:myStaff") return mocks.staffScope.current;
      if (name === "operator/operator:listLocations") return mocks.locations.current;
      if (name === "operator/operator:listStaff") return mocks.staff.current;
      if (name === "users:listAssignableUsers") return mocks.assignable.current;
      if (name === "operator/operator:listPendingInvites") return mocks.pendingInvites.current;
      throw new Error(`unexpected query ${name}`);
    },
    useMutation: (ref: unknown) => byName[getFunctionName(ref as never)],
  };
});
vi.mock("sonner", () => ({ toast: { success: mocks.toastSuccess, error: mocks.toastError } }));
vi.mock("@/components/ui/select", async () => await import("@/test/selectMock"));

import { StaffManager } from "./StaffManager";
import idMessages from "../../../messages/id.json";

beforeEach(() => {
  mocks.me.current = { _id: "admin1", name: "Admin", role: "site_admin", preferredLocale: "id", email: "admin@example.com" };
  mocks.staffScope.current = { isLead: true, allowedActions: [], allowedLocationIds: [], allStations: true };
  mocks.locations.current = [{ _id: "loc1", _creationTime: 1, formId: "form1", name: "Gerbang 1", sortOrder: 1 }];
  mocks.staff.current = [
    {
      _id: "staff1",
      userId: "u-op",
      role: "operator",
      allowedActions: ["check_in"],
      allowedLocationIds: [],
        allStations: false,
      active: true,
      name: "Operator Satu",
      email: "op@example.com",
    },
  ];
  mocks.assignable.current = [
    { _id: "u-op", name: "Operator Satu", email: "op@example.com", role: "operator" },
    { _id: "u-2", name: "Dua", email: "dua@example.com", role: "pending" },
  ];
  for (const fn of [
    mocks.upsertLocation, mocks.removeLocation, mocks.upsertStaff,
    mocks.removeStaff, mocks.inviteOperator, mocks.toastSuccess, mocks.toastError,
  ]) {
    fn.mockReset();
  }
  mocks.upsertLocation.mockResolvedValue("loc2");
  mocks.removeLocation.mockResolvedValue(null);
  mocks.upsertStaff.mockResolvedValue("staff2");
  mocks.removeStaff.mockResolvedValue(null);
  mocks.inviteOperator.mockResolvedValue("invite1");
});

afterEach(cleanup);

function renderTeam() {
  return render(
    <NextIntlClientProvider locale="id" messages={idMessages}>
      <StaffManager formId={"form1" as never} />
    </NextIntlClientProvider>,
  );
}

describe("StaffManager", () => {
  it("shows no-access for non-lead staff", () => {
    mocks.staffScope.current = { isLead: false, allowedActions: ["check_in"], allowedLocationIds: [], allStations: true };
    renderTeam();
    expect(screen.getByText(idMessages.Operator.noAccess)).toBeInTheDocument();
  });

  it("adds a location", async () => {
    const user = userEvent.setup();
    renderTeam();
    await user.type(screen.getByLabelText(idMessages.Operator.locationName), "Aula");
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Operator.addLocation) }));
    await waitFor(() =>
      expect(mocks.upsertLocation).toHaveBeenCalledWith({ formId: "form1", name: "Aula", sortOrder: 2 }),
    );
  });

  it("assigns an existing user via the picker", async () => {
    const user = userEvent.setup();
    renderTeam();
    const selects = document.querySelectorAll("select");
    // First select is the assignment user picker.
    await user.selectOptions(selects[0] as HTMLElement, "u-2");
    await user.click(screen.getByRole("button", { name: idMessages.Operator.saveStaff }));
    await waitFor(() =>
      expect(mocks.upsertStaff).toHaveBeenCalledWith({
        userId: "u-2",
        formId: "form1",
        role: "operator",
        allowedActions: ["check_in", "merch", "location"],
        allowedLocationIds: [],
        allStations: false,
      }),
    );
  });

  it("invites a new operator by email with assignment payload", async () => {
    const user = userEvent.setup();
    renderTeam();
    await user.type(screen.getByLabelText(idMessages.Operator.operatorEmail), "baru@example.com");
    await user.click(screen.getByRole("button", { name: idMessages.Operator.inviteOperator }));
    await waitFor(() =>
      expect(mocks.inviteOperator).toHaveBeenCalledWith({
        formId: "form1",
        email: "baru@example.com",
        staffRole: "operator",
        allowedActions: ["check_in", "merch", "location"],
        allowedLocationIds: [],
        allStations: false,
      }),
    );
  });

  it("hides the user picker for lead operators but keeps invite", () => {
    mocks.me.current = { _id: "lead1", name: "Lead", role: "operator", preferredLocale: "id", email: "lead@example.com" };
    renderTeam();
    expect(screen.getByLabelText(idMessages.Operator.operatorEmail)).toBeInTheDocument();
    expect(screen.queryByLabelText(idMessages.Operator.selectUser)).not.toBeInTheDocument();
    expect(screen.getByText(/op@example\.com/)).toBeInTheDocument();
  });
});

describe("StaffManager removal and invite failure", () => {
  it("removing staff goes through confirmation", async () => {
    const user = userEvent.setup();
    renderTeam();
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Operator.removeStaff) }));
    expect(mocks.removeStaff).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: idMessages.Admin.confirmDelete }));
    await waitFor(() => expect(mocks.removeStaff).toHaveBeenCalledWith({ id: "staff1" }));
  });

  it("invite failure toasts the server message", async () => {
    mocks.inviteOperator.mockRejectedValue(new Error("An active invite already exists for this email"));
    const user = userEvent.setup();
    renderTeam();
    await user.type(screen.getByLabelText(idMessages.Operator.operatorEmail), "baru@example.com");
    await user.click(screen.getByRole("button", { name: idMessages.Operator.inviteOperator }));
    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith("An active invite already exists for this email"),
    );
  });
});

describe("StaffManager reaudit editing", () => {
  it("edits a staff row in place including the active switch", async () => {
    const user = userEvent.setup();
    renderTeam();
    await user.click(screen.getByRole("button", { name: idMessages.Operator.editStaff }));
    await user.click(document.querySelector("#edit-active-staff1") as HTMLElement);
    await user.click(screen.getByRole("button", { name: idMessages.Operator.save }));
    await waitFor(() =>
      expect(mocks.upsertStaff).toHaveBeenCalledWith(
        expect.objectContaining({
          id: "staff1",
          userId: "u-op",
          formId: "form1",
          role: "operator",
          active: false,
        }),
      ),
    );
  });

  it("renames a location in place", async () => {
    const user = userEvent.setup();
    renderTeam();
    await user.click(screen.getByRole("button", { name: idMessages.Operator.rename }));
    const input = screen.getByLabelText(idMessages.Operator.rename);
    await user.clear(input);
    await user.type(input, "Gerbang Baru");
    await user.click(screen.getByRole("button", { name: idMessages.Operator.save }));
    await waitFor(() =>
      expect(mocks.upsertLocation).toHaveBeenCalledWith({
        id: "loc1",
        formId: "form1",
        name: "Gerbang Baru",
        sortOrder: 1,
      }),
    );
  });

  it("lists pending invites with resend and revoke actions", async () => {
    mocks.pendingInvites.current = [
      { _id: "inv1", email: "pending@example.com", expiresAt: Date.now() + 86400000, staffRole: "operator" },
    ];
    mocks.resendOperatorInvite.mockResolvedValue(null);
    mocks.revokeOperatorInvite.mockResolvedValue(null);
    const user = userEvent.setup();
    renderTeam();
    expect(screen.getByText("pending@example.com")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: idMessages.Operator.resendInvite }));
    await waitFor(() =>
      expect(mocks.resendOperatorInvite).toHaveBeenCalledWith({ id: "inv1" }),
    );
    await user.click(screen.getByRole("button", { name: idMessages.Operator.revokeInvite }));
    await user.click(
      await screen.findByRole("button", { name: idMessages.Admin.confirmDelete }),
    );
    await waitFor(() =>
      expect(mocks.revokeOperatorInvite).toHaveBeenCalledWith({ id: "inv1" }),
    );
  });
});

describe("StaffManager reaudit ordering", () => {
  it("move-down swaps station order through swapLocations", async () => {
    mocks.locations.current = [
      { _id: "loc1", _creationTime: 1, formId: "form1", name: "Gerbang 1", sortOrder: 1 },
      { _id: "loc2", _creationTime: 2, formId: "form1", name: "Aula", sortOrder: 2 },
    ];
    const user = userEvent.setup();
    renderTeam();
    await user.click(screen.getAllByRole("button", { name: idMessages.Operator.moveDown })[0] as HTMLElement);
    await waitFor(() =>
      expect(mocks.swapLocations).toHaveBeenCalledWith({
        formId: "form1",
        idA: "loc1",
        idB: "loc2",
      }),
    );
  });
});
