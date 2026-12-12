import { describe, expect, it } from "vitest";
import { setupAuthTest, signInAsRole } from "@/test/convexAuthHarness";
import { api } from "../_generated/api";

describe("content/site", () => {
  it("public get returns null with no settings", async () => {
    const t = setupAuthTest();
    expect(await t.query(api.content.site.getPublic, { locale: "id" })).toBeNull();
    expect(await t.query(api.content.site.getPublic, { locale: "en" })).toBeNull();
  });

  it("upsert inserts per locale and patches on second call; en falls back to id", async () => {
    const t = setupAuthTest();
    const admin = await signInAsRole(t, "sa@example.com", "site_admin");
    const id = await admin.mutation(api.content.site.upsert, {
      locale: "id",
      name: "OSIS SMAN 1 Bantul",
      tagline: "Tagline ID",
      contact: { email: "osis@example.com" },
    });
    expect(typeof id).toBe("string");
    const pubId = await t.query(api.content.site.getPublic, { locale: "id" });
    expect(pubId?.name).toBe("OSIS SMAN 1 Bantul");
    expect(pubId?.tagline).toBe("Tagline ID");
    expect(pubId?.vision).toBeNull();
    expect(pubId?.resolvedLocale).toBe("id");

    const pubEn = await t.query(api.content.site.getPublic, { locale: "en" });
    expect(pubEn?.name).toBe("OSIS SMAN 1 Bantul");
    expect(pubEn?.resolvedLocale).toBe("id");

    const again = await admin.mutation(api.content.site.upsert, {
      locale: "id",
      name: "OSIS Baru",
      contact: {},
    });
    expect(again).toBe(id);
    expect((await t.query(api.content.site.getPublic, { locale: "id" }))?.name).toBe("OSIS Baru");

    await admin.mutation(api.content.site.upsert, {
      locale: "en",
      name: "Student Council",
      contact: {},
    });
    expect((await t.query(api.content.site.getPublic, { locale: "en" }))?.name).toBe("Student Council");
    const adminList = await admin.query(api.content.site.listAdmin, {});
    expect(adminList).toHaveLength(2);
  });

  it("resolveSlug maps a slug in either locale to both locale slugs", async () => {
    const t = setupAuthTest();
    const admin = await signInAsRole(t, "sa@example.com", "site_admin");
    const eventId = await admin.mutation(api.content.events.upsert, {
      base: { date: 1_800_000_000_000, status: "upcoming", published: true, rsvpEnabled: false },
      translations: [
        { locale: "id", slug: "acara-puncak", title: "Puncak", description: "d" },
        { locale: "en", slug: "summit-day", title: "Summit", description: "d" },
      ],
    });
    expect(eventId).toBeTruthy();
    expect(await t.query(api.content.site.resolveSlug, { slug: "acara-puncak" })).toEqual({
      id: "acara-puncak",
      en: "summit-day",
    });
    expect(await t.query(api.content.site.resolveSlug, { slug: "summit-day" })).toEqual({
      id: "acara-puncak",
      en: "summit-day",
    });
    expect(await t.query(api.content.site.resolveSlug, { slug: "tidak-ada" })).toBeNull();
  });

  it("admin surface rejects anonymous, pending, and form_admin", async () => {
    const t = setupAuthTest();
    await expect(t.query(api.content.site.listAdmin, {})).rejects.toThrow(/Sign in required/);
    const pending = await signInAsRole(t, "p@example.com", "pending");
    await expect(pending.query(api.content.site.listAdmin, {})).rejects.toThrow(/Requires role/);
    const formAdmin = await signInAsRole(t, "fa@example.com", "form_admin");
    await expect(
      formAdmin.mutation(api.content.site.upsert, { locale: "id", name: "X", contact: {} }),
    ).rejects.toThrow(/Requires role/);
  });
});
