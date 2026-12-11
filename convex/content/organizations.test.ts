import { describe, expect, it } from "vitest";
import { setupAuthTest, signInAsRole } from "@/test/convexAuthHarness";
import { api } from "../_generated/api";

async function seedOrg(
  t: ReturnType<typeof setupAuthTest>,
  opts: { kind?: "club" | "community"; published?: boolean; name?: string } = {},
) {
  const admin = await signInAsRole(t, "sa@example.com", "site_admin");
  const id = await admin.mutation(api.content.organizations.upsert, {
    base: {
      kind: opts.kind ?? "club",
      socials: [{ label: "Instagram", url: "https://instagram.example/osis" }],
      published: opts.published ?? true,
      sortOrder: 1,
    },
    translations: [
      {
        locale: "id",
        name: opts.name ?? "Paskibra",
        tagline: "Baris rapi",
        description: "Desc ID",
        activities: ["Latihan rutin"],
      },
    ],
  });
  return { admin, id };
}

describe("content/organizations", () => {
  it("lists by kind publicly; drafts and wrong kind stay hidden", async () => {
    const t = setupAuthTest();
    await seedOrg(t, { kind: "club" });
    await seedOrg(t, { kind: "community", name: "Komunitas A" });
    await seedOrg(t, { kind: "club", name: "Draf", published: false });
    const clubs = await t.query(api.content.organizations.listPublic, { locale: "id", kind: "club" });
    expect(clubs.map((c) => c.name)).toEqual(["Paskibra"]);
    expect(clubs[0]?.socials).toEqual([{ label: "Instagram", url: "https://instagram.example/osis" }]);
    const communities = await t.query(api.content.organizations.listPublic, {
      locale: "id",
      kind: "community",
    });
    expect(communities.map((c) => c.name)).toEqual(["Komunitas A"]);
  });

  it("getPublic enforces kind match and published flag, resolves other-locale slugs", async () => {
    const t = setupAuthTest();
    const { admin, id } = await seedOrg(t);
    await admin.mutation(api.content.organizations.upsert, {
      id,
      base: {
        kind: "club",
        socials: [],
        published: true,
        sortOrder: 1,
      },
      translations: [
        { locale: "id", name: "Paskibra", description: "Desc ID", activities: [] },
        { locale: "en", name: "Flag Team", description: "Desc EN", activities: [] },
      ],
    });
    const pub = await t.query(api.content.organizations.getPublic, {
      locale: "id",
      kind: "club",
      slug: "flag-team",
    });
    expect(pub?.organization.name).toBe("Flag Team");
    expect(pub?.organization.resolvedLocale).toBe("en");
    expect(pub?.translations).toHaveLength(2);
    expect(
      await t.query(api.content.organizations.getPublic, { locale: "id", kind: "community", slug: "paskibra" }),
    ).toBeNull();
    const draft = await seedOrg(t, { name: "Draf Org", published: false });
    expect(
      await t.query(api.content.organizations.getPublic, {
        locale: "id",
        kind: "club",
        slug: "draf-org",
      }),
    ).toBeNull();
    void draft;
  });

  it("en list falls back to id rows when en translation is missing", async () => {
    const t = setupAuthTest();
    await seedOrg(t);
    const enList = await t.query(api.content.organizations.listPublic, { locale: "en", kind: "club" });
    expect(enList[0]?.name).toBe("Paskibra");
    expect(enList[0]?.resolvedLocale).toBe("id");
    expect(enList[0]?.availableLocales).toEqual(["id"]);
  });

  it("duplicate locale rejected; removing en deletes it; published id row kept", async () => {
    const t = setupAuthTest();
    const { admin, id } = await seedOrg(t);
    await expect(
      admin.mutation(api.content.organizations.upsert, {
        base: { kind: "club", socials: [], published: true, sortOrder: 1 },
        translations: [
          { locale: "id", name: "A", description: "d", activities: [] },
          { locale: "id", name: "B", description: "d", activities: [] },
        ],
      }),
    ).rejects.toThrow(/duplicate locale/);

    await admin.mutation(api.content.organizations.upsert, {
      id,
      base: { kind: "club", socials: [], published: true, sortOrder: 1 },
      translations: [
        { locale: "id", name: "Paskibra", description: "Desc ID", activities: [] },
        { locale: "en", name: "Flag Team", description: "Desc EN", activities: [] },
      ],
    });
    await admin.mutation(api.content.organizations.upsert, {
      id,
      base: { kind: "club", socials: [], published: true, sortOrder: 1 },
      translations: [{ locale: "id", name: "Paskibra", description: "Desc ID", activities: [] }],
    });
    const pub = await t.query(api.content.organizations.getPublic, {
      locale: "en",
      kind: "club",
      slug: "paskibra",
    });
    expect(pub?.translations).toEqual([{ locale: "id", slug: "paskibra" }]);

    await admin.mutation(api.content.organizations.remove, { id });
    expect(
      await t.query(api.content.organizations.listPublic, { locale: "id", kind: "club" }),
    ).toEqual([]);
    expect(await t.run(async (ctx) => ctx.db.query("organizationTranslations").take(5))).toEqual([]);
  });

  it("admin endpoints require site_admin", async () => {
    const t = setupAuthTest();
    const formAdmin = await signInAsRole(t, "fa@example.com", "form_admin");
    await expect(formAdmin.query(api.content.organizations.listAdmin, {})).rejects.toThrow(/Requires role/);
    await expect(t.query(api.content.organizations.listAdmin, {})).rejects.toThrow(/Sign in required/);
  });
});
