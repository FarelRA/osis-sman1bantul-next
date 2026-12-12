// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, ...props }: { href?: unknown; children: React.ReactNode }) => (
    <a {...props} href="#">
      {children}
    </a>
  ),
  usePathname: () => "/ekskul",
  useRouter: () => ({ push: vi.fn() }),
  redirect: vi.fn(),
  getPathname: ({ pathname }: { pathname: string }) => pathname,
}));

import { OrgList } from "./OrgList";
import idMessages from "../../../messages/id.json";

afterEach(cleanup);

const orgs = [
  {
    id: "o1",
    slug: "sabaexploit",
    name: "SabaExploit",
    description: "Tim teknologi",
    tagline: "Technology & Academics",
    membersNote: "Anggota: 45 siswa",
    category: "Sports & Wellness",
    memberCount: 45,
    imageUrl: null,
    logoUrl: "https://files.example/logo.webp",
  },
  {
    id: "o2",
    slug: "tonti",
    name: "Tonti",
    description: "Baris berbaris",
    tagline: "Sports & Wellness",
    membersNote: "Anggota: 26 siswa",
    category: "Sports & Wellness",
    memberCount: 26,
    imageUrl: null,
    logoUrl: null,
  },
];

describe("OrgList", () => {
  it("renders tagline and members note, then filters by search text", async () => {
    const user = userEvent.setup();
    render(
      <NextIntlClientProvider locale="id" messages={idMessages}>
        <OrgList orgs={orgs} kind="club" readMoreLabel="Baca" emptyLabel="Kosong" />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("SabaExploit")).toBeInTheDocument();
    expect(screen.getByText("Technology & Academics")).toBeInTheDocument();
    expect(screen.getByText("Anggota: 45 siswa")).toBeInTheDocument();
    await user.type(screen.getByLabelText(idMessages.Common.search), "tonti");
    expect(screen.queryByText("SabaExploit")).not.toBeInTheDocument();
    expect(screen.getByText("Tonti")).toBeInTheDocument();
    await user.clear(screen.getByLabelText(idMessages.Common.search));
    await user.type(screen.getByLabelText(idMessages.Common.search), "tidakada");
    expect(screen.getByText(idMessages.Organizations.noResults)).toBeInTheDocument();
  });
});
