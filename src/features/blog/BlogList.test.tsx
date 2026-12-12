// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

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
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/",
  redirect: vi.fn(),
  getPathname: ({ pathname }: { pathname: string }) => pathname,
}));

import { BlogList } from "./BlogList";
import idMessages from "../../../messages/id.json";

afterEach(cleanup);

const posts = [
  {
    id: "p1" as never,
    slug: "berita-satu",
    title: "Berita Satu",
    excerpt: "Ringkasan pertama",
    category: "Berita",
    authorName: "Redaksi",
    tags: [],
    publishedAt: 1700000000000,
    coverUrl: null,
    resolvedLocale: "id" as const,
    availableLocales: ["id"] as const,
  },
  {
    id: "p2" as never,
    slug: "berita-dua",
    title: "Kegiatan Dua",
    excerpt: "Ringkasan kedua",
    category: "Kegiatan",
    authorName: "Redaksi",
    tags: [],
    publishedAt: 1700000001000,
    coverUrl: null,
    resolvedLocale: "id" as const,
    availableLocales: ["id"] as const,
  },
];

function renderList(locale: "id" | "en" = "id", items = posts) {
  return render(
    <NextIntlClientProvider locale={locale} messages={idMessages}>
      <BlogList posts={items} locale={locale} />
    </NextIntlClientProvider>,
  );
}

describe("BlogList", () => {
  it("renders all posts initially", () => {
    renderList();
    expect(screen.getByText("Berita Satu")).toBeInTheDocument();
    expect(screen.getByText("Kegiatan Dua")).toBeInTheDocument();
  });

  it("filters by title case-insensitively", async () => {
    renderList();
    await userEvent.type(screen.getByLabelText("Cari"), "berita satu");
    expect(screen.getByText("Berita Satu")).toBeInTheDocument();
    expect(screen.queryByText("Kegiatan Dua")).not.toBeInTheDocument();
  });

  it("filters by excerpt and category", async () => {
    const user = userEvent.setup();
    renderList();
    await user.type(screen.getByLabelText("Cari"), "kedua");
    expect(screen.getByText("Kegiatan Dua")).toBeInTheDocument();
    expect(screen.queryByText("Berita Satu")).not.toBeInTheDocument();
    await user.clear(screen.getByLabelText("Cari"));
    await user.type(screen.getByLabelText("Cari"), "BERITA");
    expect(screen.getByText("Berita Satu")).toBeInTheDocument();
    expect(screen.queryByText("Kegiatan Dua")).not.toBeInTheDocument();
  });

  it("trims the query and restores the full list when cleared", async () => {
    const user = userEvent.setup();
    renderList();
    await user.type(screen.getByLabelText("Cari"), "  satu  ");
    expect(screen.queryByText("Kegiatan Dua")).not.toBeInTheDocument();
    await user.clear(screen.getByLabelText("Cari"));
    expect(screen.getByText("Kegiatan Dua")).toBeInTheDocument();
  });

  it("shows the empty message when nothing matches or there are no posts", async () => {
    const user = userEvent.setup();
    renderList();
    await user.type(screen.getByLabelText("Cari"), "tidakada");
    expect(screen.getByText(idMessages.Blog.noResults)).toBeInTheDocument();
    cleanup();
    renderList("id", []);
    expect(screen.getByText("Belum ada tulisan.")).toBeInTheDocument();
  });
});
