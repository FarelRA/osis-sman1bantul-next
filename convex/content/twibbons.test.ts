import { describe, expect, it } from "vitest";
import { setupAuthTest, signInAsRole } from "@/test/convexAuthHarness";
import { api } from "../_generated/api";

async function seedTwibbon(
  t: ReturnType<typeof setupAuthTest>,
  opts: { published?: boolean; name?: string } = {},
) {
  const admin = await signInAsRole(t, "sa@example.com", "site_admin");
  const frameId = await t.run(async (ctx) =>
    ctx.storage.store(new Blob(["frame"], { type: "image/png" })),
  );
  const id = await admin.mutation(api.content.twibbons.upsert, {
    base: { frameStorageId: frameId, published: opts.published ?? true, sortOrder: 1 },
    translations: [
      {
        locale: "id",
        name: opts.name ?? "Twibbon Sekolah",
        captionTemplate: "Saya {nama}",
        fields: [{ key: "nama", label: "Nama", placeholder: "Nama kamu" }],
      },
    ],
  });
  return { admin, id, frameId };
}

describe("content/twibbons", () => {
  it("published twibbon lists and resolves publicly with a frame url", async () => {
    const t = setupAuthTest();
    await seedTwibbon(t);
    const list = await t.query(api.content.twibbons.listPublic, { locale: "id" });
    expect(list).toHaveLength(1);
    expect(list[0]?.slug).toBe("twibbon-sekolah");
    expect(list[0]?.captionTemplate).toBe("Saya {nama}");
    expect(list[0]?.fields).toEqual([{ key: "nama", label: "Nama", placeholder: "Nama kamu" }]);
    expect(typeof list[0]?.frameUrl).toBe("string");
    const pub = await t.query(api.content.twibbons.getPublic, { locale: "id", slug: "twibbon-sekolah" });
    expect(pub?.name).toBe("Twibbon Sekolah");
  });

  it("unpublished twibbons are hidden from public list and detail", async () => {
    const t = setupAuthTest();
    await seedTwibbon(t, { published: false, name: "Draf Frame" });
    expect(await t.query(api.content.twibbons.listPublic, { locale: "id" })).toEqual([]);
    expect(await t.query(api.content.twibbons.getPublic, { locale: "id", slug: "draf-frame" })).toBeNull();
  });

  it("en request falls back to id content; other-locale slug resolves in its own locale", async () => {
    const t = setupAuthTest();
    const { admin, id, frameId } = await seedTwibbon(t);
    const enList = await t.query(api.content.twibbons.listPublic, { locale: "en" });
    expect(enList[0]?.resolvedLocale).toBe("id");

    await admin.mutation(api.content.twibbons.upsert, {
      id,
      base: { frameStorageId: frameId, published: true, sortOrder: 1 },
      translations: [
        { locale: "id", name: "Twibbon Sekolah", captionTemplate: "Saya {nama}", fields: [] },
        { locale: "en", name: "School Twibbon", captionTemplate: "I am {nama}", fields: [] },
      ],
    });
    const pub = await t.query(api.content.twibbons.getPublic, { locale: "id", slug: "school-twibbon" });
    expect(pub?.name).toBe("School Twibbon");
    expect(pub?.resolvedLocale).toBe("en");
  });

  it("duplicate locale rejected; omitted en deleted; published id row kept", async () => {
    const t = setupAuthTest();
    const { admin, id, frameId } = await seedTwibbon(t);
    await expect(
      admin.mutation(api.content.twibbons.upsert, {
        base: { frameStorageId: frameId, published: true, sortOrder: 1 },
        translations: [
          { locale: "id", name: "A", captionTemplate: "x", fields: [] },
          { locale: "id", name: "B", captionTemplate: "x", fields: [] },
        ],
      }),
    ).rejects.toThrow(/duplicate locale/);

    await admin.mutation(api.content.twibbons.upsert, {
      id,
      base: { frameStorageId: frameId, published: true, sortOrder: 1 },
      translations: [
        { locale: "id", name: "Twibbon Sekolah", captionTemplate: "Saya {nama}", fields: [] },
        { locale: "en", name: "School Twibbon", captionTemplate: "I am {nama}", fields: [] },
      ],
    });
    await admin.mutation(api.content.twibbons.upsert, {
      id,
      base: { frameStorageId: frameId, published: true, sortOrder: 1 },
      translations: [{ locale: "id", name: "Twibbon Sekolah", captionTemplate: "Saya {nama}", fields: [] }],
    });
    const rows = await admin.query(api.content.twibbons.listAdmin, {});
    expect(rows[0]?.translations.map((r) => r.locale)).toEqual(["id"]);

    await admin.mutation(api.content.twibbons.upsert, {
      id,
      base: { frameStorageId: frameId, published: true, sortOrder: 1 },
      translations: [{ locale: "en", name: "School Twibbon", captionTemplate: "I am {nama}", fields: [] }],
    });
    const pub = await t.query(api.content.twibbons.getPublic, { locale: "id", slug: "twibbon-sekolah" });
    expect(pub?.name).toBe("Twibbon Sekolah");
  });

  it("remove deletes translations and the row; admin requires site_admin", async () => {
    const t = setupAuthTest();
    const { admin, id } = await seedTwibbon(t);
    await expect(t.query(api.content.twibbons.listAdmin, {})).rejects.toThrow(/Sign in required/);
    await admin.mutation(api.content.twibbons.remove, { id });
    expect(await t.query(api.content.twibbons.listPublic, { locale: "id" })).toEqual([]);
    expect(await t.run(async (ctx) => ctx.db.query("twibbonTranslations").take(5))).toEqual([]);
  });
});
