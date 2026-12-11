/**
 * Legacy OSIS site -> Convex import (improved transform, not a verbatim copy).
 *
 * Reads the OLD site's runtime JSON (content files only, never
 * registrations/submissions/orchestrator/analytics/credentials) and its
 * public/assets images, transforms them into the new schema, uploads media
 * to Convex storage, and bulk-inserts via convex/importLegacy.ts internal
 * mutations. Secrets in the legacy forms.json settings (AI keys) are never
 * read into the payload because fields are picked explicitly.
 *
 * Usage (values via env, never printed):
 *   CONVEX_URL=https://<deployment>.convex.cloud \
 *   CONVEX_DEPLOY_KEY=<key> \
 *   pnpm dlx tsx scripts/import-legacy.ts --target dev|prod --purge \
 *     --data-dir /path/to/legacy-data --assets-dir /path/to/public/assets
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { ConvexHttpClient } from "convex/browser";
import { internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";

function arg(name: string, fallback?: string): string {
  const i = process.argv.indexOf(`--${name}`);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1] as string;
  if (fallback !== undefined) return fallback;
  throw new Error(`missing --${name}`);
}

const target = arg("target");
const dataDir = arg("data-dir", "/tmp/opencode/legacy-data");
const assetsDir = arg(
  "assets-dir",
  "/home/farel/Documents/Projects/osis-sman1bantul-next/../osis-sman1bantul/public/assets",
);
const doPurge = process.argv.includes("--purge");

const url = process.env.CONVEX_URL;
const deployKey = process.env.CONVEX_DEPLOY_KEY;
if (!url || !deployKey) {
  throw new Error("CONVEX_URL and CONVEX_DEPLOY_KEY env vars are required");
}

const client = new ConvexHttpClient(url);
// setAdminAuth exists at runtime (experimental, untyped in 1.51 .d.ts).
(client as unknown as { setAdminAuth(token: string): void }).setAdminAuth(
  deployKey,
);

// Admin deploy-key auth may call internal functions; the public client
// types reject internal refs, so route through one typed escape hatch.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function mut(ref: unknown, args?: unknown): Promise<any> {
  return await client.mutation(ref as never, args as never);
}

const warnings: string[] = [];
const uploadCache = new Map<string, Id<"_storage">>();
let importUserId: Id<"users">;

async function readJson(file: string): Promise<unknown> {
  return JSON.parse(await readFile(path.join(dataDir, file), "utf8")) as unknown;
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

function parseJakartaDate(value: unknown): number | undefined {
  if (typeof value !== "string" || !value) return undefined;
  const withSeconds = /T\d{2}:\d{2}$/.test(value) ? `${value}:00+07:00` : value;
  const normalised = withSeconds.endsWith("Z") || withSeconds.includes("+")
    ? withSeconds
    : `${withSeconds}+07:00`;
  const ms = Date.parse(normalised);
  return Number.isNaN(ms) ? undefined : ms;
}

function cleanText(v: unknown): string {
  return typeof v === "string" ? v.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim() : "";
}

const MIME: Record<string, string> = {
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".pdf": "application/pdf",
  ".svg": "image/svg+xml",
};

async function uploadAsset(relPath: string): Promise<Id<"_storage"> | undefined> {
  const cached = uploadCache.get(relPath);
  if (cached) return cached;
  const abs = path.join(assetsDir, relPath);
  let bytes: Buffer;
  try {
    bytes = await readFile(abs);
  } catch {
    warnings.push(`missing asset: ${relPath}`);
    return undefined;
  }
  const mime = MIME[path.extname(relPath).toLowerCase()] ?? "application/octet-stream";
  const uploadUrl = await mut(internal.importLegacy.uploadUrl, {});
  const res = await fetch(uploadUrl, {
    method: "POST",
    headers: { "Content-Type": mime },
    body: new Uint8Array(bytes),
  });
  if (!res.ok) throw new Error(`upload failed for ${relPath}: ${res.status}`);
  const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
  await mut(internal.importLegacy.registerMedia, {
    storageId,
    name: path.basename(relPath),
    mimeType: mime,
    size: bytes.byteLength,
    uploadedBy: importUserId,
  });
  uploadCache.set(relPath, storageId);
  return storageId;
}

async function uploadImage(relPath: unknown): Promise<Id<"_storage"> | undefined> {
  if (typeof relPath !== "string" || !relPath) return undefined;
  return uploadAsset(path.join("images", relPath));
}

async function main() {
  console.log(`target=${target} deployment=${url} purge=${doPurge}`);
  importUserId = await mut(internal.importLegacy.ensureImportUser, {});
  console.log("import user ready");

  if (doPurge) {
    const purged = await mut(internal.importLegacy.purgeSeedContent, {
      confirm: "PURGE_SEED_CONTENT",
    });
    console.log("purged:", JSON.stringify(purged));
  }

  // --- site settings (about.json: EN originals + faithful ID translations) ---
  const about = (await readJson("about.json")) as {
    mission?: string;
    vision?: string;
    activities?: Array<{ title?: string; description?: string }>;
  };
  const activitiesEn = (about.activities ?? [])
    .map((a) => `## ${a.title ?? ""}\n\n${a.description ?? ""}`)
    .join("\n\n");
  const activitiesId = [
    ["Menyelenggarakan Acara", "Merencanakan dan melaksanakan acara, kompetisi, dan perayaan di tingkat sekolah"],
    ["Advokasi Siswa", "Mewakili suara dan kepentingan siswa kepada administrasi sekolah"],
    ["Pengembangan Kepemimpinan", "Menyediakan kesempatan bagi siswa untuk mengembangkan keterampilan kepemimpinan"],
    ["Membangun Komunitas", "Menumbuhkan rasa kebersamaan dan persatuan di sekolah"],
  ]
    .map(([t, d]) => `## ${t}\n\n${d}`)
    .join("\n\n");
  const contact = {
    instagram: "https://instagram.com/sabaevent",
    tiktok: "https://tiktok.com/@sabaevent",
    facebook: "https://facebook.com/humas.sabayouth",
  };
  const address =
    "Lapangan Utara, SMA Negeri 1 Bantul, Jalan KH Wakhid Hasyid, Sumuran, Palbapang, Bantul, Daerah Istimewa Yogyakarta";
  await mut(internal.importLegacy.importSiteSettings, {
    rows: [
      {
        locale: "id",
        name: "OSIS SMAN 1 Bantul",
        vision:
          "Menjadi organisasi siswa yang menginspirasi keunggulan, mendorong inklusivitas, dan menjadi jembatan antara siswa dan administrasi sekolah untuk pengalaman pendidikan yang lebih baik.",
        mission:
          "Memberdayakan siswa melalui kesempatan kepemimpinan, membina komunitas sekolah yang hidup, dan menciptakan pengalaman bermakna yang berkontribusi pada pertumbuhan pribadi dan keunggulan akademik.",
        aboutMarkdown: activitiesId,
        contact,
        address,
      },
      {
        locale: "en",
        name: "OSIS SMAN 1 Bantul",
        vision: cleanText(about.vision),
        mission: cleanText(about.mission),
        aboutMarkdown: activitiesEn,
        contact,
        address,
      },
    ],
  });
  console.log("siteSettings: 2 rows");

  // --- divisions (leadership.json core + sekbid.json 1..10) -------------------
  type MemberIn = {
    name: string;
    roleKey: "chair" | "vice_chair" | "secretary" | "treasurer" | "coordinator" | "member";
    customRole?: string;
    photoStorageId?: Id<"_storage">;
    instagram?: string;
    sortOrder: number;
  };
  const memberFrom = async (
    m: Record<string, unknown>,
    i: number,
  ): Promise<MemberIn> => {
    const position = cleanText(m.position);
    const roleKey: MemberIn["roleKey"] = position.startsWith("Ketua Umum")
      ? "chair"
      : position.startsWith("Wakil Ketua")
        ? "vice_chair"
        : position.startsWith("Sekretaris")
          ? "secretary"
          : position.startsWith("Bendahara")
            ? "treasurer"
            : position.includes("Koordinator")
              ? "coordinator"
              : "member";
    const igRaw = typeof m.instagram === "string" ? m.instagram.trim() : "";
    return {
      name: cleanText(m.name).replace(/^\u2060/, ""),
      roleKey,
      customRole:
        roleKey === "member" || position.includes("Sekretaris") || position.includes("Bendahara")
          ? position || undefined
          : undefined,
      photoStorageId: await uploadImage(m.photo),
      instagram: igRaw
        ? igRaw.startsWith("http")
          ? igRaw
          : `https://instagram.com/${igRaw.replace(/^@/, "")}`
        : undefined,
      sortOrder: i + 1,
    };
  };

  const leadership = (await readJson("leadership.json")) as {
    team_photo?: string;
    members?: Array<Record<string, unknown>>;
  };
  const coreGroups: Array<{
    slug: string;
    test: (position: string) => boolean;
    nameId: string;
    nameEn: string;
    sortOrder: number;
  }> = [
    { slug: "ketua", test: (p) => p.startsWith("Ketua") || p.startsWith("Wakil"), nameId: "Ketua & Wakil Ketua", nameEn: "Chair & Vice Chair", sortOrder: 1 },
    { slug: "sekretaris", test: (p) => p.startsWith("Sekretaris"), nameId: "Sekretaris", nameEn: "Secretary", sortOrder: 2 },
    { slug: "bendahara", test: (p) => p.startsWith("Bendahara"), nameId: "Bendahara", nameEn: "Treasurer", sortOrder: 3 },
  ];
  const proker = (await readJson("program-kerja.json")) as Record<string, unknown>;
  const intiPrograms = (Array.isArray(proker.inti) ? proker.inti : []).map(
    (title, i) => ({
      sortOrder: i + 1,
      translations: [
        { locale: "id" as const, title: cleanText(title), description: "" },
      ],
    }),
  );

  type DivisionItem = {
    kind: "core" | "division";
    number?: number;
    sortOrder: number;
    teamPhotoStorageId?: Id<"_storage">;
    translations: Array<Record<string, unknown>>;
    members: MemberIn[];
    programs: Array<{
      sortOrder: number;
      translations: Array<{ locale: "id" | "en"; title: string; description: string }>;
    }>;
  };
  const divisionItems: DivisionItem[] = [];
  for (const group of coreGroups) {
    const members = leadership.members ?? [];
    const groupMembers = members.filter((m) => group.test(cleanText(m.position)));
    divisionItems.push({
      kind: "core" as const,
      sortOrder: group.sortOrder,
      teamPhotoStorageId:
        group.slug === "ketua" ? await uploadImage(leadership.team_photo) : undefined,
      translations: [
        {
          locale: "id" as const,
          slug: group.slug,
          name: group.nameId,
          description: `Pengurus inti OSIS: ${groupMembers.map((m) => cleanText(m.position)).join(", ")}.`,
        },
        {
          locale: "en" as const,
          slug: group.slug,
          name: group.nameEn,
          description: `Core OSIS board: ${groupMembers.map((m) => cleanText(m.position)).join(", ")}.`,
        },
      ],
      members: await Promise.all(groupMembers.map((m, i) => memberFrom(m, i))),
      programs: group.slug === "ketua" ? intiPrograms : [],
    });
  }

  const sekbid = (await readJson("sekbid.json")) as Record<
    string,
    { title?: string; team_photo?: string; members?: Array<Record<string, unknown>> }
  >;
  for (let n = 1; n <= 10; n++) {
    const div = sekbid[String(n)];
    if (!div) continue;
    const members = div.members ?? [];
    const coordinator = members.find((m) => cleanText(m.position).includes("Koordinator"));
    const sieNames = members
      .filter((m) => !cleanText(m.position).includes("Koordinator"))
      .map((m) => cleanText(m.position).replace(/^Sie\s*/i, ""));
    const descId = coordinator
      ? `Dikoordinasikan oleh ${cleanText(coordinator.name)}${sieNames.length ? `, dengan sie: ${sieNames.join(", ")}.` : "."}`
      : `Seksi bidang ${div.title ?? n}.`;
    divisionItems.push({
      kind: "division" as const,
      number: n,
      sortOrder: 10 + n,
      teamPhotoStorageId: await uploadImage(div.team_photo),
      translations: [
        {
          locale: "id" as const,
          slug: slugify(div.title ?? `sekbid-${n}`),
          name: cleanText(div.title) || `Sekbid ${n}`,
          description: descId,
        },
      ],
      members: await Promise.all(members.map((m, i) => memberFrom(m, i))),
      programs: [],
    });
  }

  // program-kerja per division
  const pretty = (key: string) =>
    key === "koordinator"
      ? "Koordinator"
      : "Sie " + key.replace(/^sie_/, "").split("_").map((w) => w[0]?.toUpperCase() + w.slice(1)).join(" ");
  for (let n = 1; n <= 10; n++) {
    const entry = divisionItems.find((d) => d.number === n);
    const raw = proker[String(n)];
    if (!entry || !raw || typeof raw !== "object") continue;
    let order = 1;
    for (const [groupKey, list] of Object.entries(raw as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue;
      for (const title of list) {
        entry.programs.push({
          sortOrder: order++,
          translations: [
            {
              locale: "id" as const,
              title: cleanText(title),
              description: pretty(groupKey),
            },
          ],
        });
      }
    }
  }

  const divCount = await mut(internal.importLegacy.importDivisions, {
    items: divisionItems,
  });
  console.log("divisions:", divCount, "members:", divisionItems.reduce((a, d) => a + d.members.length, 0));

  // --- organizations ------------------------------------------------------------
  const clubs = (await readJson("clubs.json")) as Array<Record<string, unknown>>;
  const communities = (await readJson("communities.json")) as Array<Record<string, unknown>>;
  const orgItems = [];
  let orgSort = 1;
  for (const c of clubs) {
    const logo = await uploadImage(c.logo);
    const membersCount = typeof c.members === "number" ? c.members : undefined;
    orgItems.push({
      kind: "club" as const,
      imageStorageId: logo,
      logoStorageId: logo,
      socials: [] as Array<{ label: string; url: string }>,
      published: true,
      sortOrder: orgSort++,
      translations: [
        {
          locale: "id" as const,
          slug: cleanText(c.slug) || slugify(cleanText(c.name)),
          name: cleanText(c.name),
          tagline: typeof c.category === "string" && c.category ? c.category : undefined,
          description: cleanText(c.description),
          content: cleanText(c.about) || undefined,
          membersNote: membersCount ? `Anggota: ${membersCount} siswa` : undefined,
          activities: (Array.isArray(c.activities) ? c.activities : []).map((a) => cleanText(a)).filter(Boolean),
        },
      ],
    });
  }
  for (const c of communities) {
    const socials: Array<{ label: string; url: string }> = [];
    const norm = (label: string, v: unknown) => {
      if (typeof v !== "string" || !v.trim()) return;
      const url = v.trim().startsWith("http") ? v.trim() : `https://${label.toLowerCase()}.com/${v.trim().replace(/^@/, "")}`;
      socials.push({ label, url });
    };
    norm("Instagram", c.instagram);
    norm("TikTok", c.tiktok);
    norm("YouTube", c.youtube);
    if (Array.isArray(c.links)) {
      for (const l of c.links as Array<Record<string, unknown>>) {
        const url = cleanText(l.url ?? l.href ?? l.link);
        if (url) socials.push({ label: cleanText(l.label ?? l.name) || "Link", url });
      }
    }
    const membersCount = typeof c.members === "number" ? c.members : undefined;
    orgItems.push({
      kind: "community" as const,
      imageStorageId: await uploadImage(c.image),
      socials,
      published: true,
      sortOrder: orgSort++,
      translations: [
        {
          locale: "id" as const,
          slug: cleanText(c.slug) || slugify(cleanText(c.name)),
          name: cleanText(c.name),
          tagline: typeof c.category === "string" && c.category ? c.category : undefined,
          description: cleanText(c.description),
          content: cleanText(c.content) || cleanText(c.about) || undefined,
          membersNote: membersCount ? `Anggota: ${membersCount} siswa` : undefined,
          activities: (Array.isArray(c.activities) ? c.activities : []).map((a) => cleanText(a)).filter(Boolean),
        },
      ],
    });
  }
  console.log("organizations:", await mut(internal.importLegacy.importOrganizations, { items: orgItems }));

  // --- forms first (events link to them) ------------------------------------------
  const formsRaw = (await readJson("forms.json")) as {
    forms?: Array<Record<string, unknown>>;
    settings?: Record<string, unknown>;
  };
  const globalStations = Array.isArray(formsRaw.settings?.stations)
    ? (formsRaw.settings.stations as Array<Record<string, unknown>>)
    : [];
  const fieldTypeMap: Record<string, string> = { tel: "phone" };
  const formItems = [];
  const formSlugByOldId = new Map<string, string>();
  for (const f of formsRaw.forms ?? []) {
    const oldId = cleanText(f.id);
    const slug = cleanText(f.slug) || slugify(oldId);
    formSlugByOldId.set(oldId, slug);
    const rs = (f.registration_settings ?? {}) as Record<string, unknown>;
    const bool = (v: unknown) => v === true;
    const steps = (Array.isArray(f.steps) ? f.steps : []).map((sRaw, si) => {
      const s = sRaw as Record<string, unknown>;
      const fields = (Array.isArray(s.fields) ? s.fields : []).map((fRaw, fi) => {
        const fl = fRaw as Record<string, unknown>;
        const typeRaw = cleanText(fl.type);
        const options = Array.isArray(fl.options)
          ? (fl.options as unknown[]).map((o) =>
              typeof o === "string"
                ? { value: o, label: { id: o } }
                : {
                    value: cleanText((o as Record<string, unknown>).value) || cleanText((o as Record<string, unknown>).label),
                    label: { id: cleanText((o as Record<string, unknown>).label) },
                  },
            )
          : undefined;
        return {
          id: `${oldId}-s${si}-f${fi}`,
          key: cleanText(fl.name),
          label: { id: cleanText(fl.label) },
          type: (fieldTypeMap[typeRaw] ?? typeRaw) as never,
          required: bool(fl.required),
          placeholder: cleanText(fl.placeholder) ? { id: cleanText(fl.placeholder) } : undefined,
          options: options && options.length >= 2 ? options : undefined,
        };
      });
      return {
        id: `${oldId}-step-${si}`,
        title: { id: cleanText(s.title) || `Langkah ${si + 1}` },
        fields: fields.filter((x) => x.key),
      };
    });
    const allFieldKeys = steps.flatMap((s) => s.fields.map((x) => x.key));
    const pick = (...candidates: string[]) =>
      candidates.find((c) => allFieldKeys.includes(c));
    const identityName =
      pick("full_name", "name", "nama_lengkap") ?? allFieldKeys[0] ?? "full_name";
    const uniqueCandidates = ["whatsapp", "phone", "parent_whatsapp", "whatsapp_number", "email"]
      .filter((k) => allFieldKeys.includes(k));
    const accounts = (Array.isArray(rs.bank_accounts) ? rs.bank_accounts : []).map(
      (a) => {
        const acc = a as Record<string, unknown>;
        return {
          bankName: cleanText(acc.bank_name),
          accountNumber: cleanText(acc.account_number),
          accountHolder: cleanText(acc.account_holder),
        };
      },
    ).filter((a) => a.accountNumber || a.bankName);
    const offlineDeadline = parseJakartaDate(rs.offline_payment_deadline);
    const hasOfflineInfo = Boolean(
      cleanText(rs.offline_payment_location) || cleanText(rs.offline_payment_hours) || offlineDeadline,
    );
    const payment = bool(rs.payment_enabled)
      ? {
          feeIDR: Number(rs.registration_fee) || 0,
          onlineEnabled: rs.online_payment_enabled !== false,
          offlineEnabled: rs.offline_payment_enabled === true || hasOfflineInfo,
          accounts,
          offline: hasOfflineInfo
            ? {
                location: cleanText(rs.offline_payment_location),
                hours: cleanText(rs.offline_payment_hours),
                deadline: offlineDeadline ?? Date.now() + 14 * 86400000,
              }
            : undefined,
          timeoutSec: Number(rs.payment_timeout) || 7200,
          aiVerify: bool(rs.ai_verification),
          maxAttempts: 2,
          whatsappGroupLink: cleanText(rs.whatsapp_group_link) || undefined,
          completionMessage: {
            id: cleanText(rs.completion_message) || "Pendaftaran selesai. Terima kasih!",
          },
          eventPdfStorageId: undefined as Id<"_storage"> | undefined,
        }
      : undefined;
    // Rundown PDF for SINTESA form (single known asset in old repo docs/)
    if (payment && cleanText(rs.event_pdf_url)) {
      payment.eventPdfStorageId = await uploadAsset(
        path.join("docs", "RUNDOWN SINTESA 2026.pdf"),
      );
    }
    const assignmentRaw = (rs.assignment_settings ?? {}) as Record<string, unknown>;
    const parseCaps = (v: unknown) =>
      (Array.isArray(v) ? v : []).map((x) => {
        const o = x as Record<string, unknown>;
        return { name: cleanText(o.name), max: Number(o.max) || 0 };
      }).filter((x) => x.name);
    const assignment = bool(assignmentRaw.enabled)
      ? {
          classes: parseCaps(assignmentRaw.classes),
          gates: parseCaps(assignmentRaw.gates),
          specialNeeds: Object.keys(assignmentRaw).some((k) => k.includes("special"))
            ? {
                fieldKey: cleanText(assignmentRaw.special_needs_field) || "special_needs",
                value: cleanText(assignmentRaw.special_needs_value) || "Ya",
                className: cleanText(assignmentRaw.special_needs_class) || "Cue",
                gateName: cleanText(assignmentRaw.special_needs_gate) || "Gate 1",
              }
            : undefined,
        }
      : undefined;
    const ctxType = cleanText(f.context_type);
    const ctxKind =
      ctxType === "event"
        ? ("event" as const)
        : ctxType === "club" || ctxType === "community"
          ? ("organization" as const)
          : ("standalone" as const);
    formItems.push({
      slug,
      title: { id: cleanText(f.title) || slug },
      description: cleanText(f.description) ? { id: cleanText(f.description) } : undefined,
      status: "active" as const,
      quota: Number(f.quota) || 0,
      context: ctxKind === "standalone" ? undefined : { kind: ctxKind, refId: cleanText(f.context_id) || undefined },
      steps,
      settings: {
        documentVerification: bool(rs.document_verification)
          ? {
              title: { id: cleanText(rs.document_verification_title) || "Verifikasi Identitas" },
              aiVerify: bool(rs.ai_verification),
              maxAttempts: 3,
              timeoutSec: Number(rs.document_timeout) || 3600,
            }
          : undefined,
        payment,
        assignment,
        uniqueFieldKeys: uniqueCandidates,
        identityFieldKeys: {
          name: identityName,
          phone: pick("whatsapp", "phone", "whatsapp_number", "parent_whatsapp"),
          studentNumber: pick("nomor_induk", "nomor_induk_siswa", "nis"),
        },
        stepTimeoutSec: Number(rs.default_timeout) || 900,
      },
      locations: globalStations
        .map((s, i) => ({ name: cleanText(s.label), sortOrder: i + 1 }))
        .filter((x) => x.name),
    });
  }
  console.log(
    "forms:",
    await mut(internal.importLegacy.importForms, {
      items: formItems,
      createdBy: importUserId,
    }),
  );

  // --- events ----------------------------------------------------------------------
  const eventsRaw = (await readJson("events.json")) as Array<Record<string, unknown>>;
  const eventItems = [];
  for (const e of eventsRaw) {
    const reg = (e.registration ?? {}) as Record<string, unknown>;
    const oldFormId = cleanText(reg.form_id);
    eventItems.push({
      date: parseJakartaDate(e.date) ?? Date.now(),
      location: undefined,
      imageStorageId: await uploadImage(e.image),
      status: cleanText(e.status) === "upcoming" ? ("upcoming" as const) : ("done" as const),
      published: true,
      formSlug:
        reg.enabled === true && oldFormId
          ? formSlugByOldId.get(oldFormId)
          : undefined,
      rsvpEnabled: false,
      translations: [
        {
          locale: "id" as const,
          slug: cleanText(e.slug) || slugify(cleanText(e.title)),
          title: cleanText(e.title),
          description: cleanText(e.description),
          contentMarkdown: cleanText(e.content) || undefined,
        },
      ],
    });
  }
  console.log("events:", await mut(internal.importLegacy.importEvents, { items: eventItems }));

  // --- posts -------------------------------------------------------------------------
  const blogsRaw = (await readJson("blogs.json")) as Array<Record<string, unknown>>;
  const postItems = [];
  for (const b of blogsRaw) {
    postItems.push({
      category: cleanText(b.category) || "Umum",
      authorName: cleanText(b.author) || "OSIS",
      coverStorageId: await uploadImage(b.image),
      publishedAt: parseJakartaDate(b.date),
      tags: [] as string[],
      translations: [
        {
          locale: "id" as const,
          slug: cleanText(b.slug) || slugify(cleanText(b.title)),
          title: cleanText(b.title),
          excerpt: cleanText(b.excerpt),
          contentMarkdown: cleanText(b.content),
        },
      ],
    });
  }
  console.log("posts:", await mut(internal.importLegacy.importPosts, { items: postItems }));

  // --- twibbons ------------------------------------------------------------------------
  const twibbonsRaw = (await readJson("twibbons.json")) as Array<Record<string, unknown>>;
  const twItems = [];
  let twSort = 1;
  for (const tw of twibbonsRaw) {
    const id = cleanText(tw.id);
    const frameStorageId = await uploadAsset(path.join("twibbon", `${id}.webp`));
    if (!frameStorageId) continue;
    const caption = (tw.caption ?? {}) as Record<string, unknown>;
    const template = cleanText(caption.template).replace(/\{\{(\w+)\}\}/g, "{$1}");
    const fields = (Array.isArray(caption.fields) ? caption.fields : []).map(
      (f) => {
        const o = f as Record<string, unknown>;
        return {
          key: cleanText(o.key),
          label: cleanText(o.label),
          placeholder: cleanText(o.placeholder),
        };
      },
    );
    twItems.push({
      frameStorageId,
      published: true,
      sortOrder: twSort++,
      translations: [
        {
          locale: "id" as const,
          slug: id,
          name: cleanText(tw.name) || id,
          captionTemplate: template,
          fields,
        },
      ],
    });
  }
  console.log("twibbons:", await mut(internal.importLegacy.importTwibbons, { items: twItems }));

  console.log("media uploaded:", uploadCache.size);
  if (warnings.length) {
    console.log("WARNINGS:\n" + warnings.map((w) => ` - ${w}`).join("\n"));
  }
  console.log("IMPORT DONE target=", target);
}

main().catch((e) => {
  console.error("IMPORT FAILED:", e instanceof Error ? e.message : String(e));
  process.exit(1);
});
