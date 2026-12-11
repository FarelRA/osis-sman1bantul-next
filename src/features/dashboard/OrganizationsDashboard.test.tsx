// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  orgs: { current: undefined as unknown },
  upsert: vi.fn(),
  remove: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: () => mocks.orgs.current,
    useMutation: (ref: unknown) => {
      const name = getFunctionName(ref as never);
      if (name === "content/organizations:upsert") return mocks.upsert;
      if (name === "content/organizations:remove") return mocks.remove;
      throw new Error(`unexpected mutation ${name}`);
    },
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

import { OrganizationsDashboard } from "./OrganizationsDashboard";
import idMessages from "../../../messages/id.json";

const existingOrg = {
  _id: "org1",
  _creationTime: 1,
  kind: "club",
  socials: [
    { label: "Instagram", url: "https://ig.example/osis" },
    { label: "Web", url: "https://web.example" },
  ],
  published: true,
  sortOrder: 3,
  translations: [
    {
      _id: "t1", _creationTime: 1, organizationId: "org1", locale: "id", slug: "paskibra",
      name: "Paskibra", tagline: "Baris rapi", description: "Desc ID", content: "Isi",
      membersNote: "50 anggota", activities: ["Latihan rutin", "Upacara"],
    },
  ],
};

beforeEach(() => {
  mocks.orgs.current = undefined;
  mocks.upsert.mockReset();
  mocks.remove.mockReset();
  mocks.toastSuccess.mockReset();
  mocks.toastError.mockReset();
  mocks.upsert.mockResolvedValue("org-new");
  mocks.remove.mockResolvedValue(null);
});

afterEach(cleanup);

function renderOrgs() {
  return render(
    <NextIntlClientProvider locale="id" messages={idMessages}>
      <OrganizationsDashboard />
    </NextIntlClientProvider>,
  );
}

describe("OrganizationsDashboard", () => {
  it("shows loading while orgs load", () => {
    renderOrgs();
    expect(screen.getByText(idMessages.Admin.loading)).toBeInTheDocument();
  });

  it("lists orgs with kind badges and seeds the editor on select", async () => {
    mocks.orgs.current = [existingOrg];
    const user = userEvent.setup();
    renderOrgs();
    expect(screen.getByText("Paskibra")).toBeInTheDocument();
    expect(screen.getByText(idMessages.Admin.club)).toBeInTheDocument();
    await user.click(screen.getByText("Paskibra"));
    expect(screen.getByLabelText(idMessages.Admin.name)).toHaveValue("Paskibra");
    expect(screen.getByLabelText(idMessages.Admin.tagline)).toHaveValue("Baris rapi");
    expect(screen.getByLabelText(idMessages.Admin.sortOrder)).toHaveValue(3);
    expect(screen.getByLabelText(idMessages.Admin.socials)).toHaveValue(
      "Instagram|https://ig.example/osis\nWeb|https://web.example",
    );
    expect(screen.getByLabelText(idMessages.Admin.activities)).toHaveValue("Latihan rutin\nUpacara");
    expect(screen.getByLabelText(idMessages.Admin.membersNote)).toHaveValue("50 anggota");
  });

  it("new save parses socials lines with fallbacks and splits activities", async () => {
    mocks.orgs.current = [];
    const user = userEvent.setup();
    renderOrgs();
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Admin.newItem) }));
    await user.type(screen.getByLabelText(idMessages.Admin.name), "Robotik");
    await user.type(screen.getByLabelText(idMessages.Admin.description), "Tim robot");
    await user.type(
      screen.getByLabelText(idMessages.Admin.socials),
      "Instagram | https://ig.example/robotik\n\nhttps://web.example/robotik\nLabelSaja|\nA|B|C",
    );
    await user.type(screen.getByLabelText(idMessages.Admin.activities), "  Latihan \n\nLomba  ");
    const kindSelect = document.querySelector("select") as HTMLSelectElement;
    await user.selectOptions(kindSelect, "community");
    await user.click(screen.getByRole("button", { name: idMessages.Admin.save }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const arg = mocks.upsert.mock.calls[0]?.[0] as {
      base: { kind: string; socials: Array<{ label: string; url: string }>; sortOrder: number };
      translations: Array<Record<string, unknown>>;
    };
    expect(arg.base.kind).toBe("community");
    expect(arg.base.socials).toEqual([
      { label: "Instagram", url: "https://ig.example/robotik" },
      { label: "https://web.example/robotik", url: "https://web.example/robotik" },
      { label: "LabelSaja", url: "LabelSaja" },
      { label: "A", url: "B" },
    ]);
    expect(arg.base.sortOrder).toBe(1);
    expect(arg.translations[0]).toMatchObject({ activities: ["Latihan", "Lomba"], tagline: undefined });
  });

  it("en translation is included only when en name or description is filled", async () => {
    mocks.orgs.current = [existingOrg];
    const user = userEvent.setup();
    renderOrgs();
    await user.click(screen.getByText("Paskibra"));
    await user.click(screen.getByRole("tab", { name: "English" }));
    await user.type(screen.getByLabelText(idMessages.Admin.description), "English desc");
    await user.click(screen.getByRole("button", { name: idMessages.Admin.save }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const arg = mocks.upsert.mock.calls[0]?.[0] as { translations: Array<{ locale: string }> };
    expect(arg.translations.map((t) => t.locale)).toEqual(["id", "en"]);
  });

  it("empty sort order saves as zero", async () => {
    mocks.orgs.current = [existingOrg];
    const user = userEvent.setup();
    renderOrgs();
    await user.click(screen.getByText("Paskibra"));
    await user.clear(screen.getByLabelText(idMessages.Admin.sortOrder));
    await user.click(screen.getByRole("button", { name: idMessages.Admin.save }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const arg = mocks.upsert.mock.calls[0]?.[0] as { base: { sortOrder: number } };
    expect(arg.base.sortOrder).toBe(0);
  });

  it("delete flow after confirmation", async () => {
    mocks.orgs.current = [existingOrg];
    const user = userEvent.setup();
    renderOrgs();
    await user.click(screen.getByText("Paskibra"));
    await user.click(screen.getByRole("button", { name: idMessages.Admin.delete }));
    await user.click(screen.getByRole("button", { name: idMessages.Admin.confirmDelete }));
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith({ id: "org1" }));
  });

  it("save failure toasts the error", async () => {
    mocks.orgs.current = [];
    mocks.upsert.mockRejectedValue(new Error("duplicate locale"));
    const user = userEvent.setup();
    renderOrgs();
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Admin.newItem) }));
    await user.click(screen.getByRole("button", { name: idMessages.Admin.save }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("duplicate locale"));
  });
});
