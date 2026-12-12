import { describe, expect, it } from "vitest";
import { setupAuthTest, signInAsRole } from "@/test/convexAuthHarness";
import { api } from "../_generated/api";

async function seedDivision(t: ReturnType<typeof setupAuthTest>) {
  const admin = await signInAsRole(t, "sa@example.com", "site_admin");
  const id = await admin.mutation(api.content.divisions.upsertDivision, {
    base: { kind: "core", sortOrder: 1 },
    translations: [
      { locale: "id", name: "Inti", description: "Desc ID", vision: "Visi", mission: "Misi" },
      { locale: "en", name: "Core", description: "Desc EN" },
    ],
  });
  return { admin, id };
}

describe("content/divisions", () => {
  it("public list returns core then divisions with members and programs, en fallback to id", async () => {
    const t = setupAuthTest();
    const { admin, id } = await seedDivision(t);
    const memberId = await admin.mutation(api.content.divisions.upsertMember, {
      divisionId: id,
      name: "Budi",
      roleKey: "chair",
      sortOrder: 1,
    });
    expect(typeof memberId).toBe("string");
    await admin.mutation(api.content.divisions.upsertProgram, {
      divisionId: id,
      sortOrder: 1,
      translations: [
        { locale: "id", title: "Program Kerja", description: "Proker ID" },
        { locale: "en", title: "Work Program", description: "Proker EN" },
      ],
    });

    const pubId = await t.query(api.content.divisions.listPublic, { locale: "id" });
    expect(pubId).toHaveLength(1);
    expect(pubId[0]?.name).toBe("Inti");
    expect(pubId[0]?.kind).toBe("core");
    expect(pubId[0]?.vision).toBe("Visi");
    expect(pubId[0]?.members[0]?.name).toBe("Budi");
    expect(pubId[0]?.members[0]?.roleKey).toBe("chair");
    expect(pubId[0]?.programs).toEqual([
      { title: "Program Kerja", description: "Proker ID", role: null },
    ]);

    const pubEn = await t.query(api.content.divisions.listPublic, { locale: "en" });
    expect(pubEn[0]?.name).toBe("Core");
    expect(pubEn[0]?.programs[0]?.title).toBe("Work Program");
  });

  it("upsertMember patches by id and removeMember deletes", async () => {
    const t = setupAuthTest();
    const { admin, id } = await seedDivision(t);
    const memberId = await admin.mutation(api.content.divisions.upsertMember, {
      divisionId: id,
      name: "Budi",
      roleKey: "member",
      sortOrder: 2,
    });
    const patched = await admin.mutation(api.content.divisions.upsertMember, {
      id: memberId,
      divisionId: id,
      name: "Budiman",
      roleKey: "secretary",
      customRole: "Sekretaris Umum",
      instagram: "@budiman",
      sortOrder: 1,
    });
    expect(patched).toBe(memberId);
    let pub = await t.query(api.content.divisions.listPublic, { locale: "id" });
    expect(pub[0]?.members[0]).toMatchObject({ name: "Budiman", roleKey: "secretary", customRole: "Sekretaris Umum" });

    await admin.mutation(api.content.divisions.removeMember, { id: memberId });
    pub = await t.query(api.content.divisions.listPublic, { locale: "id" });
    expect(pub[0]?.members).toEqual([]);
  });

  it("removeDivision cascades members, programs, and translations", async () => {
    const t = setupAuthTest();
    const { admin, id } = await seedDivision(t);
    await admin.mutation(api.content.divisions.upsertMember, {
      divisionId: id,
      name: "Budi",
      roleKey: "member",
      sortOrder: 1,
    });
    await admin.mutation(api.content.divisions.upsertProgram, {
      divisionId: id,
      sortOrder: 1,
      translations: [{ locale: "id", title: "P", description: "d" }],
    });
    await admin.mutation(api.content.divisions.removeDivision, { id });
    expect(await t.query(api.content.divisions.listPublic, { locale: "id" })).toEqual([]);
    const leftovers = await t.run(async (ctx) => ({
      members: await ctx.db.query("members").take(5),
      programs: await ctx.db.query("programs").take(5),
      programTranslations: await ctx.db.query("programTranslations").take(5),
      divisionTranslations: await ctx.db.query("divisionTranslations").take(5),
    }));
    expect(leftovers.members).toEqual([]);
    expect(leftovers.programs).toEqual([]);
    expect(leftovers.programTranslations).toEqual([]);
    expect(leftovers.divisionTranslations).toEqual([]);
  });

  it("upsertDivision deletes omitted en translation but keeps the id row", async () => {
    const t = setupAuthTest();
    const { admin, id } = await seedDivision(t);
    await admin.mutation(api.content.divisions.upsertDivision, {
      id,
      base: { kind: "core", sortOrder: 1 },
      translations: [{ locale: "id", name: "Inti", description: "Desc ID" }],
    });
    const rows = await admin.query(api.content.divisions.listAdmin, {});
    expect(rows[0]?.translations.map((r) => r.locale)).toEqual(["id"]);

    // Omitting id must not delete the id row either (divisions are always live).
    await admin.mutation(api.content.divisions.upsertDivision, {
      id,
      base: { kind: "core", sortOrder: 1 },
      translations: [{ locale: "en", name: "Core", description: "Desc EN" }],
    });
    const pub = await t.query(api.content.divisions.listPublic, { locale: "id" });
    expect(pub[0]?.name).toBe("Inti");
  });

  it("duplicate locale rejected for divisions and programs; program en removal deletes the row", async () => {
    const t = setupAuthTest();
    const { admin, id } = await seedDivision(t);
    await expect(
      admin.mutation(api.content.divisions.upsertDivision, {
        base: { kind: "core", sortOrder: 1 },
        translations: [
          { locale: "id", name: "A", description: "d" },
          { locale: "id", name: "B", description: "d" },
        ],
      }),
    ).rejects.toThrow(/duplicate locale/);

    const programId = await admin.mutation(api.content.divisions.upsertProgram, {
      divisionId: id,
      sortOrder: 1,
      translations: [
        { locale: "id", title: "P", description: "d" },
        { locale: "en", title: "P EN", description: "d en" },
      ],
    });
    await expect(
      admin.mutation(api.content.divisions.upsertProgram, {
        divisionId: id,
        sortOrder: 1,
        translations: [
          { locale: "id", title: "P", description: "d" },
          { locale: "id", title: "P2", description: "d" },
        ],
      }),
    ).rejects.toThrow(/duplicate locale/);

    await admin.mutation(api.content.divisions.upsertProgram, {
      id: programId,
      divisionId: id,
      sortOrder: 1,
      translations: [{ locale: "id", title: "P Baru", description: "d baru" }],
    });
    const adminList = await admin.query(api.content.divisions.listAdmin, {});
    expect(adminList[0]?.programs[0]?.translations).toEqual([
      { locale: "id", title: "P Baru", description: "d baru" },
    ]);

    await admin.mutation(api.content.divisions.removeProgram, { id: programId });
    const afterRemove = await admin.query(api.content.divisions.listAdmin, {});
    expect(afterRemove[0]?.programs).toEqual([]);
    const orphanTranslations = await t.run(async (ctx) =>
      ctx.db.query("programTranslations").take(10),
    );
    expect(orphanTranslations).toEqual([]);
    await expect(
      admin.mutation(api.content.divisions.removeProgram, { id: programId }),
    ).resolves.toBeNull();
  });

  it("admin endpoints require site_admin", async () => {
    const t = setupAuthTest();
    const { id } = await seedDivision(t);
    const formAdmin = await signInAsRole(t, "fa@example.com", "form_admin");
    await expect(formAdmin.query(api.content.divisions.listAdmin, {})).rejects.toThrow(/Requires role/);
    await expect(
      formAdmin.mutation(api.content.divisions.upsertMember, {
        divisionId: id,
        name: "X",
        roleKey: "member",
        sortOrder: 1,
      }),
    ).rejects.toThrow(/Requires role/);
  });
});
