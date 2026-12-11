// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  posts: { current: undefined as unknown },
  upsert: vi.fn(),
  remove: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: () => mocks.posts.current,
    useMutation: (ref: unknown) => {
      const name = getFunctionName(ref as never);
      if (name === "content/posts:upsert") return mocks.upsert;
      if (name === "content/posts:remove") return mocks.remove;
      throw new Error(`unexpected mutation ${name}`);
    },
  };
});
vi.mock("sonner", () => ({ toast: { success: mocks.toastSuccess, error: mocks.toastError } }));
vi.mock("@/features/dashboard/useMediaUpload", async () => {
  const React = await import("react");
  return {
    useMediaUpload: () => ({ upload: vi.fn() }),
    ImageUploadField: ({ id, label, onChange }: { id: string; label: string; onChange: (v: string) => void }) =>
      React.createElement("button", { id, type: "button", onClick: () => onChange("storage-cover") }, label),
  };
});

import { BlogDashboard } from "./BlogDashboard";
import idMessages from "../../../messages/id.json";

const publishedPost = {
  _id: "post1",
  _creationTime: 1,
  category: "Berita",
  authorName: "Redaksi",
  publishedAt: 1700000000000,
  tags: ["osis", "berita"],
  translations: [
    { _id: "t1", _creationTime: 1, postId: "post1", locale: "id", slug: "berita-satu", title: "Berita Satu", excerpt: "Ringkasan", contentMarkdown: "# Isi" },
    { _id: "t2", _creationTime: 2, postId: "post1", locale: "en", slug: "news-one", title: "News One", excerpt: "Summary", contentMarkdown: "# Body" },
  ],
};

const draftPost = {
  _id: "post2",
  _creationTime: 3,
  category: "Umum",
  authorName: "OSIS",
  tags: [],
  translations: [
    { _id: "t3", _creationTime: 3, postId: "post2", locale: "id", slug: "draf", title: "Draf Post", excerpt: "", contentMarkdown: "" },
  ],
};

beforeEach(() => {
  mocks.posts.current = undefined;
  mocks.upsert.mockReset();
  mocks.remove.mockReset();
  mocks.toastSuccess.mockReset();
  mocks.toastError.mockReset();
  mocks.upsert.mockResolvedValue("post-new");
  mocks.remove.mockResolvedValue(null);
});

afterEach(cleanup);

function renderBlog() {
  return render(
    <NextIntlClientProvider locale="id" messages={idMessages}>
      <BlogDashboard />
    </NextIntlClientProvider>,
  );
}

describe("BlogDashboard", () => {
  it("shows loading while posts load", () => {
    renderBlog();
    expect(screen.getByText(idMessages.Admin.loading)).toBeInTheDocument();
  });

  it("lists posts with published and draft badges", () => {
    mocks.posts.current = [publishedPost, draftPost];
    renderBlog();
    expect(screen.getByText("Berita Satu")).toBeInTheDocument();
    expect(screen.getByText("Draf Post")).toBeInTheDocument();
    expect(screen.getByText(idMessages.Admin.published)).toBeInTheDocument();
    expect(screen.getByText(idMessages.Admin.draft)).toBeInTheDocument();
  });

  it("selecting a post seeds the editor including tags and published switch", async () => {
    mocks.posts.current = [publishedPost];
    const user = userEvent.setup();
    renderBlog();
    await user.click(screen.getByText("Berita Satu"));
    expect(screen.getByLabelText(idMessages.Admin.title)).toHaveValue("Berita Satu");
    expect(screen.getByLabelText(idMessages.Admin.category)).toHaveValue("Berita");
    expect(screen.getByLabelText(idMessages.Admin.tags)).toHaveValue("osis, berita");
    expect(screen.getByRole("switch", { name: idMessages.Admin.published })).toHaveAttribute("data-state", "checked");
  });

  it("new post save defaults category/author, parses tags, omits blank en translation", async () => {
    mocks.posts.current = [];
    const user = userEvent.setup();
    renderBlog();
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Admin.newItem) }));
    await user.type(screen.getByLabelText(idMessages.Admin.title), "Judul Baru");
    await user.type(screen.getByLabelText(idMessages.Admin.tags), " satu, dua ,, tiga ");
    await user.click(screen.getByRole("button", { name: idMessages.Admin.save }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const arg = mocks.upsert.mock.calls[0]?.[0] as {
      id?: string;
      base: Record<string, unknown>;
      translations: Array<Record<string, unknown>>;
    };
    expect(arg.id).toBeUndefined();
    expect(arg.base.category).toBe("Umum");
    expect(arg.base.authorName).toBe("OSIS");
    expect(arg.base.tags).toEqual(["satu", "dua", "tiga"]);
    expect(arg.base.publishedAt).toBeUndefined();
    expect(arg.translations).toEqual([
      { locale: "id", slug: undefined, title: "Judul Baru", excerpt: "", contentMarkdown: "" },
    ]);
    expect(mocks.toastSuccess).toHaveBeenCalledWith(idMessages.Admin.saved);
  });

  it("re-saving a published post preserves its original publishedAt", async () => {
    mocks.posts.current = [publishedPost];
    const user = userEvent.setup();
    renderBlog();
    await user.click(screen.getByText("Berita Satu"));
    await user.click(screen.getByRole("button", { name: idMessages.Admin.save }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const arg = mocks.upsert.mock.calls[0]?.[0] as { base: { publishedAt?: number } };
    expect(arg.base.publishedAt).toBe(1700000000000);
  });

  it("en translation is included only when title or excerpt is filled", async () => {
    mocks.posts.current = [publishedPost];
    const user = userEvent.setup();
    renderBlog();
    await user.click(screen.getByText("Berita Satu"));
    await user.click(screen.getByRole("tab", { name: "English" }));
    expect(screen.getByLabelText(idMessages.Admin.title)).toHaveValue("News One");
    await user.clear(screen.getByLabelText(idMessages.Admin.title));
    await user.clear(screen.getByLabelText(idMessages.Admin.excerpt));
    // excerpt is a textarea labeled Ringkasan
    await user.click(screen.getByRole("button", { name: idMessages.Admin.save }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const arg = mocks.upsert.mock.calls[0]?.[0] as { translations: Array<{ locale: string }> };
    expect(arg.translations.map((t) => t.locale)).toEqual(["id"]);
  });

  it("publishing a draft stamps a fresh publishedAt", async () => {
    mocks.posts.current = [draftPost];
    const user = userEvent.setup();
    renderBlog();
    await user.click(screen.getByText("Draf Post"));
    await user.click(screen.getByRole("switch", { name: idMessages.Admin.published }));
    const before = Date.now();
    await user.click(screen.getByRole("button", { name: idMessages.Admin.save }));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    const arg = mocks.upsert.mock.calls[0]?.[0] as { base: { publishedAt?: number } };
    expect(arg.base.publishedAt).toBeGreaterThanOrEqual(before);
  });

  it("save failure toasts the error message", async () => {
    mocks.posts.current = [];
    mocks.upsert.mockRejectedValue(new Error("slug already in use"));
    const user = userEvent.setup();
    renderBlog();
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Admin.newItem) }));
    await user.click(screen.getByRole("button", { name: idMessages.Admin.save }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("slug already in use"));
  });

  it("delete requires confirmation and clears selection", async () => {
    mocks.posts.current = [publishedPost];
    const user = userEvent.setup();
    renderBlog();
    await user.click(screen.getByText("Berita Satu"));
    await user.click(screen.getByRole("button", { name: idMessages.Admin.delete }));
    expect(screen.getByText(idMessages.Admin.confirmDelete)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: idMessages.Admin.confirmDelete }));
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith({ id: "post1" }));
  });

  it("new post has no delete button", async () => {
    mocks.posts.current = [];
    const user = userEvent.setup();
    renderBlog();
    await user.click(screen.getByRole("button", { name: new RegExp(idMessages.Admin.newItem) }));
    expect(screen.queryByRole("button", { name: idMessages.Admin.delete })).not.toBeInTheDocument();
  });
});
