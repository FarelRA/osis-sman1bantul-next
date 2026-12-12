// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it } from "vitest";
import { DivisionTabs } from "./DivisionTabs";
import idMessages from "../../../messages/id.json";

afterEach(cleanup);

type Member = {
  id: string;
  name: string;
  roleKey: string;
  customRole: string | null;
  photoUrl: string | null;
  instagram: string | null;
};

const member = (partial: Partial<Member>): Member => ({
  id: "m1",
  name: "Budi Santoso",
  roleKey: "chair",
  customRole: null,
  photoUrl: null,
  instagram: null,
  ...partial,
});

const divisions = [
  {
    id: "d1",
    kind: "core",
    number: null,
    slug: "inti",
    name: "Pengurus Inti",
    description: "Deskripsi inti",
    vision: "Visi inti",
    mission: null,
    imageUrl: null,
    teamPhotoUrl: null,
    members: [member({})],
    programs: [{ title: "Program Inti", description: "Detail program", role: null }],
  },
  {
    id: "d2",
    kind: "division",
    number: 1,
    slug: "sekbid-1",
    name: "Sekbid Satu",
    description: "Deskripsi satu",
    vision: null,
    mission: "Misi satu",
    imageUrl: null,
    teamPhotoUrl: null,
    members: [member({ id: "m2", name: "Ani Lestari", roleKey: "member", customRole: "Koordinator Lapangan" })],
    programs: [],
  },
];

function renderTabs(items = divisions) {
  return render(
    <NextIntlClientProvider locale="id" messages={idMessages}>
      <DivisionTabs divisions={items} />
    </NextIntlClientProvider>,
  );
}

describe("DivisionTabs", () => {
  it("falls back to the team photo when there is no division image", () => {
    renderTabs([
      {
        ...divisions[0]!,
        imageUrl: null,
        teamPhotoUrl: "https://files.example/team.webp",
      } as never,
    ]);
    const img = screen.getByAltText("Pengurus Inti");
    expect(img).toBeInTheDocument();
  });

  it("renders nothing for an empty divisions list", () => {
    const { container } = renderTabs([]);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the first division by default with members, vision, and programs", () => {
    renderTabs();
    expect(screen.getByRole("heading", { name: "Pengurus Inti" })).toBeInTheDocument();
    expect(screen.getByText("Deskripsi inti")).toBeInTheDocument();
    expect(screen.getByText("Visi inti")).toBeInTheDocument();
    expect(screen.queryByText("Misi satu")).not.toBeInTheDocument();
    expect(screen.getByText("Budi Santoso")).toBeInTheDocument();
    // Default role label comes from Council.roles.chair in id messages.
    expect(screen.getByText(idMessages.Council.roles.chair)).toBeInTheDocument();
    expect(screen.getByText("Program Inti")).toBeInTheDocument();
  });

  it("switches divisions on tab click and prefixes numbered divisions", async () => {
    const user = userEvent.setup();
    renderTabs();
    await user.click(screen.getByRole("tab", { name: "1. Sekbid Satu" }));
    expect(screen.getByRole("heading", { name: "Sekbid Satu" })).toBeInTheDocument();
    expect(screen.getByText("Misi satu")).toBeInTheDocument();
    expect(screen.queryByText("Program Inti")).not.toBeInTheDocument();
  });

  it("custom role wins over the translated role key", () => {
    renderTabs();
    void userEvent.setup();
    expect(screen.queryByText("Koordinator Lapangan")).not.toBeInTheDocument();
  });

  it("custom role is shown after switching to that division", async () => {
    const user = userEvent.setup();
    renderTabs();
    await user.click(screen.getByRole("tab", { name: "1. Sekbid Satu" }));
    expect(screen.getByText("Koordinator Lapangan")).toBeInTheDocument();
    expect(screen.getByText("Ani Lestari")).toBeInTheDocument();
  });

  it("member without a photo shows initials fallback", () => {
    renderTabs();
    expect(screen.getByText("BU")).toBeInTheDocument();
  });

  it("member with an instagram handle renders the link", () => {
    const withIg = [
      {
        ...divisions[0]!,
        members: [member({ instagram: "https://instagram.example/budi" })],
      },
    ];
    renderTabs(withIg);
    expect(screen.getByRole("link", { name: /Instagram/ })).toHaveAttribute(
      "href",
      "https://instagram.example/budi",
    );
  });

  it("falls back to the first division when active slug disappears", () => {
    const view = renderTabs();
    view.rerender(
      <NextIntlClientProvider locale="id" messages={idMessages}>
        <DivisionTabs divisions={[divisions[1]!]} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("heading", { name: "Sekbid Satu" })).toBeInTheDocument();
  });
});
