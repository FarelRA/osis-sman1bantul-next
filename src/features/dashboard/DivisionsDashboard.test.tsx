// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  divisions: { current: undefined as unknown },
  upsertDivision: vi.fn(),
  removeDivision: vi.fn(),
  upsertMember: vi.fn(),
  removeMember: vi.fn(),
  upsertProgram: vi.fn(),
  removeProgram: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const byName: Record<string, unknown> = {
    "content/divisions:upsertDivision": mocks.upsertDivision,
    "content/divisions:removeDivision": mocks.removeDivision,
    "content/divisions:upsertMember": mocks.upsertMember,
    "content/divisions:removeMember": mocks.removeMember,
    "content/divisions:upsertProgram": mocks.upsertProgram,
    "content/divisions:removeProgram": mocks.removeProgram,
  };
  return {
    useQuery: () => mocks.divisions.current,
    useMutation: (ref: unknown) => byName[getFunctionName(ref as never)],
  };
});
vi.mock("sonner", () => ({ toast: { success: mocks.toastSuccess, error: mocks.toastError } }));
vi.mock("@/components/ui/select", async () => await import("@/test/selectMock"));
vi.mock("@/features/dashboard/useMediaUpload", async () => {
  const React = await import("react");
  return {
    useMediaUpload: () => ({ upload: vi.fn() }),
    ImageUploadField: ({ id, label }: { id: string; label: string }) =>
      React.createElement("button", { id, type: "button" }, label),
  };
});

import { DivisionsDashboard } from "./DivisionsDashboard";
import idMessages from "../../../messages/id.json";

const existingDivision = {
  _id: "div1",
  _creationTime: 1,
  kind: "division",
  number: 1,
  sortOrder: 10,
  translations: [
    { _id: "t1", _creationTime: 1, divisionId: "div1", locale: "id", slug: "sekbid-1", name: "Sekbid Satu", description: "Desc ID", vision: "Visi" },
    { _id: "t2", _creationTime: 2, divisionId: "div1", locale: "en", slug: "division-1", name: "Division One", description: "Desc EN" },
  ],
  members: [
    { _id: "m1", _creationTime: 1, divisionId: "div1", name: "Budi", roleKey: "chair", customRole: "Ketua Umum", instagram: "@budi", sortOrder: 1 },
    { _id: "m2", _creationTime: 2, divisionId: "div1", name: "Ani", roleKey: "secretary", sortOrder: 2 },
  ],
  programs: [
    {
      _id: "p1",
      sortOrder: 1,
      translations: [
        { locale: "id", title: "Program Satu", description: "Detail ID" },
        { locale: "en", title: "Program One", description: "Detail EN" },
      ],
    },
  ],
};

beforeEach(() => {
  mocks.divisions.current = undefined;
  for (const fn of [mocks.upsertDivision, mocks.removeDivision, mocks.upsertMember, mocks.removeMember, mocks.upsertProgram, mocks.removeProgram, mocks.toastSuccess, mocks.toastError]) {
    fn.mockReset();
  }
  mocks.upsertDivision.mockResolvedValue("div-new");
  mocks.removeDivision.mockResolvedValue(null);
  mocks.upsertMember.mockResolvedValue("member-new");
  mocks.removeMember.mockResolvedValue(null);
  mocks.upsertProgram.mockResolvedValue("program-new");
});

afterEach(cleanup);

function renderDivisions() {
  return render(
    <NextIntlClientProvider locale="id" messages={idMessages}>
      <DivisionsDashboard />
    </NextIntlClientProvider>,
  );
}

async function selectExisting(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByText(/Sekbid Satu/));
}

describe("DivisionsDashboard", () => {
  it("shows loading while divisions load", () => {
    renderDivisions();
    expect(screen.getByText(idMessages.Admin.loading)).toBeInTheDocument();
  });

  it("lists divisions with number prefix and member counts, seeds editor on select", async () => {
    mocks.divisions.current = [existingDivision];
    const user = userEvent.setup();
    renderDivisions();
    expect(screen.getByText(/1\. Sekbid Satu/)).toBeInTheDocument();
    await selectExisting(user);
    expect(screen.getByLabelText(idMessages.Admin.name)).toHaveValue("Sekbid Satu");
    expect(screen.getByLabelText(idMessages.Admin.number)).toHaveValue(1);
    expect(screen.getByLabelText(idMessages.Admin.vision)).toHaveValue("Visi");
    // Member and program sections appear for an existing division.
    expect(screen.getByText("Budi")).toBeInTheDocument();
    expect(screen.getByText("Ani")).toBeInTheDocument();
    expect(screen.getByText("Program Satu")).toBeInTheDocument();
  });

  it("new division save converts empty number to undefined and hides member sections", async () => {
    mocks.divisions.current = [];
    const user = userEvent.setup();
    renderDivisions();
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Admin.newItem) }));
    expect(screen.queryByText(idMessages.Admin.addMember)).not.toBeInTheDocument();
    await user.type(screen.getByLabelText(idMessages.Admin.name), "Sekbid Baru");
    await user.click(screen.getByRole("button", { name: idMessages.Admin.save }));
    await waitFor(() => expect(mocks.upsertDivision).toHaveBeenCalled());
    const arg = mocks.upsertDivision.mock.calls[0]?.[0] as {
      id?: string;
      base: Record<string, unknown>;
      translations: Array<Record<string, unknown>>;
    };
    expect(arg.id).toBeUndefined();
    expect(arg.base.kind).toBe("division");
    expect(arg.base.number).toBeUndefined();
    expect(arg.base.sortOrder).toBe(10);
    expect(arg.translations[0]).toMatchObject({ name: "Sekbid Baru", vision: undefined });
  });

  it("member click seeds the member form; save sends the edited member", async () => {
    mocks.divisions.current = [existingDivision];
    const user = userEvent.setup();
    renderDivisions();
    await selectExisting(user);
    await user.click(screen.getByRole("button", { name: /Budi/ }));
    expect(screen.getByLabelText(idMessages.Admin.memberName)).toHaveValue("Budi");
    expect(screen.getByLabelText(idMessages.Admin.customRole)).toHaveValue("Ketua Umum");
    expect(screen.getByLabelText(idMessages.Admin.instagramUrl)).toHaveValue("@budi");
    await user.click(screen.getByRole("button", { name: idMessages.Admin.addMember }));
    await waitFor(() => expect(mocks.upsertMember).toHaveBeenCalled());
    expect(mocks.upsertMember).toHaveBeenCalledWith({
      id: "m1",
      divisionId: "div1",
      name: "Budi",
      roleKey: "chair",
      customRole: "Ketua Umum",
      photoStorageId: undefined,
      instagram: "@budi",
      sortOrder: 1,
    });
  });

  it("adding a new member sends undefined id and clears the member form", async () => {
    mocks.divisions.current = [existingDivision];
    const user = userEvent.setup();
    renderDivisions();
    await selectExisting(user);
    await user.type(screen.getByLabelText(idMessages.Admin.memberName), "Citra");
    await user.type(screen.getByLabelText(idMessages.Admin.instagramUrl), "@citra");
    await user.click(screen.getByRole("button", { name: idMessages.Admin.addMember }));
    await waitFor(() => expect(mocks.upsertMember).toHaveBeenCalled());
    const arg = mocks.upsertMember.mock.calls[0]?.[0] as { id?: string; name: string };
    expect(arg.id).toBeUndefined();
    expect(arg.name).toBe("Citra");
    await waitFor(() =>
      expect(screen.getByLabelText(idMessages.Admin.memberName)).toHaveValue(""),
    );
    // Reset clears name, custom role, instagram, and photo (role/sort remain).
    expect(screen.getByLabelText(idMessages.Admin.instagramUrl)).toHaveValue("");
  });

  it("member delete asks for confirmation before removing", async () => {
    mocks.divisions.current = [existingDivision];
    const user = userEvent.setup();
    renderDivisions();
    await selectExisting(user);
    const memberButtons = screen
      .getAllByRole("button", { name: idMessages.Admin.delete })
      .filter((b) => b.closest("li") !== null);
    expect(memberButtons).toHaveLength(2);
    await user.click(memberButtons[0]!);
    expect(mocks.removeMember).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: idMessages.Admin.confirmDelete }));
    await waitFor(() => expect(mocks.removeMember).toHaveBeenCalledWith({ id: "m1" }));
  });

  it("program click seeds titles; save sends both locales with sortOrder 1", async () => {
    mocks.divisions.current = [existingDivision];
    const user = userEvent.setup();
    renderDivisions();
    await selectExisting(user);
    await user.click(screen.getByRole("button", { name: "Program Satu" }));
    expect(screen.getByLabelText(`${idMessages.Admin.title} (ID)`)).toHaveValue("Program Satu");
    expect(screen.getByLabelText(`${idMessages.Admin.title} (EN)`)).toHaveValue("Program One");
    await user.click(screen.getByRole("button", { name: idMessages.Admin.addProgram }));
    await waitFor(() => expect(mocks.upsertProgram).toHaveBeenCalled());
    expect(mocks.upsertProgram).toHaveBeenCalledWith({
      id: "p1",
      divisionId: "div1",
      sortOrder: 1,
      translations: [
        { locale: "id", title: "Program Satu", description: "Detail ID" },
        { locale: "en", title: "Program One", description: "Detail EN" },
      ],
    });
  });

  it("en program translation requires an en title (description alone is dropped)", async () => {
    mocks.divisions.current = [existingDivision];
    const user = userEvent.setup();
    renderDivisions();
    await selectExisting(user);
    await user.type(screen.getByLabelText(`${idMessages.Admin.title} (ID)`), "Program Baru");
    await user.type(screen.getByLabelText(`${idMessages.Admin.description} (EN)`), "Only desc");
    await user.click(screen.getByRole("button", { name: idMessages.Admin.addProgram }));
    await waitFor(() => expect(mocks.upsertProgram).toHaveBeenCalled());
    const arg = mocks.upsertProgram.mock.calls[0]?.[0] as { translations: Array<{ locale: string }> };
    expect(arg.translations.map((t) => t.locale)).toEqual(["id"]);
  });

  it("division delete flow after confirmation", async () => {
    mocks.divisions.current = [existingDivision];
    const user = userEvent.setup();
    renderDivisions();
    await selectExisting(user);
    const trigger = screen
      .getAllByRole("button", { name: idMessages.Admin.delete })
      .find((b) => b.getAttribute("data-slot") === "alert-dialog-trigger");
    if (!trigger) throw new Error("confirm delete trigger missing");
    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: idMessages.Admin.confirmDelete }));
    await waitFor(() => expect(mocks.removeDivision).toHaveBeenCalledWith({ id: "div1" }));
  });
});
