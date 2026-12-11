import { describe, expect, it } from "vitest";
import { setupAuthTest, signInAsRole } from "@/test/convexAuthHarness";
import { api } from "../_generated/api";

const now = Date.now();

async function seedPost(
  t: ReturnType<typeof setupAuthTest>,
  opts: { publishedAt?: number; title?: string } = {},
) {
  const admin = await signInAsRole(t, "sa@example.com", "site_admin");
  const id = await admin.mutation(api.content.posts.upsert, {
    base: {
      category: "Berita",
      authorName: "Redaksi",
      publishedAt: opts.publishedAt === undefined ? now - 1000 : opts.publishedAt,
      tags: ["osis"],
    },
    translations: [
      {
        locale: "id",
        title: opts.title ?? "Berita Sekolah",
        excerpt: "Ringkasan berita",
        contentMarkdown: "# Isi",
      },
    ],
  });
  return { admin, id };
}

describe("content/posts public", () => {
  it("only past-published posts list publicly; drafts and future posts are hidden", async () => {
    const t = setupAuthTest();
    const admin = await signInAsRole(t, "sa@example.com", "site_admin");
    await admin.mutation(api.content.posts.upsert, {
      base: { category: "Berita", authorName: "R", tags: [] },
      translations: [{ locale: "id", title: "Draf Tersembunyi", excerpt: "x", contentMarkdown: "x" }],
    });
    await seedPost(t, { publishedAt: now + 60_000, title: "Masa Depan" });
    await seedPost(t, { title: "Berita Sekolah" });
    const list = await t.query(api.content.posts.listPublic, { locale: "id" });
    expect(list.map((p) => p.title)).toEqual(["Berita Sekolah"]);
    expect(await t.query(api.content.posts.getPublic, { locale: "id", slug: "draf-tersembunyi" })).toBeNull();
    expect(await t.query(api.content.posts.getPublic, { locale: "id", slug: "masa-depan" })).toBeNull();
  });

  it("search matches title, excerpt, and category case-insensitively", async () => {
    const t = setupAuthTest();
    await seedPost(t, { title: "Berita Sekolah" });
    expect(await t.query(api.content.posts.listPublic, { locale: "id", search: "sekolah" })).toHaveLength(1);
    expect(await t.query(api.content.posts.listPublic, { locale: "id", search: "RINGKASAN" })).toHaveLength(1);
    expect(await t.query(api.content.posts.listPublic, { locale: "id", search: "berita" })).toHaveLength(1);
    expect(await t.query(api.content.posts.listPublic, { locale: "id", search: "tidakada" })).toEqual([]);
  });

  it("getPublic returns markdown and translations; en falls back to id content", async () => {
    const t = setupAuthTest();
    const { admin, id } = await seedPost(t);
    const pubEn = await t.query(api.content.posts.getPublic, { locale: "en", slug: "berita-sekolah" });
    expect(pubEn?.post.resolvedLocale).toBe("id");
    expect(pubEn?.contentMarkdown).toBe("# Isi");

    await admin.mutation(api.content.posts.upsert, {
      id,
      base: { category: "Berita", authorName: "Redaksi", publishedAt: now - 1000, tags: [] },
      translations: [
        { locale: "id", title: "Berita Sekolah", excerpt: "Ringkasan berita", contentMarkdown: "# Isi" },
        { locale: "en", title: "School News", excerpt: "Summary", contentMarkdown: "# Body" },
      ],
    });
    const pubId = await t.query(api.content.posts.getPublic, { locale: "id", slug: "school-news" });
    expect(pubId?.post.title).toBe("School News");
    expect(pubId?.post.resolvedLocale).toBe("en");
    expect(pubId?.translations).toHaveLength(2);
  });

  it("en-only rows are invisible to id list requests", async () => {
    const t = setupAuthTest();
    const admin = await signInAsRole(t, "sa@example.com", "site_admin");
    await admin.mutation(api.content.posts.upsert, {
      base: { category: "News", authorName: "R", publishedAt: now - 1000, tags: [] },
      translations: [{ locale: "en", title: "English Only", excerpt: "x", contentMarkdown: "x" }],
    });
    expect(await t.query(api.content.posts.listPublic, { locale: "id" })).toEqual([]);
    expect(await t.query(api.content.posts.listPublic, { locale: "en" })).toHaveLength(1);
  });

  it("remove deletes translations; admin upsert rejects duplicate locales", async () => {
    const t = setupAuthTest();
    const { admin, id } = await seedPost(t);
    await expect(
      admin.mutation(api.content.posts.upsert, {
        base: { category: "B", authorName: "R", tags: [] },
        translations: [
          { locale: "id", title: "Satu", excerpt: "x", contentMarkdown: "x" },
          { locale: "id", title: "Dua", excerpt: "x", contentMarkdown: "x" },
        ],
      }),
    ).rejects.toThrow(/duplicate locale/);
    await admin.mutation(api.content.posts.remove, { id });
    expect(await t.query(api.content.posts.listPublic, { locale: "id" })).toEqual([]);
    expect(await t.run(async (ctx) => ctx.db.query("postTranslations").take(5))).toEqual([]);
  });

  it("published id translation survives an upsert that omits it", async () => {
    const t = setupAuthTest();
    const { admin, id } = await seedPost(t);
    await admin.mutation(api.content.posts.upsert, {
      id,
      base: { category: "Berita", authorName: "Redaksi", publishedAt: now - 1000, tags: [] },
      translations: [{ locale: "en", title: "School News", excerpt: "s", contentMarkdown: "b" }],
    });
    const pub = await t.query(api.content.posts.getPublic, { locale: "id", slug: "berita-sekolah" });
    expect(pub?.post.title).toBe("Berita Sekolah");
  });
});
