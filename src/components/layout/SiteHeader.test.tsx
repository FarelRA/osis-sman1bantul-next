// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ pathname: { current: "/" } }));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...props }: { href: unknown; children: React.ReactNode }) => {
    let resolved = "#";
    if (typeof href === "string") resolved = href;
    else if (href && typeof href === "object") resolved = (href as { pathname: string }).pathname;
    return (
      <a href={resolved} {...props}>
        {children}
      </a>
    );
  },
  usePathname: () => mocks.pathname.current,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  redirect: vi.fn(),
  getPathname: ({ pathname }: { pathname: string }) => pathname,
}));
vi.mock("@/components/language-switcher", () => ({
  LanguageSwitcher: () => <button type="button">EN</button>,
}));

import { SiteHeader } from "./SiteHeader";
import idMessages from "../../../messages/id.json";

afterEach(() => {
  cleanup();
  mocks.pathname.current = "/";
  Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
});

function renderHeader() {
  return render(
    <NextIntlClientProvider locale="id" messages={idMessages}>
      <SiteHeader />
    </NextIntlClientProvider>,
  );
}

describe("SiteHeader", () => {
  it("renders brand, desktop nav links, and contact button", () => {
    renderHeader();
    expect(screen.getByAltText("OSIS SMAN 1 Bantul")).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Main" });
    for (const label of ["Beranda", "Pengurus", "Acara", "Ekskul", "Komunitas", "Blog", "Twibbon", "Tentang"]) {
      expect(within(nav).getByRole("link", { name: label })).toBeInTheDocument();
    }
    expect(within(nav).getByRole("link", { name: "Kontak" })).toBeInTheDocument();
    expect(screen.getByText("OSIS SMAN 1 Bantul")).toBeInTheDocument();
  });

  it("marks only the exact current path active", () => {
    mocks.pathname.current = "/events";
    renderHeader();
    const nav = screen.getByRole("navigation", { name: "Main" });
    const acara = within(nav).getByRole("link", { name: "Acara" });
    expect(acara.className).toContain("text-navy-700");
    const blog = within(nav).getByRole("link", { name: "Blog" });
    expect(blog.className).not.toContain("text-navy-700");
  });

  it("detail paths mark the parent link active with aria-current", () => {
    mocks.pathname.current = "/events/puncak";
    renderHeader();
    const nav = screen.getByRole("navigation", { name: "Main" });
    const link = within(nav).getByRole("link", { name: "Acara" });
    expect(link.className).toContain("text-navy-700");
    expect(link).toHaveAttribute("aria-current", "page");
  });

  it("localized detail paths mark the mapped parent link active", () => {
    mocks.pathname.current = "/acara/puncak";
    renderHeader();
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(within(nav).getByRole("link", { name: "Acara" })).toHaveAttribute("aria-current", "page");
  });

  it("mobile toggle opens and closes the mobile nav with localized labels", async () => {
    const user = userEvent.setup();
    renderHeader();
    expect(screen.queryByRole("navigation", { name: "Mobile" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Menu" }));
    const mobile = screen.getByRole("navigation", { name: "Mobile" });
    expect(within(mobile).getByRole("link", { name: "Acara" })).toBeInTheDocument();
    expect(within(mobile).getByRole("link", { name: "Kontak" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Tutup" }));
    expect(screen.queryByRole("navigation", { name: "Mobile" })).not.toBeInTheDocument();
  });

  it("clicking a mobile link closes the menu", async () => {
    const user = userEvent.setup();
    renderHeader();
    await user.click(screen.getByRole("button", { name: "Menu" }));
    const mobile = screen.getByRole("navigation", { name: "Mobile" });
    await user.click(within(mobile).getByRole("link", { name: "Blog" }));
    expect(screen.queryByRole("navigation", { name: "Mobile" })).not.toBeInTheDocument();
  });

  it("switches header styling past the scroll threshold", () => {
    const { container } = renderHeader();
    const header = container.querySelector("header");
    expect(header?.className).toContain("bg-gradient-to-b");
    Object.defineProperty(window, "scrollY", { value: 100, configurable: true });
    fireEvent.scroll(window);
    expect(header?.className).toContain("backdrop-blur-md");
    Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
    fireEvent.scroll(window);
    expect(header?.className).toContain("bg-gradient-to-b");
  });
});
