import { internalMutation } from "../_generated/server";
import { v } from "convex/values";

/**
 * DEV SEED. Sample content for local and preview deployments only.
 * Idempotent: refuses to run when content already exists.
 * Never run against a deployment whose content admins have entered for real
 * (guard: any existing post aborts the seed).
 */
/** Idempotent simple-form seed for wizard testing (dev/preview only). */
export const seedSimpleForm = internalMutation({
  args: {},
  returns: v.object({ seeded: v.boolean(), slug: v.string() }),
  handler: async (ctx) => {
    const slug = "pendaftaran-sintesa-2026";
    const existing = await ctx.db
      .query("forms")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (existing) return { seeded: false, slug };
    const admin = await ctx.db.query("users").take(1);
    const createdBy =
      admin[0]?._id ??
      (await ctx.db.insert("users", {
        role: "site_admin",
        preferredLocale: "id",
        name: "Seed Admin (dev placeholder)",
      }));
    const now = Date.now();
    await ctx.db.insert("forms", {
      slug,
      title: { id: "Pendaftaran SINTESA 2026", en: "SINTESA 2026 Registration" },
      description: { id: "Formulir pendaftaran peserta SINTESA 2026 (contoh)." },
      status: "active",
      quota: 0,
      steps: [
        {
          id: "seed-step-1",
          title: { id: "Identitas", en: "Identity" },
          fields: [
            { id: "sf1", key: "full_name", label: { id: "Nama lengkap", en: "Full name" }, type: "text", required: true },
            { id: "sf2", key: "whatsapp", label: { id: "Nomor WhatsApp", en: "WhatsApp number" }, type: "phone", required: true, placeholder: { id: "08xxxxxxxxxx" } },
            { id: "sf3", key: "school_origin", label: { id: "Asal sekolah", en: "School" }, type: "text", required: true },
            { id: "sf4", key: "nomor_induk", label: { id: "Nomor induk siswa", en: "Student number" }, type: "text", required: false },
          ],
        },
        {
          id: "seed-step-2",
          title: { id: "Pilihan", en: "Choices" },
          fields: [
            {
              id: "sf5", key: "shirt_size", label: { id: "Ukuran kaos", en: "Shirt size" }, type: "select", required: true,
              options: [
                { value: "S", label: { id: "S" } },
                { value: "M", label: { id: "M" } },
                { value: "L", label: { id: "L" } },
                { value: "XL", label: { id: "XL" } },
              ],
            },
            { id: "sf6", key: "motivation", label: { id: "Motivasi (opsional)", en: "Motivation (optional)" }, type: "textarea", required: false },
          ],
        },
      ],
      settings: {
        uniqueFieldKeys: ["whatsapp"],
        identityFieldKeys: { name: "full_name", phone: "whatsapp", studentNumber: "nomor_induk" },
        stepTimeoutSec: 900,
      },
      createdBy,
      createdAt: now,
      updatedAt: now,
    });
    return { seeded: true, slug };
  },
});

/** Advanced (doc + AI payment + assignment) e2e fixture form. Dev only by convention (slug-guarded). */
export const seedAdvancedE2E = internalMutation({
  args: {},
  returns: v.object({ seeded: v.boolean(), slug: v.string() }),
  handler: async (ctx) => {
    const slug = "e2e-advanced";
    const existing = await ctx.db
      .query("forms")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (existing) return { seeded: false, slug };
    const admin = await ctx.db.query("users").take(1);
    const createdBy =
      admin[0]?._id ??
      (await ctx.db.insert("users", {
        role: "site_admin",
        preferredLocale: "id",
        name: "Seed Admin (dev placeholder)",
      }));
    const now = Date.now();
    await ctx.db.insert("forms", {
      slug,
      title: { id: "E2E Advanced (uji)", en: "E2E Advanced (test)" },
      description: { id: "Formulir uji end-to-end: dokumen + pembayaran AI." },
      status: "active",
      quota: 0,
      steps: [
        {
          id: "e2e-step-1",
          title: { id: "Identitas", en: "Identity" },
          fields: [
            { id: "e2e-f1", key: "full_name", label: { id: "Nama lengkap", en: "Full name" }, type: "text", required: true },
            { id: "e2e-f2", key: "whatsapp", label: { id: "Nomor WhatsApp", en: "WhatsApp number" }, type: "phone", required: true },
            { id: "e2e-f3", key: "school_origin", label: { id: "Asal sekolah", en: "School" }, type: "text", required: true },
          ],
        },
      ],
      settings: {
        documentVerification: {
          title: { id: "Verifikasi Dokumen", en: "Document verification" },
          aiVerify: false,
          maxAttempts: 3,
          timeoutSec: 3600,
        },
        payment: {
          feeIDR: 1000,
          onlineEnabled: true,
          offlineEnabled: true,
          accounts: [
            { bankName: "BCA", accountNumber: "1234567890", accountHolder: "OSIS E2E Test" },
          ],
          offline: {
            location: "Pos E2E",
            hours: "08.00-15.00",
            deadline: now + 14 * 86400000,
          },
          timeoutSec: 7200,
          aiVerify: true,
          maxAttempts: 2,
          completionMessage: { id: "Pendaftaran E2E selesai." },
        },
        assignment: {
          classes: [{ name: "E2E-A", max: 10 }],
          gates: [{ name: "Gate E2E", max: 10 }],
        },
        uniqueFieldKeys: [],
        identityFieldKeys: { name: "full_name", phone: "whatsapp" },
        stepTimeoutSec: 900,
      },
      createdBy,
      createdAt: now,
      updatedAt: now,
    });
    return { seeded: true, slug };
  },
});

export const seedDev = internalMutation({
  args: {},
  returns: v.object({ seeded: v.boolean(), reason: v.string() }),
  handler: async (ctx) => {
    const existing = await ctx.db.query("posts").take(1);
    if (existing.length > 0) {
      return { seeded: false, reason: "content already exists" };
    }
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;

    const placeholder = (label: string, hue: string) =>
      ctx.storage.store(
        new Blob(
          [
            `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${hue}"/><stop offset="1" stop-color="#0f1729"/></linearGradient></defs><rect fill="url(#g)" width="1200" height="800"/><text x="50%" y="52%" fill="white" font-family="sans-serif" font-size="54" font-weight="700" text-anchor="middle">${label}</text></svg>`,
          ],
          { type: "image/svg+xml" },
        ),
      );

    const heroImg = await placeholder("OSIS SMAN 1 Bantul", "#2C3E7C");
    const eventImg = await placeholder("SINTESA 2026", "#1e2a54");
    const frameImg = await placeholder("TWIBBON", "#2C3E7C");

    // --- site settings (one row per locale) -----------------------------------
    for (const locale of ["id", "en"] as const) {
      await ctx.db.insert("siteSettings", {
        locale,
        name: "OSIS SMAN 1 Bantul",
        tagline:
          locale === "id"
            ? "Wadah aspirasi, kreativitas, dan kepemimpinan siswa."
            : "A home for student voice, creativity, and leadership.",
        vision:
          locale === "id"
            ? "Terwujudnya OSIS sebagai organisasi siswa yang inspiratif, inklusif, dan berprestasi."
            : "To become an inspiring, inclusive, and high-achieving student organisation.",
        mission:
          locale === "id"
            ? "Membangun budaya organisasi yang kolaboratif dan melayani seluruh siswa SMAN 1 Bantul."
            : "To build a collaborative organisation culture that serves every student of SMAN 1 Bantul.",
        aboutMarkdown:
          locale === "id"
            ? "OSIS SMA Negeri 1 Bantul adalah organisasi intra sekolah yang mewadahi aspirasi dan kegiatan siswa.\n\nMelalui 10 seksi bidang, ekskul, dan komunitas, OSIS mengoordinasikan berbagai acara sekolah sepanjang tahun ajaran."
            : "OSIS SMAN 1 Bantul is the student council of SMAN 1 Bantul senior high school.\n\nThrough 10 divisions, clubs, and communities, OSIS coordinates school events throughout the academic year.",
        contact: {
          instagram: "https://instagram.com/sabaevent",
          tiktok: "https://tiktok.com/@sabaevent",
          facebook: "https://facebook.com/humas.sabayouth",
        },
        address: "SMA Negeri 1 Bantul, Bantul, DI Yogyakarta",
      });
    }

    // --- divisions + core + sample members -------------------------------------
    const divisionDefs: Array<{
      kind: "core" | "division";
      number?: number;
      slug: string;
      nameId: string;
      nameEn: string;
      sortOrder: number;
    }> = [
      { kind: "core", slug: "ketua", nameId: "Ketua & Wakil Ketua", nameEn: "Chair & Vice Chair", sortOrder: 1 },
      { kind: "core", slug: "sekretaris", nameId: "Sekretaris", nameEn: "Secretary", sortOrder: 2 },
      { kind: "core", slug: "bendahara", nameId: "Bendahara", nameEn: "Treasurer", sortOrder: 3 },
      { kind: "division", number: 1, slug: "keagamaan", nameId: "Pembinaan Keagamaan", nameEn: "Religious Development", sortOrder: 11 },
      { kind: "division", number: 2, slug: "lingkungan", nameId: "Pembinaan Lingkungan & Upacara", nameEn: "Environment & Ceremony", sortOrder: 12 },
      { kind: "division", number: 3, slug: "pbb-pramuka", nameId: "PBB & Kepramukaan", nameEn: "Drill & Scouting", sortOrder: 13 },
      { kind: "division", number: 4, slug: "budaya", nameId: "Pembinaan Budaya", nameEn: "Cultural Development", sortOrder: 14 },
      { kind: "division", number: 5, slug: "humas-kir", nameId: "Humas & KIR", nameEn: "Public Relations & Research", sortOrder: 15 },
      { kind: "division", number: 6, slug: "koperasi", nameId: "Kewirausahaan & Koperasi", nameEn: "Entrepreneurship & Cooperative", sortOrder: 16 },
      { kind: "division", number: 7, slug: "olahraga-pmr", nameId: "Olahraga & PMR", nameEn: "Sports & Red Cross", sortOrder: 17 },
      { kind: "division", number: 8, slug: "seni", nameId: "Seni, Musik & Tari", nameEn: "Arts, Music & Dance", sortOrder: 18 },
      { kind: "division", number: 9, slug: "multimedia", nameId: "Desain & Multimedia", nameEn: "Design & Multimedia", sortOrder: 19 },
      { kind: "division", number: 10, slug: "jurnalistik", nameId: "Jurnalistik & Buletin", nameEn: "Journalism & Bulletin", sortOrder: 20 },
    ];
    const sampleNames = [
      "Alya Prameswari",
      "Bimas Aditama",
      "Citra Lestari",
      "Dimas Prasetyo",
      "Eka Rahmadani",
      "Fajar Nugroho",
      "Gita Savitri",
      "Hendra Wijaya",
      "Indira Kusuma",
      "Joko Santoso",
      "Kirana Ayu",
      "Lukman Hakim",
      "Maya Putri",
    ];
    let nameIdx = 0;
    for (const def of divisionDefs) {
      const divisionId = await ctx.db.insert("divisions", {
        kind: def.kind,
        number: def.number,
        imageStorageId: heroImg,
        teamPhotoStorageId: heroImg,
        sortOrder: def.sortOrder,
      });
      await ctx.db.insert("divisionTranslations", {
        divisionId,
        locale: "id",
        slug: def.slug,
        name: def.nameId,
        description: `Seksi ${def.nameId} (contoh konten awal).`,
      });
      await ctx.db.insert("divisionTranslations", {
        divisionId,
        locale: "en",
        slug: def.slug,
        name: def.nameEn,
        description: `${def.nameEn} division (sample starter content).`,
      });
      const roleKey =
        def.kind === "core"
          ? def.slug === "ketua"
            ? ("chair" as const)
            : def.slug === "sekretaris"
              ? ("secretary" as const)
              : ("treasurer" as const)
          : ("coordinator" as const);
      await ctx.db.insert("members", {
        divisionId,
        name: sampleNames[nameIdx % sampleNames.length] as string,
        roleKey,
        sortOrder: 1,
      });
      nameIdx += 1;
      await ctx.db.insert("members", {
        divisionId,
        name: sampleNames[nameIdx % sampleNames.length] as string,
        roleKey: "member",
        sortOrder: 2,
      });
      nameIdx += 1;
      const programId = await ctx.db.insert("programs", {
        divisionId,
        sortOrder: 1,
      });
      await ctx.db.insert("programTranslations", {
        programId,
        locale: "id",
        title: `Program kerja ${def.nameId}`,
        description: "Deskripsi program kerja contoh.",
      });
      await ctx.db.insert("programTranslations", {
        programId,
        locale: "en",
        title: `${def.nameEn} work programme`,
        description: "Sample work programme description.",
      });
    }

    // --- organizations ---------------------------------------------------------
    const orgDefs = [
      { kind: "club" as const, slug: "tonti", nameId: "TONTI (Paskibra)", nameEn: "TONTI (Marching Band Corps)" },
      { kind: "club" as const, slug: "pmr", nameId: "PMR", nameEn: "Youth Red Cross" },
      { kind: "club" as const, slug: "rohis", nameId: "Rohis", nameEn: "Islamic Spirituality" },
      { kind: "club" as const, slug: "sabamagz", nameId: "SABAMAGZ", nameEn: "SABAMAGZ" },
      { kind: "community" as const, slug: "sds", nameId: "SDS", nameEn: "SDS Community" },
      { kind: "community" as const, slug: "sijimban", nameId: "SIJIMBAN", nameEn: "SIJIMBAN Community" },
    ];
    let sort = 1;
    for (const def of orgDefs) {
      const orgId = await ctx.db.insert("organizations", {
        kind: def.kind,
        imageStorageId: heroImg,
        socials: [],
        published: true,
        sortOrder: sort++,
      });
      await ctx.db.insert("organizationTranslations", {
        organizationId: orgId,
        locale: "id",
        slug: def.slug,
        name: def.nameId,
        description: `Deskripsi ${def.nameId} (contoh).`,
        activities: ["Latihan rutin", "Partisipasi acara sekolah"],
      });
      await ctx.db.insert("organizationTranslations", {
        organizationId: orgId,
        locale: "en",
        slug: def.slug,
        name: def.nameEn,
        description: `${def.nameEn} description (sample).`,
        activities: ["Weekly practice", "School event participation"],
      });
    }

    // --- events ------------------------------------------------------------------
    const eventDefs = [
      { slug: "sintesa-2026", titleId: "SINTESA 2026", titleEn: "SINTESA 2026", offset: 21, status: "upcoming" as const, rsvp: true },
      { slug: "sabaday-63", titleId: "SABADAY 63", titleEn: "SABADAY 63", offset: 45, status: "upcoming" as const, rsvp: false },
      { slug: "classmeet-2025", titleId: "Classmeet 2025", titleEn: "Classmeet 2025", offset: -30, status: "done" as const, rsvp: false },
    ];
    for (const def of eventDefs) {
      const eventId = await ctx.db.insert("events", {
        date: now + def.offset * day,
        imageStorageId: eventImg,
        status: def.status,
        published: true,
        rsvpEnabled: def.rsvp,
      });
      await ctx.db.insert("eventTranslations", {
        eventId,
        locale: "id",
        slug: def.slug,
        title: def.titleId,
        description: `Acara ${def.titleId} (contoh konten).`,
        contentMarkdown: `## ${def.titleId}\n\nDetail acara contoh. Ganti lewat panel admin.`,
      });
      await ctx.db.insert("eventTranslations", {
        eventId,
        locale: "en",
        slug: def.slug,
        title: def.titleEn,
        description: `${def.titleEn} event (sample content).`,
        contentMarkdown: `## ${def.titleEn}\n\nSample event details. Replace via the admin panel.`,
      });
    }

    // --- posts ---------------------------------------------------------------------
    const postDefs = [
      {
        slug: "osis-periode-baru",
        titleId: "OSIS SMAN 1 Bantul Periode Baru",
        titleEn: "A New OSIS Term at SMAN 1 Bantul",
        category: "Berita",
      },
      {
        slug: "sintesa-2026-dibuka",
        titleId: "Pendaftaran SINTESA 2026 Dibuka",
        titleEn: "SINTESA 2026 Registration Is Open",
        category: "Acara",
      },
    ];
    for (const def of postDefs) {
      const postId = await ctx.db.insert("posts", {
        category: def.category,
        authorName: "Humas OSIS",
        coverStorageId: heroImg,
        publishedAt: now - day,
        tags: [],
      });
      await ctx.db.insert("postTranslations", {
        postId,
        locale: "id",
        slug: def.slug,
        title: def.titleId,
        excerpt: `Ringkasan contoh untuk ${def.titleId}.`,
        contentMarkdown: `# ${def.titleId}\n\nKonten contoh. Ganti lewat panel admin.`,
      });
      await ctx.db.insert("postTranslations", {
        postId,
        locale: "en",
        slug: def.slug,
        title: def.titleEn,
        excerpt: `Sample summary for ${def.titleEn}.`,
        contentMarkdown: `# ${def.titleEn}\n\nSample content. Replace via the admin panel.`,
      });
    }

    // --- twibbon ---------------------------------------------------------------------
    const twibbonId = await ctx.db.insert("twibbons", {
      frameStorageId: frameImg,
      published: true,
      sortOrder: 1,
    });
    await ctx.db.insert("twibbonTranslations", {
      twibbonId,
      locale: "id",
      slug: "sintesa-2026",
      name: "SINTESA 2026 (contoh)",
      captionTemplate: "Saya {nama} dari {sekolah}, siap mengikuti SINTESA 2026! #SINTESA2026",
      fields: [
        { key: "nama", label: "Nama", placeholder: "Nama kamu" },
        { key: "sekolah", label: "Sekolah", placeholder: "Asal sekolah" },
      ],
    });
    await ctx.db.insert("twibbonTranslations", {
      twibbonId,
      locale: "en",
      slug: "sintesa-2026",
      name: "SINTESA 2026 (sample)",
      captionTemplate: "I'm {nama} from {sekolah}, ready for SINTESA 2026! #SINTESA2026",
      fields: [
        { key: "nama", label: "Name", placeholder: "Your name" },
        { key: "sekolah", label: "School", placeholder: "Your school" },
      ],
    });

    return { seeded: true, reason: "sample content inserted" };
  },
});
