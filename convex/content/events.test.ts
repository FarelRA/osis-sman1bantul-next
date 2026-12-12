import { describe, expect, it } from "vitest";
import { setupAuthTest, signInAsRole } from "@/test/convexAuthHarness";
import { register } from "@convex-dev/rate-limiter/test";

function setupRsvpTest() {
  const t = setupAuthTest();
  register(t);
  return t;
}
import { api } from "../_generated/api";

const base = { date: 1_800_000_000_000, status: "upcoming" as const, published: true, rsvpEnabled: true };

async function seedEvent(t: ReturnType<typeof setupAuthTest>, opts: Partial<typeof base> = {}) {
  const admin = await signInAsRole(t, "sa@example.com", "site_admin");
  const id = await admin.mutation(api.content.events.upsert, {
    base: { ...base, ...opts },
    translations: [
      { locale: "id", title: "Acara Puncak", description: "Desc ID", contentMarkdown: "# Halo" },
    ],
  });
  return { admin, id };
}

describe("content/events public", () => {
  it("published event lists publicly with slugified title; draft does not", async () => {
    const t = setupRsvpTest();
    await seedEvent(t);
    await seedEvent(t, { published: false });
    const list = await t.query(api.content.events.listPublic, { locale: "id" });
    expect(list).toHaveLength(1);
    expect(list[0]?.slug).toBe("acara-puncak");
    expect(list[0]?.title).toBe("Acara Puncak");
    expect(list[0]?.rsvpEnabled).toBe(true);
  });

  it("getPublic resolves by slug, other-locale slug, and returns null for draft or missing", async () => {
    const t = setupRsvpTest();
    const { admin, id } = await seedEvent(t);
    await admin.mutation(api.content.events.upsert, {
      id,
      base,
      translations: [
        { locale: "id", title: "Acara Puncak", description: "Desc ID" },
        { locale: "en", title: "Peak Event", description: "Desc EN" },
      ],
    });
    const byId = await t.query(api.content.events.getPublic, { locale: "id", slug: "acara-puncak" });
    expect(byId?.event.title).toBe("Acara Puncak");
    expect(byId?.translations).toHaveLength(2);
    const byEnSlugFromId = await t.query(api.content.events.getPublic, { locale: "id", slug: "peak-event" });
    expect(byEnSlugFromId?.event.resolvedLocale).toBe("en");
    expect(byEnSlugFromId?.event.title).toBe("Peak Event");
    expect(await t.query(api.content.events.getPublic, { locale: "id", slug: "tidak-ada" })).toBeNull();

    await admin.mutation(api.content.events.upsert, {
      id,
      base: { ...base, published: false },
      translations: [{ locale: "id", title: "Acara Puncak", description: "Desc ID" }],
    });
    expect(await t.query(api.content.events.getPublic, { locale: "id", slug: "acara-puncak" })).toBeNull();
  });

  it("upcomingOnly filters done events; ordering is upcoming asc then past desc", async () => {
    const t = setupRsvpTest();
    const admin = await signInAsRole(t, "sa@example.com", "site_admin");
    const mk = (title: string, date: number, status: "upcoming" | "done") =>
      admin.mutation(api.content.events.upsert, {
        base: { date, status, published: true, rsvpEnabled: false },
        translations: [{ locale: "id", title, description: "d" }],
      });
    await mk("Nanti Dua", 3000, "upcoming");
    await mk("Nanti Satu", 1000, "upcoming");
    await mk("Lampau Baru", 2000, "done");
    await mk("Lampau Lama", 500, "done");
    const all = await t.query(api.content.events.listPublic, { locale: "id" });
    expect(all.map((e) => e.title)).toEqual(["Nanti Satu", "Nanti Dua", "Lampau Baru", "Lampau Lama"]);
    const upcoming = await t.query(api.content.events.listPublic, { locale: "id", upcomingOnly: true });
    expect(upcoming.map((e) => e.title)).toEqual(["Nanti Satu", "Nanti Dua"]);
  });

  it("unique slugs suffix collisions within a locale", async () => {
    const t = setupRsvpTest();
    await seedEvent(t);
    await seedEvent(t);
    const list = await t.query(api.content.events.listPublic, { locale: "id" });
    expect(list.map((e) => e.slug).sort()).toEqual(["acara-puncak", "acara-puncak-2"]);
  });

  it("duplicate locale in one upsert is rejected", async () => {
    const t = setupRsvpTest();
    const admin = await signInAsRole(t, "sa@example.com", "site_admin");
    await expect(
      admin.mutation(api.content.events.upsert, {
        base,
        translations: [
          { locale: "id", title: "Satu", description: "d" },
          { locale: "id", title: "Dua", description: "d" },
        ],
      }),
    ).rejects.toThrow(/duplicate locale/);
  });

  it("removing en translation deletes it; published id row is never deleted by upsert", async () => {
    const t = setupRsvpTest();
    const { admin, id } = await seedEvent(t);
    await admin.mutation(api.content.events.upsert, {
      id,
      base,
      translations: [
        { locale: "id", title: "Acara Puncak", description: "Desc ID" },
        { locale: "en", title: "Peak Event", description: "Desc EN" },
      ],
    });
    await admin.mutation(api.content.events.upsert, {
      id,
      base,
      translations: [{ locale: "id", title: "Acara Puncak", description: "Desc ID" }],
    });
    let pub = await t.query(api.content.events.getPublic, { locale: "id", slug: "acara-puncak" });
    expect(pub?.translations).toEqual([{ locale: "id", slug: "acara-puncak" }]);

    // Omitting id while published keeps the id row (editor safety guard).
    await admin.mutation(api.content.events.upsert, {
      id,
      base,
      translations: [{ locale: "en", title: "Peak Event", description: "Desc EN" }],
    });
    pub = await t.query(api.content.events.getPublic, { locale: "id", slug: "acara-puncak" });
    expect(pub?.event.title).toBe("Acara Puncak");
  });

  it("remove cascades translations and RSVPs; admin list requires site_admin", async () => {
    const t = setupRsvpTest();
    const { admin, id } = await seedEvent(t);
    await t.mutation(api.content.events.submitRsvp, {
      eventId: id,
      name: "Budi",
      attendance: "yes",
      guests: 2,
      phone: "0812000000",
    });
    await expect(t.query(api.content.events.listAdmin, {})).rejects.toThrow(/Sign in required/);
    await admin.mutation(api.content.events.remove, { id });
    expect(await t.query(api.content.events.listPublic, { locale: "id" })).toEqual([]);
    const leftovers = await t.run(async (ctx) => ({
      translations: await ctx.db.query("eventTranslations").take(10),
      rsvps: await ctx.db.query("eventRsvps").take(10),
    }));
    expect(leftovers.translations).toEqual([]);
    expect(leftovers.rsvps).toEqual([]);
  });
});

describe("content/events submitRsvp", () => {
  it("accepts valid RSVPs and trims fields; attendance no may omit phone", async () => {
    const t = setupRsvpTest();
    const { id } = await seedEvent(t);
    const rsvpId = await t.mutation(api.content.events.submitRsvp, {
      eventId: id,
      name: "  Budi  ",
      attendance: "no",
      guests: 1,
      message: "  titip salam  ",
    });
    const row = await t.run(async (ctx) => ctx.db.get("eventRsvps", rsvpId));
    expect(row?.name).toBe("Budi");
    expect(row?.message).toBe("titip salam");
    expect(row?.phone).toBeUndefined();
  });

  it("clamps guests into 1..10", async () => {
    const t = setupRsvpTest();
    const { id } = await seedEvent(t);
    for (const [input, expected] of [[0, 1], [99, 10], [3.9, 3], [-4, 1]] as const) {
      const rsvpId = await t.mutation(api.content.events.submitRsvp, {
        eventId: id,
        name: "Budi",
        attendance: "yes",
        guests: input,
        phone: "0812",
      });
      const row = await t.run(async (ctx) => ctx.db.get("eventRsvps", rsvpId));
      expect(row?.guests).toBe(expected);
    }
  });

  it("rejects short names, missing phone for attendees, and closed RSVP events", async () => {
    const t = setupRsvpTest();
    const { id } = await seedEvent(t);
    await expect(
      t.mutation(api.content.events.submitRsvp, { eventId: id, name: "B", attendance: "yes", guests: 1, phone: "0812" }),
    ).rejects.toThrow(/Name is required/);
    await expect(
      t.mutation(api.content.events.submitRsvp, { eventId: id, name: "Budi", attendance: "maybe", guests: 1 }),
    ).rejects.toThrow(/Phone is required/);
    await expect(
      t.mutation(api.content.events.submitRsvp, { eventId: id, name: "Budi", attendance: "maybe", guests: 1, phone: "   " }),
    ).rejects.toThrow(/Phone is required/);

    const closed = await seedEvent(t, { rsvpEnabled: false });
    await expect(
      t.mutation(api.content.events.submitRsvp, { eventId: closed.id, name: "Budi", attendance: "yes", guests: 1, phone: "0812" }),
    ).rejects.toThrow(/RSVP is not open/);
    const draft = await seedEvent(t, { published: false });
    await expect(
      t.mutation(api.content.events.submitRsvp, { eventId: draft.id, name: "Budi", attendance: "yes", guests: 1, phone: "0812" }),
    ).rejects.toThrow(/RSVP is not open/);
  });

  it("listRsvpsAdmin is site-admin only and returns newest first", async () => {
    const t = setupRsvpTest();
    const { id } = await seedEvent(t);
    await t.mutation(api.content.events.submitRsvp, {
      eventId: id, name: "Pertama", attendance: "yes", guests: 2, phone: "0812",
    });
    await t.mutation(api.content.events.submitRsvp, {
      eventId: id, name: "Kedua", attendance: "no", guests: 1,
    });
    await expect(t.query(api.content.events.listRsvpsAdmin, { eventId: id })).rejects.toThrow(
      /Sign in required/,
    );
    const formAdmin = await signInAsRole(t, "fa2@example.com", "form_admin");
    await expect(formAdmin.query(api.content.events.listRsvpsAdmin, { eventId: id })).rejects.toThrow(
      /Requires role/,
    );
    const admin = await signInAsRole(t, "rsvp-admin@example.com", "site_admin");
    const rows = await admin.query(api.content.events.listRsvpsAdmin, { eventId: id });
    expect(rows.map((r) => r.name)).toEqual(["Kedua", "Pertama"]);
    expect(rows[1]?.guests).toBe(2);
  });
});

describe("content/events RSVP admin", () => {
  it("admin can create, edit, check in/out, and delete RSVPs", async () => {
    const t = setupRsvpTest();
    const { admin, id: eventId } = await seedEvent(t);
    const rsvpId = await admin.mutation(api.content.events.createRsvpAdmin, {
      eventId,
      name: "Walk In",
      attendance: "yes",
      guests: 2,
      phone: "0812",
      generation: "2024",
    });
    let rows = await admin.query(api.content.events.listRsvpsAdmin, { eventId });
    expect(rows[0]?.generation).toBe("2024");

    await admin.mutation(api.content.events.setRsvpAttendance, { id: rsvpId, checkedIn: true });
    rows = await admin.query(api.content.events.listRsvpsAdmin, { eventId });
    expect(rows[0]?.checkedInAt).toBeTypeOf("number");

    await admin.mutation(api.content.events.updateRsvpAdmin, {
      id: rsvpId,
      name: "Walk In Fixed",
      checkedInAt: rows[0]?.checkedInAt ?? null,
      checkedOutAt: null,
    });
    rows = await admin.query(api.content.events.listRsvpsAdmin, { eventId });
    expect(rows[0]?.name).toBe("Walk In Fixed");

    await admin.mutation(api.content.events.setRsvpAttendance, { id: rsvpId, checkedOut: true });
    rows = await admin.query(api.content.events.listRsvpsAdmin, { eventId });
    expect(rows[0]?.checkedOutAt).toBeTypeOf("number");

    await admin.mutation(api.content.events.deleteRsvpAdmin, { id: rsvpId });
    rows = await admin.query(api.content.events.listRsvpsAdmin, { eventId });
    expect(rows).toHaveLength(0);
  });

  it("public submit persists the optional generation field", async () => {
    const t = setupRsvpTest();
    const { id: eventId } = await seedEvent(t);
    const rsvpId = await t.mutation(api.content.events.submitRsvp, {
      eventId,
      name: "Budi",
      attendance: "yes",
      guests: 1,
      phone: "0812",
      generation: "2023",
    });
    const row = await t.run(async (ctx) => ctx.db.get("eventRsvps", rsvpId));
    expect(row?.generation).toBe("2023");
  });
});

describe("RSVP public counts", () => {
  it("counts registrations and attending guests only", async () => {
    const t = setupRsvpTest();
    const { id: eventId } = await seedEvent(t);
    await t.mutation(api.content.events.submitRsvp, {
      eventId, name: "Satu", attendance: "yes", guests: 3, phone: "0812",
    });
    await t.mutation(api.content.events.submitRsvp, {
      eventId, name: "Dua", attendance: "no", guests: 5,
    });
    const counts = await t.query(api.content.events.getRsvpCounts, { eventId });
    expect(counts).toEqual({ total: 2, attendingGuests: 3 });
  });
});

describe("RSVP ticket lookup", () => {
  it("finds an RSVP by ticket id for door staff", async () => {
    const t = setupRsvpTest();
    const { admin, id: eventId } = await seedEvent(t);
    const rsvpId = await admin.mutation(api.content.events.createRsvpAdmin, {
      eventId,
      name: "Tamu Tiket",
      attendance: "yes",
      guests: 2,
      phone: "0812",
    });
    const found = await admin.query(api.content.events.getRsvpByTicket, {
      ticketId: String(rsvpId),
    });
    expect(found?.name).toBe("Tamu Tiket");
    expect(
      await admin.query(api.content.events.getRsvpByTicket, { ticketId: "bukan-id" }),
    ).toBeNull();
  });
});

describe("RSVP admin field updates", () => {
  it("rejects short names and applies attendance/guests/phone/generation edits", async () => {
    const t = setupRsvpTest();
    const { admin, id: eventId } = await seedEvent(t);
    const rsvpId = await admin.mutation(api.content.events.createRsvpAdmin, {
      eventId, name: "Semula", attendance: "yes", guests: 1,
    });
    await expect(
      admin.mutation(api.content.events.updateRsvpAdmin, { id: rsvpId, name: "x" }),
    ).rejects.toThrow(/Name is required/);
    await admin.mutation(api.content.events.updateRsvpAdmin, {
      id: rsvpId,
      attendance: "maybe",
      guests: 99,
      phone: " 0812 ",
      generation: " 2022 ",
      message: " catatan ",
    });
    const rows = await admin.query(api.content.events.listRsvpsAdmin, { eventId });
    expect(rows[0]).toMatchObject({
      attendance: "maybe",
      guests: 10,
      phone: "0812",
      generation: "2022",
      message: "catatan",
    });
  });
});

describe("RSVP admin search", () => {
  it("filters server-side by name, phone, and generation", async () => {
    const t = setupRsvpTest();
    const { admin, id: eventId } = await seedEvent(t);
    await admin.mutation(api.content.events.createRsvpAdmin, {
      eventId, name: "Cari Aku", attendance: "yes", guests: 1, phone: "0812000111", generation: "2021",
    });
    await admin.mutation(api.content.events.createRsvpAdmin, {
      eventId, name: "Orang Lain", attendance: "yes", guests: 1, phone: "0812000222",
    });
    const byName = await admin.query(api.content.events.listRsvpsAdmin, {
      eventId, search: "cari",
    });
    expect(byName.map((r) => r.name)).toEqual(["Cari Aku"]);
    const byGen = await admin.query(api.content.events.listRsvpsAdmin, {
      eventId, search: "2021",
    });
    expect(byGen.map((r) => r.name)).toEqual(["Cari Aku"]);
  });
});
