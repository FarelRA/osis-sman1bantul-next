// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Markdown } from "./Markdown";

afterEach(cleanup);

describe("Markdown", () => {
  it("renders headings, emphasis, and links", () => {
    render(<Markdown>{"# Judul\n\nTeks **tebal** dan [tautan](https://example.com)."}</Markdown>);
    expect(screen.getByRole("heading", { level: 1, name: "Judul" })).toBeInTheDocument();
    expect(screen.getByText("tebal")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "tautan" })).toHaveAttribute("href", "https://example.com");
  });

  it("renders GFM tables", () => {
    render(<Markdown>{"| A | B |\n|---|---|\n| 1 | 2 |"}</Markdown>);
    expect(screen.getByRole("cell", { name: "1" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "2" })).toBeInTheDocument();
  });

  it("renders admin-authored raw HTML (owner decision 2026-12-15)", () => {
    const { container } = render(
      <Markdown>{"Aman <b>berani</b> <img src=x alt='gambar'>"}</Markdown>,
    );
    expect(container.querySelector("b")?.textContent).toBe("berani");
    expect(container.querySelector("img")).not.toBeNull();
    expect(container.textContent).toContain("Aman");
  });

  it("applies the custom className alongside prose classes", () => {
    const { container } = render(<Markdown className="custom-x">isi</Markdown>);
    expect(container.firstElementChild?.getAttribute("class")).toContain("custom-x");
    expect(container.firstElementChild?.getAttribute("class")).toContain("prose");
  });
});
