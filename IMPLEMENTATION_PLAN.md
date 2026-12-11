# OSIS SMAN 1 Bantul, NEW Implementation Plan

**Project:** `osis-sman1bantul-next` (working name, directory `Projects/osis-sman1bantul-next/`)
**Status:** Shipped. This document is the historical build contract; current operations live in `docs/RUNBOOK.md`, and later amendments in this file and `DECISIONS.md` supersede the original auth/route decisions recorded here.
**Date:** 2026-12-11
**Source of truth for the old system:** `Projects/osis-sman1bantul/` (synced from `farel@nodus:projects/apps/osis-sman1bantul/`, checksum-verified; PHP app, git `main` @ `2fbc230`)
**This is NOT a rewrite.** It is a new build that uses the old system as junk-drawer reference: keep what is useful, improve it, throw the rest away. No data migration, no API compatibility, no pixel-parity UI. What must survive is *usefulness*.

---

## 0. How to read this plan / rules of engagement

Non-negotiable rules given by the owner, applied everywhere below:

1. **Best practice on everything.** No "because the old code did it."
2. **Opinionated.** One way to do each thing. Where a choice had to be made, the plan makes it and records the rejected alternatives.
3. **Project hygiene always.** Lockfiles, pinned/compatible versions, tests, CI, lint, types strict, no secrets in repo, no generated junk committed.
4. **Latest compatible versions.** Verified against the npm registry on 2026-12-11 (see §2). "Latest" never means "breaks peer deps" (compatibility evidence wins over recency.)
5. **Don't reinvent.** Prefer maintained libraries/components (shadcn/ui, Radix, TanStack Table, dnd-kit, ZXing, React Easy Crop, Vercel AI SDK, Convex components) over hand-rolled equivalents.
6. **Verify, don't assume.** Every load-bearing claim in §2 was checked via `npm view` and Context7 documentation queries. Items that could not be verified are marked **VERIFY@Mn** gates in the roadmap (§17) instead of being guessed.

Skills loaded for this plan: `convex` (+ routed `convex-expert`, `convex-auth`, `convex-authz` patterns), `next-dev-loop`, `next-performance` (+ routed `next-bundle-optimizer` / `next-cache-components-adoption` patterns).

**Companion document: `DECISIONS.md`**, the single checklist of every owner decision/permission/credential/convention (items A1 to I7 with defaults). Multilingual revision (2026-12-11): design §6.1 + DECISIONS.md §C. Once the owner accepts defaults there, the build proceeds without further questions.

---

## 1. Mandate in one paragraph

One **monolith** repo, one deployable Next.js app + one Convex deployment living side by side (`app/` + `convex/`), serving:

- a public school-organisation website (home, about, council/divisions, events, clubs, communities, blog, contact, twibbon studio),
- a **dynamic form/registration engine** (admin-built multi-step forms, optional document verification, manual bank-transfer payment proof, AI-assisted verification with human override, quota, expiry, class/gate assignment, QR completion),
- an **event-day operator console** (realtime participant lookup, QR check-in, payment verify/deny, merch hand-out, live location tracking, broadcasts, CSV export),
- one consolidated **admin** (content CMS, form builder, registration inbox, media library, users/roles, light analytics).

---

## 2. Verified technology baseline (checked 2026-12-11)

Evidence method: `npm view <pkg> version|peerDependencies` per package + Context7 docs for Convex, Next.js, Tailwind, shadcn/ui, Convex Auth, Vercel AI SDK. Re-run the same commands at scaffold time (M0) and lock the results in `pnpm-lock.yaml`.

| Concern | Choice | Verified version | Why / evidence |
|---|---|---|---|
| Runtime | Node.js | `>=22` (engines), CI pinned **22 LTS** | `convex` engines require `node >=22`; Next 16.5 requires `>=20.9`. Local dev machine has Node v26.15.0 (allowed, CI is the arbiter). |
| Package manager | **pnpm** via Corepack (`packageManager` field) | pnpm 12.29.0 (not installed locally yet. Run `corepack enable` in M0.) | Strict `node_modules` (no phantom deps), reproducible lockfile. Bun (1.4.5 present locally) rejected: Convex/Next tooling assumes Node; one runtime story only. |
| Framework | **Next.js 16.5.1** (App Router, Turbopack dev) | `next@16.5.1`, `create-next-app@16.5.1` | Latest stable. Satisfies `next-dev-loop` floor (≥16.3 + Turbopack + `/_next/mcp`). |
| React | React / React DOM | 19.3.1 | Within Next peer range `^19.0.0`. |
| Language | TypeScript **6.0.3** | ⚠️ **7.0.2 is latest overall but INCOMPATIBLE**: `eslint-config-next@16.5.1` peer `typescript >=4.8.4 <6.1.0` | This is the canonical example of rule 4: latest *compatible* = 6.0.3. Re-check at M0; upgrade only when eslint-config-next allows. |
| Backend | **Convex** | `convex@1.51.2` | Reactive DB + server functions + storage + scheduling + realtime in one type-safe system. |
| Auth | **Convex Auth** (`@convex-dev/auth@2.1.0`) (Email magic link via Resend component) | peers: `next ^16`, `convex ^1.48`, `react ^19` ✅ | Native to Convex, no extra vendor. **Amendment (2026-12-11 build):** @convex-dev/auth 2.x replaced the providers API with component-mounted methods (`setupEmailMagicLink`); the skill's username+passkey default creates parallel username identities that conflict with our email-first, invite-gated model, so v1 ships magic-link only (host-agnostic across dual hosts, with passkeys RP-scoped per host). Passkeys can be added later as an additional method without disturbing accounts. |
| Rate limiting | `@convex-dev/rate-limiter@0.4.3` | (Convex Auth bundles 0.3.2 internally. App code uses the direct dep, with dedupe verified at M0.) | Replaces the old per-session limiter that reset on new session (useless). Applied to: OTP sends (via Auth), registration creation, AI actions, pageview ingest. |
| CSS | **Tailwind CSS v4** via `@tailwindcss/postcss` | `tailwindcss@4.3.5`, `@tailwindcss/postcss@4.3.5`, `@tailwindcss/typography@0.5.20`, `tw-animate-css@1.4.0` | CSS-first `@theme`, no `tailwind.config.js`. Old project used Tailwind 3.4 + CDN-era config (discarded). |
| UI kit | **shadcn/ui** (CLI 4.24.1) on Radix primitives | Radix verified: dialog 1.3.4, select 2.4.4, tabs 1.2.4, dropdown 2.2.4, switch/checkbox/tooltip 1.4.4, popover 1.3.4, avatar 1.3.4, separator 1.2.3, label 1.1.20, slot 1.5.3, scroll-area 1.4.3 | Copy-in components we own, a11y from Radix, themeable via CSS vars. Installed per-component with `pnpm dlx shadcn@latest add …` at M0/M1, recorded in lockfile (never hand-edit generated files except theme tokens). |
| Icons | lucide-react | 1.89.0 | Replaces inline SVG blobs (old contact page). |
| Animation utils | `clsx@2.1.1`, `tailwind-merge@3.7.3`, `class-variance-authority@0.7.1`, `cmdk@1.1.1`, `sonner@2.0.8`, `vaul@1.1.2`, `embla-carousel-react@8.6.0`, `input-otp@1.5.0` | as listed | Standard shadcn companion set. Motion (`motion@15.0.2`) NOT in v1 baseline (CSS/Tailwind transitions only, add only for a named need). |
| Theme | `next-themes@0.4.6` | Not recorded | Class dark mode, persisted, system-default (old site forced dark-by-device with no toggle (improved)). |
| i18n | **next-intl 4.17.2** | peers `next ^16.0.0`, `react ^19.0.0` ✅ (verified 2026-12-11) | URL-locale routing (`app/[locale]`, `localePrefix:'as-needed'`), ICU message files, `getTranslations`/`useTranslations`, TS types via `AppConfig` augmentation (current v4 API, since older `IntlMessages` blog patterns are stale). Next 16 `proxy.ts` (not `middleware.ts`) (docs-verified setup). Full design §6.1. |
| Forms (client) | **React Hook Form 7.93.0 + Zod 4.6.7** (`@hookform/resolvers@7.0.13`) | zod peer satisfies AI SDK (`^4.1.8`) | RHF+zod is the shadcn-native pairing. TanStack Form (1.33.6 exists) considered and rejected for v1: ecosystem/examples thinner around RHF patterns; server safety never depends on the client lib anyway (§9.3). |
| Tables (admin) | **TanStack Table 9.3.1** + **nuqs 2.10.3** (URL state) | ⚠️ v9 is a new major vs the widely-known v8 API (**VERIFY@M2** against its docs before writing table code). | Server-paginated Convex queries + client table state in URL (shareable filtered views). |
| Dates | `date-fns@4.4.0` only where a picker needs it; otherwise `Intl.DateTimeFormat('id-ID')` | Not recorded | Avoid shipping locale data we don't need. All user-facing dates/currency use `id-ID` formatting helpers in `src/lib/format.ts`. |
| Builder drag & drop | `@dnd-kit/core@6.3.1` + `@dnd-kit/sortable@10.0.0` + `utilities@3.2.2` | Not recorded | Steps/fields reordering in the form builder. No hand-rolled DnD. |
| Markdown (blog) | `react-markdown@10.1.0` + `remark-gfm@4.1.0` + `rehype-sanitize@6.0.0` (+ Tailwind typography) | Not recorded | Markdown stays the blog source format (old site used Parsedown), rendered safely. No WYSIWYG lock-in. |
| AI verification | **Vercel AI SDK** `ai@7.1.4` + `@ai-sdk/openai@4.0.133` / `@ai-sdk/openai-compatible@3.0.104`, structured output via `generateText` + `Output.object({schema})` | Context7-verified API shape; `.nullable()` (not `.optional()`) for OpenAI structured outputs | Runs in a Convex **action** (Node runtime). Provider/model/baseURL from env only. Model choice is **VERIFY@M5** (do not hardcode a model name from memory). |
| Email | Resend REST API via `fetch` helper in Convex actions; `resend@6.43.2` + `@oslojs/crypto@1.0.1` only if the Convex Auth OTP provider needs them | Context7-verified OTP provider pattern | `@convex-dev/resend@0.2.10` component considered; rejected for v1 to keep exactly one email code path (a tiny `sendEmail` action helper). Revisit only if deliverability tooling is needed. |
| QR scan (operator) | **`@zxing/browser@0.2.1`** (`BrowserMultiFormatReader`) | `html5-qrcode@2.3.9` rejected (stale), `jsqr@1.4.0` fallback only | Dynamically imported (camera code never ships to public pages (`next-performance` rule)). |
| QR display (completion) | `qrcode.react@4.2.0` | `uqr@0.1.3` acceptable alternate | Renders registration-code QR + downloadable PNG. |
| Cropper (twibbon) | `react-easy-crop@6.2.5` | Cropper.js CDN (old) rejected | React-native crop → canvas composite. Touch-friendly. |
| Image compress (client) | `browser-image-compression@2.0.2` | Not recorded | Downscale phone photos before upload (payment proofs/student IDs). |
| Lint/format | ESLint 10.16.0 (flat, `eslint-config-next@16.5.1`) + Prettier 3.10.2 + `prettier-plugin-tailwindcss@0.8.1` | eslint-config-next peer `eslint >=9` ✅ | One formatter, Tailwind class sorting enforced. |
| Unit/backend tests | **convex-test 0.0.76** + Vitest 5.1.2 | Not recorded | convex-test drives mutations/queries/actions with mocked auth (negative authz cases are first-class (§14)). |
| E2E | **Playwright** `@playwright/test@1.66.0` | Not recorded | Public flows + admin smoke. |
| Calendar picker | `react-day-picker@10.0.2` (via shadcn calendar) | Not recorded | Only if an event form needs a date picker. |
| Deferred (not v1) | `@convex-dev/sharded-counter@0.2.4`, `@convex-dev/migrations@0.3.9`, `@convex-dev/agent@0.7.12`, `convex-helpers@0.1.139`, Stripe component | Versions verified to exist | **Restraint is a feature**: add only on measured need (quota contention, live schema migration, RAG/agent use-case). `@convex-dev/ents` returned no npm version (do not plan on it). |

**Hosting decision (opinionated, owner-confirmed 2026-12-11):** Next.js on **Vercel** (`farellrraa`, region sin1) + Convex on **Convex Cloud** (personal team `Farel Reski Aditiya (farel)`, separate dev/prod deployments), GitHub repo `FarelRA/osis-sman1bantul-next` (public, GPLv3). Rejected: self-hosting the Convex backend / Dockerising like the old `php:8.4-alpine` nodus setup, the old ops burden (bind-mounted `data/`, sessions dir, arm64 GHCR pipeline) is exactly the junk being thrown away. Full account/credential record + live status checks: `DECISIONS.md` addendum.

**Domain topology (owner-confirmed, DECISIONS Q1/Q2):** **dual-host**, `osis.farel.is-a.dev` (ours; Cloudflare zone `farel.is-a.dev`, records created by agent via CF API) **and** `osis.sman1bantul.sch.id` (school-managed; school forwards/proxies all its requests to ours) must **both serve the app correctly under their own domain**; (www was later removed entirely by owner decision, 2026-12-12.) Client-side calls to Convex/storage origins directly from the browser are used from either host (standard, best practice). Engineering rules that follow: **path-relative URLs everywhere in app code** (next-intl `Link` already is); absolute URLs (metadata canonical/OG, sitemap, email links) derived per-request from Host/`X-Forwarded-Host`, with self-referencing canonicals per host and sitemap entries for both hosts; **Email OTP is the host-agnostic primary auth**, passkeys are WebAuthn-RP-scoped per host (RP = `sman1bantul.sch.id` vs `farel.is-a.dev`), so passkey enrolment is per-host and the UI/runbook say so (OTP always works on both). The school proxy's Host-header behaviour is outside our control; the app must not depend on it (hence per-request derivation, never a baked-in single canonical host in code). `osis.farel.is-a.dev` attaches to Vercel **prod** at M2 (owner-approved early cutover of the currently deployed old site on that domain).
**Mail/AI endpoints (owner-provided env, verified 2026-12-11):** Resend sending domain **`osis.farelra.my.id`, the ONLY permitted From domain in every deployment** (owner-confirmed; bare `farelra.my.id` is receiving-only, no `onboarding@resend.dev` fallback even in dev; From is always `OSIS SMAN 1 Bantul <noreply@osis.farelra.my.id>`, with `RESEND_DOMAIN` required in each Convex deployment's env) with a **send-only restricted** key (domain status proven by first OTP send at M1); AI via owner's OpenAI-compatible gateway (`AI_API_URL` custom endpoint, `AI_MODEL=gpt-6-luna` confirmed listed (vision capability is an M5 spike, never assumed).)

**Dev-loop tooling decision (from `next-dev-loop` skill):** verification rhythm uses `/_next/mcp` (needs Next ≥16.3 ✅ 16.5.1 + Turbopack) and `agent-browser >=0.31.1`. agent-browser is **not yet installed**; owner approved the global install (`npm i -g agent-browser@latest`, DECISIONS A9) with the browser pinned to the **Helium** binary (`/usr/bin/helium-browser`, Chromium 159, verified present). Helium+CDP compatibility is an M0 spike with the bundled Chromium as fallback. If both fail, we stop runtime verification per skill rules rather than falling back to `curl` claims (owner must explicitly waive.)

---

## 3. The original system, completely (evidence base)

Inventory at sync time: 207 files outside `node_modules`/`.git` (~64 MB total incl. deps), ~29,600 lines of PHP/JS/CSS. Runtime data (`data/*.json`, uploads, analytics log) is **not in the repo**, it lives on the server bind mount (per `README.md`/`.gitignore`), so data shapes below are inferred from code that reads/writes them.

### 3.1 Architecture

- Plain PHP 8.4 front-controller (`index.php` + hand-rolled `Router` with `{param}` regex routes, `router.php` for the built-in server with blocklisted prefixes).
- **All state as JSON files** under `data/`: `blogs.json`, `events.json`, `clubs.json`, `communities.json`, `forms.json` (`{forms, settings}`), `sekbid.json`, `leadership.json`, `program-kerja.json`, `about.json`, `twibbons.json`, `admin.json`, `forms-admin.json` (note: code also reads `admin.json` for the forms login, credential-file confusion), plus per-form registration files (`data/registrations/<formId>/<regId>.json` + uploads), per-form submissions (`data/submissions/<formId>.json`), orchestrator logs/accounts/locations (`data/orchestrator/<formId>/`), `analytics.jsonl`, `bns4/rsvps.json`.
- Sessions on disk (`sessions/`, 0700) with hand-rolled hardening in `src/Config.php`/`Security.php`.
- Views are PHP templates with output buffering (`ob_start` + `views/layout.php`), Tailwind 3.4 (built CSS in `public/css/style.css`), Alpine.js + Cropper.js from CDN, custom JS (`public/js/app.js`, admin assets).
- Admin is a separate tree `dash/` of ~35 PHP pages, each mixing POST handling + HTML (no MVC), CSRF via `src/Core/CSRF.php`.
- Deployment: `Dockerfile` (`php:8.4-cli-alpine`, `php -S … router.php`), GitHub Actions builds arm64 → GHCR on push to `main`; data bind-mounted from host (`nodus-infra` repo). Dependabot weekly for `bun` + `github-actions`.

### 3.2 Public site features

Routes: `/`, `/about`, `/contact`, `/sekbid`, `/twibbon`, `/blogs`, `/blog/{slug}`, `/events`, `/event/{slug}`, `/clubs`, `/club/{slug}`, `/communities`, `/community/{slug}`, `/form/{slug}`, `/register/{slug}`, `/restore`, `/internal/{app_slug}`, plus attached-form routes `/{event|club|community}/{entity}/{form}/…`.

- **Home**: hero + upcoming events (countdown), sekbid/leadership, clubs, communities pulled from the JSON files.
- **About**: singleton content (`about.json`: vision/mission, 4 activity cards).
- **Sekbid (council)**: core leadership (`leadership.json`: Ketua/Wakil, Sekretaris, Bendahara groups) + 10 divisions (`sekbid.json`: per-division description, vision/mission, coordinator + members, team photos) + `program-kerja.json` (work programmes per division/role). 86 webp assets under `public/assets/images/sekbid/…` tell the structure (divisions 1 to 10 themes: religion, environment/ceremony, PBB/scouts, culture, PR/KIR, cooperative, sports/PMR, music/dance, design/multimedia/web, journalism/bulletin, inferred from filenames, to be confirmed in the new admin UI, not copied as truth).
- **Events**: `events.json` (`title, slug, description, content(markdown), date, image, status upcoming|done, registration{enabled,title,form_id}`). Event detail renders markdown via vendored Parsedown.
- **Clubs / Communities**: near-identical shapes (`slug, name, description, image/logo, members?, activities, social links, registration`) in two files with duplicated view code.
- **Blog**: `blogs.json` (`title, slug, excerpt, content, category, author, date, image`).
- **Contact**: static cards (Instagram/TikTok/Facebook `@sabaevent` etc.), **no form and no inbox**. (New site: same social cards driven by `siteSettings`; a working message form is out of scope unless owner asks (§5.))
- **Twibbon**: `twibbons.json` (`id, name, caption_template, fields[{key,label,placeholder}]`), frame image at `public/assets/twibbon/<id>.webp`; client-side Cropper.js crop + canvas composite + generated caption (Alpine `twibbonGenerator` in `app.js`).
- **Brand**: navy `#2C3E7C → #1e2a54 → #0f1729` gradient system, Inter font, dark-mode-by-device. Logo/photos in `public/assets/images/` (9.2 MB), these brand assets are the one thing worth carrying over as seed media (§16).

### 3.3 The two parallel form systems (the heart of the app, and the main mess)

**System A, simple forms** (`FormController`, `views/form-wizard.php`/`form-full.php`): admin-defined forms in `forms.json` (`id, title, slug, description, quota, context_type: standalone|event|club|community, context_id, steps[{title, fields[{name,label,type,placeholder,required,options}]}]`, field types text/textarea/select/radio/checkbox/email/tel/number/date/file). Public submit → `data/submissions/<formId>.json`, quota check, uniqueness check (`Validator::unique`, phone normalised to `62…`), file uploads. Admin inbox in `dash/forms/submissions/` covers list, stats, get, approve, reject, edit, delete, and export_csv. Approve/reject just flips a `status` string.

**System B, advanced registration** (`RegistrationController` 933 lines, `RegistrationStateMachine`, `RegistrationRepository`, `views/registration/*`): same form definitions plus `registration_settings` enabling a state machine:

- Steps = form steps → optional **document verification** → optional **payment** → complete. Per-step timeouts (defaults: step 900s, document 3600s, payment 7200s; step 0 no timeout; offline payment uses a deadline date instead).
- Statuses: `pending_form → pending_document → pending_online|pending_offline → verified`, plus `expired`, `rejected`, `failed` (AI attempts exhausted). `status_history` embedded per registration.
- Identity: per-form cookie `osis_reg_<formId>` holding `REG-XXXXXX`; restore via signed token (HMAC key = `sha256(BASE_PATH . '_osis_restore_secret')` (**predictable secret, junk**)). Autosave endpoint `/api/registration/save`.
- **Document step**: upload student/child ID photo → optional AI verification (`AIClient`: OpenAI-compatible structured output (name/school match, physical-card check, confidence; or no-AI auto-advance)). Attempts limited → `failed`.
- **Payment step**: method online/offline; fee (default Rp150.000), multiple bank accounts, offline location/hours/deadline; online = upload proof screenshot → AI verification (amount/account/completed checks) → `verified` or retry (2 attempts) → `failed`; no-AI = `pending_online` for human review.
- **Assignment**: on verification, optional balanced random assignment of `assigned_class`/`assigned_gate` by capacity counts (special-needs override to fixed class/gate).
- Quota excludes rejected/expired/failed; stale registrations expired opportunistically on read.
- Admin inbox in `dash/forms/registrations/` (same action set as submissions + `add`, `generate_share_link`, sort by class) and the monolithic `dash/forms.php` (1,379 lines: form CRUD via Alpine `formManager()` in `public/js/admin/form-manager.js`, settings incl. AI key/url/model stored **in `forms.json`**, approve/reject with assignment, registration list).

**Verdict:** A and B are duplicate engines sharing one definition format. The new design (§9.4) is **one engine**: every form is steps; setting `documentVerification`/`payment` null disables those stages. Simple-form submit = final step → `verified` (labelled `submitted` in admin UI for simple forms via `form.mode`).

### 3.4 Operator / orchestrator (`dash/forms/orchestrator/`, 1,204-line API + scanner/dashboard JS)

Event-day console per form: separate per-form operator accounts (`data/orchestrator/<formId>/accounts.json`, bcrypt, permission levels `normal|high|super`, actions check_in/payment/merch/location). Capabilities: participant lookup by code/name/phone/**nomer induk via OCR** (Tesseract.js on-device *or* server AI OCR, per-form toggle), QR scanning (html5-qrcode), check-in, verify/deny payment, merch given, room enter/exit location tracking (`locations.json`), live stats, broadcast messages (polled from `dash/forms/layout.php`), CSV exports (events, attendees). All behind `OrchestratorRepository` (events.json append via `array_unshift`, recomputed location summaries) and `OrchestratorAccountRepository`.

### 3.5 Admin (`dash/`)

Three disjoint logins: site admin (`admin.json`), forms admin (`forms-admin.json`, but `dash/forms/login.php` actually verifies against `admin.json`), and per-form orchestrator accounts. Modules (sidebar): dashboard counters, analytics (visits today/top pages from `analytics.jsonl`, memory-safe streaming after an OOM fix in HEAD commit), events, forms (+registrations/submissions/settings/orchestrator-accounts), leadership, sekbid, program-kerja, blogs, twibbons, clubs, communities, about, **files** (generic file browser/editor/upload/rename/delete over the server filesystem), **console** (arbitrary shell via `proc_open` (catastrophic junk, §3.7), logout.)

### 3.6 Analytics, internal apps, deployment extras

- **Analytics**: every GET pageview appended to `analytics.jsonl` (IP, UA, referrer stored raw), bot-filtered, rotated at ~20 MB/100k lines. Privacy-hostile by modern standards; usefulness = "visits today + top pages".
- **`/internal/bns4`**: a one-off event RSVP page (3,319-line single PHP file: public RSVP form with attendance yes/maybe/no, guests, phone; admin list/add/delete). Generalise → RSVP module (§5), don't port the file.
- **Deployment**: Docker + GHCR arm64 as §3.1. No tests anywhere. No CI quality gates (build only).

### 3.7 Junk / defects inventory (what we are explicitly NOT carrying over)

| # | Defect | Evidence | New-system answer |
|---|---|---|---|
| J1 | **Remote-code console** in admin (shell exec from web form) | `dash/console.php` `proc_open("cd … && $input")` | Dropped entirely. Ops happens in Convex/Vercel dashboards + CLI. |
| J2 | **Generic file manager / raw file editor** over server FS | `dash/files.php` (755 lines) | Dropped. Replaced by media library over Convex storage (§9.5). No code editing from browser, ever. |
| J3 | Secrets in data files: admin password hashes in `data/admin.json`; **AI API key editable/stored in `forms.json` settings** | `dash/forms.php` `ai_api_key` | Env-only secrets (Convex deployment env). Admin UI never shows/accepts provider keys. |
| J4 | Predictable restore-token secret derived from filesystem path; 16-hex-char truncated HMAC | `src/Core/Cookie.php` | 128-bit random claim tokens, SHA-256 hashed at rest, per-registration (§9.4). |
| J5 | `mkdir(...,0777)` in orchestrator/registration/bns4 paths | repositories | Convex storage; no FS permissions exist to get wrong. |
| J6 | Session-scoped "rate limit" (new session = fresh budget), session regeneration by time check | `src/Security.php` | `@convex-dev/rate-limiter` keyed by IP/identity/registration (§12). |
| J7 | **Dead code**: `public/js/app.js` fetches `/api/events` and `/api/sekbid`, no such routes in `index.php` (home/events/sekbid Alpine widgets silently broken) | `app.js` vs §3.1 routes | No ghost APIs: every client call is a typed Convex function; Playwright covers home widgets. |
| J8 | Two duplicate form engines + two duplicate admin inbox APIs | §3.3 | One engine, one inbox (§9.4). |
| J9 | Three disjoint credential systems, one of them reading the wrong file | §3.5 | One identity system, three roles (§5.2). |
| J10 | Race-prone JSON file stores (whole-file read-modify-write; some `LOCK_EX`, many plain `file_put_contents`) | repositories/admin pages | Convex transactions (serialisable OCC) for quota/uniqueness/state transitions. |
| J11 | Vendored Parsedown (1,994 lines) + CDN Alpine/Cropper without SRI/pinning discipline | `src/Parsedown.php`, `views/layout.php` | `react-markdown`+sanitize; all JS via npm-locked deps. |
| J12 | Giant mixed files (bns4 3,319; forms.php 1,379; orchestrator api 1,204; RegistrationController 933 lines) | `wc -l` | Small single-purpose modules (§8); file-size budget in review checklist. |
| J13 | Raw IP/UA analytics retention | `src/Analytics.php` | Path+referrer-host+UTM only, 180-day pruning (§9.7). |
| J14 | OCR-by-Tesseract as an operator lookup path (fragile, heavy) | scanner | Dropped v1: QR + manual search cover the job; documented decision (§10.4). |
| J15 | Session-stored routing state (`registration_form_id` in `$_SESSION`) coupling attached/standalone flows | `index.php`, controllers | Canonical `/register/[formSlug]` only; entity→form is a data relation, not a routing mode (§9.4). |
| J16 | No tests, no type safety, no CI gates | repo | §14 + §15. |

---

## 4. Keep / Improve / Drop verdicts

| Subsystem | Verdict | One-line rationale |
|---|---|---|
| Public CMS pages (home/about/events/clubs/communities/blogs/sekbid) | **Keep + improve** | Core purpose. New: typed schema, draft/published, SEO/meta/sitemap/hreflang, per-locale search indexes, full ID+EN multilingual UI (§6.1). |
| Twibbon studio | **Keep + improve** | Beloved feature. New: react-easy-crop, caption templates from data, serverless client-only route (never in main bundle). |
| Dynamic form builder + steps/fields | **Keep + improve** | The differentiator. New: dnd-kit builder, live preview using the real renderer, stable field/step IDs, opens/closes windows. |
| Advanced registration (doc + payment + expiry + quota) | **Keep + improve** | New: one engine, claim tokens, scheduled expiry, transactional quota, append-only audit events. |
| AI document/payment verification | **Keep + improve** | New: AI SDK structured output in Convex action, env-only keys, attempts + human override queue. Model picked at M5 by verification, not nostalgia (`gpt-4o` default in old code is not carried over as an assumption). |
| Class/gate assignment | **Keep** | Simple capacity-aware assignment, now inside the verification transaction. |
| Operator console (check-in/merch/payment/location/broadcast/export) | **Keep + improve** | New: Convex Auth staff roles, realtime instead of polling, denormalised participant state, QR via ZXing. |
| Operator OCR lookup | **Drop (v1)** | J14. Revisit only if operators demonstrably need it. |
| CSV exports (registrations, submissions, events, attendees) | **Keep** | Client-generated from queried rows; BOM + `id-ID` formatting like the old ones. |
| Analytics dashboard | **Improve (light)** | Counts/top pages only, privacy-preserving (§9.7). No IP/UA. |
| RSVP (bns4) | **Keep, generalised** | `eventRsvps` attached to any event; admin list. The 3,319-line file dies. |
| Restore-by-link | **Keep + improve** | New claim-token model (§9.4); completion screen always offers copy-link. |
| File manager, web console | **Drop** | J1/J2. Not negotiable. |
| Three-login auth, JSON credential files | **Drop** | J3/J9 → Convex Auth + roles. |
| Contact page | **Keep (static, data-driven)** | Social cards from `siteSettings`. No message form in v1 (old site had none either). |
| Docker/GHCR/nodus bind-mount deployment | **Drop** | Vercel + Convex Cloud (§2). Old site stays untouched until cutover (§16). |

---

## 5. New product definition

### 5.1 Personas & their jobs

- **Visitor/student**, browse org/events, join a form, upload ID + payment proof, keep a restore link/QR, check status.
- **Operator (panitia hari-H)**, on a phone at the venue: scan QR, confirm payment, hand merch, track rooms, read broadcasts.
- **Form admin (panitia)** (build forms, watch registrations arrive, verify/reject, export lists.)
- **Site admin (pengurus OSIS)** (everything: content, people, users, settings, media, analytics.)

### 5.2 Roles (one identity system, replaces J9)

| Capability | Visitor | Operator | Form Admin | Site Admin |
|---|---|---|---|---|
| Browse published content | ✅ | ✅ | ✅ | ✅ |
| Start/continue own registration (claim token) | ✅ | ✅ | ✅ | ✅ |
| Operator console for assigned forms | ❌ | ✅ (scope: `formStaff`) | ✅ | ✅ |
| Verify payment / give merch / move location | ❌ | ✅ if in `allowedActions` | ✅ | ✅ |
| Manage locations, broadcasts, operator assignments | ❌ | lead only | ✅ (own forms) | ✅ |
| Build/edit forms, registration inbox, approve/reject, export | ❌ | ❌ | ✅ | ✅ |
| Edit site content (events, blog, divisions…) | ❌ | ❌ | ❌ | ✅ |
| Users & roles, site settings, media library, analytics | ❌ | ❌ | ❌ | ✅ |

Roles live on the Convex `users` profile doc (`role: 'site_admin'|'form_admin'|'operator'`); operator scope lives in `formStaff` rows. Every privileged function enforces via `convex/lib/authz.ts` helpers (`requireRole`, `requireFormStaff(formId, action?)`), and identity is **never** taken from client args (the convex-authz rule).. Public sign-up is disabled: accounts are created by a site admin invite (§8.2).

### 5.3 Scope

**In v1:** §4 keep/improve rows. **Out:** data migration, payment gateway (manual transfer proof remains the mechanism, a gateway needs merchant accounts/fees the school hasn't asked for; the `payment` settings shape leaves room for a future `gateway` field), native mobile apps, RTL locales (v1 locales are `id` + `en`, both LTR, see §6.1), public accounts for registrants, OCR lookup, AI chat/agent features. **In (revision 2026-12-11): full multilingual support**, next-intl URL routing + static UI strings, locale-indexed Convex content (§6.1); code/docs/comments remain English.

---

## 6. Architecture

```
Browser (Next.js 16 App Router, React 19, Tailwind v4, next-intl)
 ├─ src/proxy.ts        next-intl locale negotiation composed with ConvexAuth guard (ONE proxy file (Next 16))
 ├─ app/[locale]/…      ALL routes live here (incl. admin/operator/register); id = unprefixed (as-needed), en = /en/…
 ├─ Public pages        Server Components: setRequestLocale + fetchQuery(locale) (SEO/meta/hreflang) + client islands
 ├─ Registration flow   Client RHF forms → Convex mutations (claim-token guarded), chrome via messages/*.json
 ├─ Admin / Operator    Client reactive useQuery/useMutation (ConvexAuth session cookie), UI language = URL locale
 └─ /api/track          tiny Next route → Convex mutation (pageview ingest)
        │  ConvexReactClient (wss) + HTTPS
Convex deployment (dev / prod (no staging, DECISIONS.md B1))
 ├─ queries/mutations   content (locale-aware) · forms · registrations · operator · media · users · analytics · dashboard
 ├─ actions             AI verification (AI SDK), email (Resend; locale from users.preferredLocale)
 ├─ internal functions  expiry sweep, analytics prune, retention purge, token cleanup
 ├─ crons + scheduled   hourly expiry · daily prunes/purge · per-registration expiry timers
 └─ file storage        all uploads/assets (URLs minted only by gated queries)
```

Data-flow rules:

- **Public reads**: `fetchQuery` in Server Components for metadata/first paint, then the same query subscribed client-side where interactivity needs it (ConvexPattern: preload + `useQuery`). Draft/unpublished content is never returned by public queries (enforced in the query, tested negatively.)
- **Writes**: mutations only (transactions). Actions only for external IO (AI, email). Internal functions only from crons/scheduled/other functions.
- **Realtime is the default**: admin inbox, operator stats/broadcasts, location counts update without polling (old broadcast polling dies).
### 6.1 Multilingual architecture (revision, tailored, not generic)

Locales: **`id` default + `en`** (DECISIONS.md C1). Static UI text and dynamic content are split deliberately, this school app is *not* an e-commerce catalogue, so the generic two-pattern advice is applied per content type:

**Next.js layer (next-intl 4.17.2, docs-verified for Next 16):**
- Everything under `app/[locale]/` (**including** `/admin`, `/operator`, `/register`, `/login`). With `localePrefix:'as-needed'` the default-locale URLs stay clean (`/register/<slug>`, `/admin`, `/acara`) and English is `/en/…`. Functional routes keep the *same pathname* in both locales, so shared form links work in either language; language switching uses next-intl navigation (`createNavigation` Link/router), never hand-built URLs. (Putting functional routes outside `[locale]` was considered and rejected: split root layouts + manual providers + cookie-only language = more machinery for zero benefit.)
- `src/proxy.ts` (**Next 16 name**, `middleware.ts` is deprecated/codemodded away) composes `createMiddleware(routing)` with the Convex Auth guard in the single allowed proxy file. The composition pattern is an **M0 spike** (VERIFY@M0), if the two handlers don't compose cleanly, the fallback is proxy=navigation/auth-redirect logic in one hand-written `proxy` function calling both libraries' primitives.
- `setRequestLocale(locale)` in the `[locale]` layout + every page (docs-verified requirement for static rendering), `generateStaticParams` from `routing.locales`. This is also what keeps Cache Components' static shell honest per locale (interaction with PPR verified at M0/M8).
- `messages/id.json` + `messages/en.json` (ICU syntax) with namespaces (`Nav`, `Home`, `Events`, `Register`, `Admin`, `Operator`, `Auth`, `Errors`, `Metadata`…). Type safety via `AppConfig` augmentation (`Locale`, `Messages`, `Formats`) in `src/global.d.ts` (missing/typo keys then fail `tsc`, not production). Note: v4 renamed the old `IntlMessages` augmentation (follow current docs, not stale blog posts.)
- Localized **pathnames** for public content only (DECISIONS.md C3): ID `/tentang /kontak /acara /ekskul /komunitas` ↔ EN `/about /contact /events /clubs /communities`; `/`, `/sekbid`, `/blog`, `/twibbon` shared. Entity slugs themselves are localized in Convex (below).
- SEO: `generateMetadata` per locale, `alternates.languages` hreflang (+ `x-default` → id) only for locales that actually have the content, `sitemap.ts` with per-language alternates (`getPathname` pattern), `<html lang={locale} dir="ltr">` (no RTL in v1). **Dual-host:** canonical/OG absolute URLs are built from the request Host (self-referencing per host (DECISIONS Q1), sitemap emits both hosts' URL sets.)
- Formatting: next-intl `useFormatter`/`getFormatter` over `Intl`, dates/numbers follow URL locale; **currency always IDR**; deadlines/day-buckets always `Asia/Jakarta`. Timestamps stored as epoch ms, never formatted strings.
- Anonymous preference: next-intl locale cookie + `Accept-Language` detection on first hit. Signed-in preference: `users.preferredLocale` updated on switch (used for emails/background actions whose recipient is a known user).

**Convex layer (dynamic content, locale is a query arg):**
- **Pattern A (separate translation tables)** for editorial long-form content, `posts`/`events`/`organizations`/`divisions`/`programs`/`twibbons` keep language-agnostic fields (dates, images, prices/fees, sort order, published master switch) in the base table; text lives in `…Translations` child tables `{entityId, locale, …text, slug}` with `by_locale_slug` + `by_entity_locale` indexes and per-locale search indexes (`filterFields:['locale']`). Adding a locale later needs no row migration (the main reason Pattern A wins here.)
- **Pattern B (embedded locale map)** for short transactional strings, form titles/descriptions, step titles, field label/placeholder/helpText, option labels, and user-facing registration-settings texts use `LocalizedString = { id: string; en?: string }` (`convex/lib/validators.ts`). ID is required, EN optional with ID fallback. The builder edits these via an ID/EN toggle. This is a deliberate product call: panitia must not be forced to double-enter every field label to ship a form (DECISIONS.md C5).
- `siteSettings` is one row **per locale** (singleton-per-locale (a base+child split for a singleton buys nothing).)
- `members` are **not translated** (proper nouns); their `roleKey` enum (`chair|vice_chair|secretary|treasurer|coordinator|member|custom`) renders through message files. Registrant-entered values are never translated. AI-verification `issues` stay internal/admin-facing; registrants see localized generic guidance.
- Every public content query takes `{locale}` (`localeValidator = v.union(v.literal('id'), v.literal('en'))`), resolves requested-locale → default-locale fallback centrally in `convex/lib/locale.ts` (`resolveTranslation`), and returns the resolved locale so pages can redirect/canonicalise: slug opened under the wrong locale redirects to the canonical localized URL; lists show fallback content rather than empty pages. Server Components pass the locale into `fetchQuery`/`preloadQuery` so SSR/SEO and client reactivity share one resolution.

**Cache Components stance**: Next 16.5 supports `cacheComponents: true` (+ `partialPrefetching`, Context7-verified). **Decision: enable at scaffold (M0)**, design public routes as static shell + `Suspense` boundaries around Convex-driven sections, following `next-cache-components-adoption`. If M0/M2 verification shows blocking-route friction that can't be resolved cleanly, fall back to `cacheComponents: false` and document the ADR amendment (opinionated default, evidence-based exception). Locale static shells (`setRequestLocale` + `generateStaticParams` for both locales) are part of this verification, prerendering both locales must not double the shell cost beyond budget. `next-performance` diagnosis (request insights + bundle audit) gates M8 regardless.

---

## 7. Repository structure (monolith, centralised)

```
osis-sman1bantul-next/
├─ IMPLEMENTATION_PLAN.md        ← this file
├─ README.md                     ← run/dev/deploy pointers (kept brutally short)
├─ package.json pnpm-lock.yaml   ← NO other lockfiles
├─ .nvmrc .node-version          ← Node 22 pin
├─ tsconfig.json                 ← strict, noUncheckedIndexedAccess, paths @/*
├─ next.config.ts                ← cacheComponents, image remotePatterns (Convex storage)
├─ postcss.config.mjs            ← @tailwindcss/postcss
├─ components.json               ← shadcn (style, rsc, cssVariables, tailwind v4 paths)
├─ eslint.config.mjs             ← eslint-config-next flat + tailwind class order via prettier
├─ prettier.config.mjs           ← + prettier-plugin-tailwindcss
├─ vitest.config.ts playwright.config.ts
├─ .env.example                  ← every var documented, zero real secrets
├─ .github/workflows/ci.yml deploy.yml
├─ messages/                     ← id.json + en.json (next-intl ICU dictionaries, ALL static UI text)
├─ public/                       ← favicon, og-default, brand leftovers only (NOT content media)
├─ app/                          ← App Router (see §9.1 route map, thin pages with logic in features/)
│   ├─ [locale]/                 ← EVERYTHING localised: (site) pages, admin/…, operator/…, register/…, login
│   │   └─ layout.tsx            ← root layout: html lang/dir, setRequestLocale, NextIntlClientProvider, ConvexAuthProvider
│   └─ api/track/route.ts        ← NOT localised (excluded in proxy matcher)
├─ src/proxy.ts                  ← Next 16 proxy: next-intl middleware ∘ ConvexAuth guard (single file, M0 spike)
├─ src/
│   ├─ components/ui/            ← shadcn-generated primitives (do not hand-edit)
│   ├─ components/layout/        ← site header/footer, admin sidebar shell
│   ├─ features/
│   │   ├─ content/              ← public page sections per entity
│   │   ├─ forms/                ← FormRenderer, field registry, builder UI, validation (client zod gen)
│   │   ├─ registration/         ← wizard steps, upload, completion/QR, status views
│   │   ├─ operator/             ← scanner, lookup, action bar, stats, broadcasts
│   │   ├─ admin/                ← tables, dashboard widgets, media library UI
│   │   └─ twibbon/              ← crop/compose/caption (client-only, lazy)
│   ├─ i18n/                     ← routing.ts (locales/pathnames) · request.ts (getRequestConfig + formats) · navigation.ts (createNavigation)
│   ├─ global.d.ts               ← next-intl AppConfig augmentation (Locale/Messages/Formats)
│   ├─ lib/                      ← cn, format (next-intl formatters), dates, csv, seo, env (client-safe)
│   └─ hooks/                    ← useClaimToken, usePageview, useOnlineStatus…
├─ convex/
│   ├─ schema.ts                 ← ALL tables (single source; validators imported from lib/)
│   ├─ auth.ts http.ts crons.ts  ← Convex Auth, http routes, cron registrations
│   ├─ lib/                      ← validators.ts · authz.ts · codes.ts · clock.ts · registrationMachine.ts (pure)
│   ├─ content/                  ← blogs/events/organizations/divisions/members/programs/twibbons/site queries+mutations
│   ├─ forms/                    ← form CRUD + public projection
│   ├─ registrations/            ← public claim-guarded flow + admin inbox + assignment
│   ├─ ai/                       ← verifyStudentId / verifyPayment actions + zod schemas
│   ├─ operator/                 ← staff, locations, events, broadcasts, stats, export data
│   ├─ media/ users/ analytics/ dashboard/
│   └─ _generated/               ← committed (Convex convention), never hand-edited
├─ scripts/seed.ts               ← LOCAL DEV sample content only (clearly fake), never run on prod blindly
├─ docs/RUNBOOK.md               ← deploy, backup, first-admin bootstrap, incident basics
└─ tests/e2e/                    ← Playwright specs (public, registration, admin, operator)
```

Boundary rules (review checklist, §14): `convex/` never imports `src/`; shared pure logic (form validation, state machine) lives in `convex/lib/` and is imported by Next via `@/convex/lib/…` type/value imports, verified at M0 spike (fallback: duplicate with parity tests, documented). UI components don't call `fetch` directly (Convex hooks or `src/lib` clients only). No `any`, no `@ts-ignore` without ADR comment. File-size soft budget ~400 lines, split by responsibility, the old 1,379-line file is the anti-pattern.

---

## 8. Backend design (Convex)

### 8.1 Schema (`convex/schema.ts`), all tables

Convex Auth tables spread in (`...authTables` from `@convex-dev/auth/server`). App tables:

| Table | Key fields (validators in `convex/lib/validators.ts`) | Indexes |
|---|---|---|
| `users` (profile extends auth) | `role: 'site_admin'\|'form_admin'\|'operator'`, `name`, `image?`, `preferredLocale: 'id'\|'en'` (synced on language switch; used for emails §6.1) | (auth `subject` lookup) |
| `invites` | `email` (lowercased), `role`, `createdBy`, `expiresAt`, `acceptedAt?` | `by_email` |
| `siteSettings` (**one row per locale**, §6.1) | `locale`, organisation name, tagline, `vision`, `mission`, `aboutMarkdown`, `contact: {email?, instagram?, tiktok?, facebook?, whatsapp?}`, `address?` | `by_locale` |
| `divisions` (base, Pattern A) | `kind: 'core'\|'division'`, `number?: 1..10`, `imageStorageId?`, `teamPhotoStorageId?`, `sortOrder` | `by_kind_order` |
| `divisionTranslations` | `divisionId`, `locale`, `slug`, `name`, `description`, `vision?`, `mission?` | `by_entity_locale`, `by_locale_slug` |
| `members` (names NOT translated §6.1) | `divisionId`, `name`, `roleKey: 'chair'\|'vice_chair'\|'secretary'\|'treasurer'\|'coordinator'\|'member'` (+ `customRole?` fallback string), `photoStorageId?`, `instagram?`, `sortOrder` | `by_division` |
| `programs` + `programTranslations` | base: `divisionId?`, `sortOrder` · translations: `programId`, `locale`, `title`, `description` | `by_division`, `by_entity_locale` |
| `organizations` (base) + `organizationTranslations` | base: `kind: 'club'\|'community'`, `imageStorageId?`, `logoStorageId?`, `socials: {label,url}[]`, `published`, `sortOrder` · translations: `organizationId`, `locale`, `slug`, `name`, `tagline?`, `description`, `content?`, `membersNote?`, `activities: string[]` | `by_kind_published`, `by_locale_slug`, `by_entity_locale` |
| `events` (base) + `eventTranslations` | base: `date` (epoch ms), `location?`, `imageStorageId?`, `status: 'upcoming'\|'done'` (derived from date + manual override), `published`, `formSlug?`, `rsvpEnabled` · translations: `eventId`, `locale`, `slug`, `title`, `description`, `contentMarkdown?` | `by_published_date`, `by_locale_slug`, `by_entity_locale` |
| `posts` (base) + `postTranslations` | base: `category`, `authorName`, `coverStorageId?`, `publishedAt?` (null = draft), `tags: string[]` · translations: `postId`, `locale`, `slug`, `title`, `excerpt`, `contentMarkdown` | `by_published`, `by_locale_slug`, `by_entity_locale`, search `search_title_content` (`filterFields:['locale']`) |
| `twibbons` (base) + `twibbonTranslations` | base: `frameStorageId`, `published`, `sortOrder` · translations: `twibbonId`, `locale`, `slug`, `name`, `captionTemplate`, `fields: {key,label,placeholder}[]` | `by_locale_slug`, `by_entity_locale` |
| `forms` | see §8.3 | `by_slug`, `by_context` |
| `registrations` | see §8.4 | `by_form_status`, `by_form_code`, `by_code`, `by_expiry` |
| `registrationValues` | `registrationId`, `formId`, `fieldKey`, `normalizedValue` (lowercase/trim/phone→62…), `displayValue` | `by_form_field_value` (uniqueness + duplicate detection + operator exact search) |
| `registrationEvents` (audit) | `registrationId`, `formId`, `type: 'created'\|'step_saved'\|'status_changed'\|'document_uploaded'\|'payment_uploaded'\|'ai_verified'\|'ai_rejected'\|'approved'\|'rejected'\|'expired'\|'assigned'\|'note'`, `actorKind: 'public'\|'admin'\|'operator'\|'system'\|'ai'`, `actorId?`, `fromStatus?`, `toStatus?`, `detail?`, `createdAt` | `by_registration`, `by_form_created` |
| `aiVerifications` | `registrationId`, `kind: 'student_id'\|'payment'`, `status: 'passed'\|'failed'\|'error'`, `confidence`, `checks: Record<string,boolean>`, `detected: Record<string,string|null>`, `issues: string[]`, `model`, `createdAt` | `by_registration` |
| `formStaff` | `formId`, `userId`, `role: 'operator'\|'lead'`, `allowedActions: ('check_in'\|'payment'\|'merch'\|'location')[]`, `allowedLocationIds: Id[]` (empty = all, lead semantics documented) | `by_form_user`, `by_user` |
| `formLocations` | `formId`, `name`, `sortOrder` | `by_form` |
| `operatorEvents` | `formId`, `registrationId`, `type: 'check_in'\|'payment_verified'\|'payment_denied'\|'merch_given'\|'location_enter'\|'location_exit'`, `operatorUserId`, `locationId?`, `createdAt` | `by_form_created`, `by_registration` |
| `broadcasts` | `formId`, `message`, `createdBy`, `createdAt`, `expiresAt?` | `by_form_created` |
| `eventRsvps` (generalised bns4) | `eventId`, `name`, `attendance: 'yes'\|'maybe'\|'no'`, `guests`, `phone?` (required unless `no` (enforced in mutation), `message?`) | `by_event` |
| `mediaAssets` | `storageId`, `name`, `mimeType`, `size`, `uploadedBy`, `createdAt`, `alt?` | `by_created` |
| `pageViews` | `path`, `referrerHost?`, `utm?: {source?,medium?,campaign?}`, `day` (`YYYY-MM-DD` Asia/Jakarta) | `by_day`, `by_path_day` |

Deliberately **no** `counters`/stats tables in v1: counts come from indexed queries (school scale). `@convex-dev/sharded-counter` only if OCC contention is *measured*.

### 8.2 Auth (`convex/auth.ts`, `convex/http.ts`, `src/proxy.ts` guard)

- Method: **Email magic link** (`setupEmailMagicLink`, 10-minute single-use links, same-browser secret, sends **only** from `noreply@osis.farelra.my.id` via the mounted `@convex-dev/resend` component). Invite gating is post-signup: new users start `role:"pending"` and `users.claimRole` grants site_admin (bootstrap `ADMIN_EMAIL` env) or the invited role (invite consumed once); site admins can also promote pending users manually. (v2 API has no digit-OTP method; magic link is its email-first equivalent. Passkeys deferred (see §2 amendment.))
- **No public sign-up**: the Password/Email callback checks an unexpired `invites` row (or existing user) server-side; site admins mint invites from `/admin/users`. First super-admin is bootstrapped out-of-band (§16 runbook: Convex dashboard creates the deployment owner → seed script promotes by email → invite the rest).
- `convexAuthNextjsMiddleware` protects the admin/operator paths **in both locale forms** (`/admin`, `/operator`, `/en/admin`, `/en/operator`, as-needed prefixing leaves ID unprefixed); `/register`, `/restore`, public site stay open. It must compose with next-intl inside the single Next 16 `src/proxy.ts` (§6.1, M0 spike).
- `users.preferredLocale` is updated by a `setPreferredLocale` mutation whenever a signed-in user switches language (locale cookie alone can't reach Convex actions such as email); anonymous visitors rely on cookie + `Accept-Language`.
- `ctx.auth.getUserIdentity()` → load profile → `requireRole`/`requireFormStaff`. Profile `role` can only be changed by site admins; last site-admin demotion is refused.

### 8.3 Form definition (the shared contract)

One validator, used by schema, builder, renderer, and server validation (`convex/lib/validators.ts`):

```ts
LocalizedString = { id: string; en?: string }   // Pattern B (§6.1): ID required, EN optional → ID fallback everywhere
FieldDef = {
  id: string            // stable, builder-generated (crypto.randomUUID slice)
  key: string           // stable machine name, unique per form (rename-safe!)
  label: LocalizedString; type: 'text'|'textarea'|'number'|'email'|'phone'|'select'|'radio'|'checkbox'|'date'|'file'
  required: boolean; placeholder?: LocalizedString; helpText?: LocalizedString
  options?: {value:string; label:LocalizedString}[]   // select/radio/checkbox; checkbox → string[]
  validation?: { minLength?: number; maxLength?: number; min?: number; max?: number }
}
StepDef = { id: string; title: LocalizedString; description?: LocalizedString; fields: FieldDef[] }
FormSettings = {
  documentVerification?: { title: LocalizedString; aiVerify: boolean; maxAttempts: number; timeoutSec: number }
  payment?: { feeIDR: number; onlineEnabled: boolean; offlineEnabled: boolean
              accounts: { bankName: string; accountNumber: string; accountHolder: string }[]
              offline?: { location: string; hours: string; deadline: epochMs }
              timeoutSec: number; aiVerify: boolean; maxAttempts: number
              whatsappGroupLink?: string; completionMessage: LocalizedString }
  assignment?: { classes: {name:string; max:number}[]; gates: {name:string; max:number}[]
                 specialNeeds?: { fieldKey: string; value: string; className: string; gateName: string } }
  uniqueFieldKeys: string[]                       // e.g. ['whatsapp'] (enforced via registrationValues)
  identityFieldKeys: { name: string; phone?: string; studentNumber?: string }  // denormalised for operator search
  stepTimeoutSec: number                          // default 900; step 0 never expires
}
Form = {
  slug /*unique, canonical public path /register/[slug] (locale-prefixed for EN)*/, title: LocalizedString, description?: LocalizedString,
  status: 'active'|'paused'|'archived', quota: number /*0 = unlimited*/,
  opensAt?: epochMs; closesAt?: epochMs,          // NEW vs old: real open/close windows
  mode: 'simple'|'advanced' /*derived display only: advanced iff doc/payment set*/,
  context?: { kind: 'event'|'organization'|'standalone'; refId?: string }  // CTA grouping only, NOT routing (kills J15)
  steps: StepDef[], settings: FormSettings, createdBy, createdAt, updatedAt
}
```

Builder invariants enforced server-side in the save mutation (never trust the client builder): slug unique + regex `^[a-z0-9]+(?:-[a-z0-9]+)*$`, ≥1 step, ≥1 field total, field keys unique + `^[a-z][a-z0-9_]*$`, select/radio/checkbox have ≥2 options with unique values, `identityFieldKeys` reference existing fields, every `LocalizedString.id` non-empty. The builder edits labels through an ID/EN toggle; whichever locale the *registrant* is browsing falls back EN→ID per string. The old builder's "rename generates new ID" footguns (`form_<time()>`, `original_id` merge) die here.

### 8.4 Registration engine (one engine, replaces systems A+B)

`registrations` doc: `{ formId, code ('REG-'+10 hex chars, unique per form), claimTokenHash (sha256 hex), restoreTokens: { hash: string; expiresAt: number }[] (≤5 live), status, currentStepIndex, data: Record<string, string|number|boolean|string[]>, identity: {name, phoneNormalized?, studentNumberNormalized?} (denormalised at save), operatorState: { checkedInAt?, checkedInBy?, paymentVerifiedAt?, merchGivenAt?, merchGivenBy?, currentLocationId?, updatedAt } (written only by operator mutations, §8.6), documentStorageId?, paymentProofStorageId?, paymentMethod?, aiAttempts: {document:number, payment:number}, assignedClass?, assignedGate?, expiresAt: epochMs|null, expiryJobId?, createdAt, updatedAt, completedAt? }`.

Status enum (new names; mapping appendix A): `in_progress`, `awaiting_document`, `awaiting_payment_online`, `awaiting_payment_offline`, `verified`, `rejected`, `expired`, `failed`.

State machine (pure, `convex/lib/registrationMachine.ts`, unit-tested exhaustively): steps are `form[0..n-1] → document? → payment? → complete`. Transitions happen only inside mutations; every transition writes a `registrationEvents` row in the same transaction.

Public flow (all claim-guarded, mutations take `{code, claimToken, …}`, server hashes + compares, throws generic `UNAUTHORIZED_CLAIM`):

1. `startRegistration({formSlug})` → checks form active + open window + quota (counted in-transaction), creates registration `in_progress` step 0, returns `{code, claimToken}` **once**. Client stores token in `localStorage['osis:claim:<slug>']` (+ code). Quota race safety comes free from serialisable transactions; OCC retries surface as retry, never oversell silently.
2. `saveStep({code, claimToken, stepIndex, values, fileStorageIds?})` → validates against that step's `FieldDef`s with the pure validator (required/type/options/length/range/email/phone-normalise), enforces `uniqueFieldKeys` against `registrationValues` (excluding rejected/expired/failed, same semantics as old `Validator::unique`), writes `data` + `registrationValues` + denormalised `identity`, sets `expiresAt` per current/next-stage timeout, (re)schedules the expiry job, advances or completes. Advancing past last form step routes to document/payment per settings; final submit of a simple form → `verified` + audit.
3. `attachDocument` / `attachPaymentProof` → file already uploaded via `generateUploadUrl` (storage id passed in); mutation verifies storage metadata (mime ∈ {jpeg,png,webp,pdf for docs; jpeg,png,webp for proofs}, size ≤ 5 MB, checked via `ctx.storage.get` metadata; oversize/wrong-mime files are deleted unlinked), stores id, schedules AI action if enabled else moves status for human review. Attempts increment per AI verdict; exhaustion → `failed` + audit.
4. `getMyRegistration({code, claimToken})` → **projection only** (no token hash, no other people's data): status, step, entered values (so the wizard can resume/edit), file presence flags, assigned class/gate when verified, payment instructions when relevant. File URLs are minted by a separate claim-guarded query only for the owner's own files.
5. `checkStatusByCode({code})` (public, rate-limited) → minimal projection `{status, formTitle}` for the "cek status" page (no PII.)
6. `mintRestoreToken({code, claimToken})` (claim-guarded) issues a restore token: 128-bit random, stored only as its SHA-256 hash in `registrations.restoreTokens` (≤5 live, 30-day expiry; issuing a 6th evicts the oldest). `redeemRestoreToken({token})` looks up by hash (hash the presented token, index-scan the small arrays, school scale, no extra table), returns a **fresh claim token** for that registration, and burns the restore token (single-use). `/restore/[token]` page stores the fresh claim token and redirects to the wizard. Old predictable-HMAC scheme is gone (J4).

Expiry: `scheduleExpiry` internal mutation scheduled at `expiresAt` (job id stored, cancelled/rescheduled on activity) **plus** hourly cron sweep `expireStale` (backstop (belt and braces, replacing old expire-on-read)). Offline-payment registrations expire at the configured deadline (epoch), not a rolling timeout (old behaviour preserved, cleaned).

Assignment: inside the transaction that sets `verified` (AI pass, no-AI manual approve, or admin approve): capacity counts via `by_form_status` + assignment fields scan… counts need care: maintain by querying verified registrations for the form and counting `assignedClass`/`assignedGate` in the mutation (forms are school-scale; §8.1 restraint applies). Random among non-full, fallback first option + audit note (old semantics, kept deliberately (admin can edit assignment afterwards in the inbox).)

### 8.5 AI verification (`convex/ai/`)

- Actions `verifyStudentId`, `verifyPaymentProof` (internal, scheduled by mutations, never client-callable directly, so abusive probing can't burn credits; rate limiter `ai` keyed by registration id).
- Input: image fetched from own storage (server-side, after claim/status checks in the calling mutation), prompt built from the registrant's submitted values + form payment settings (accounts list, fee), structured schema mirroring the old `AIClient` checks, **as amended at build**: the owner's gateway rejects `response_format=json_schema`, so prompting asks for a ONLY-JSON reply, `parseStructuredJson` extracts + zod-parses it, and any parse failure records an AI `error` (human queue), never an auto-fail (spike evidence in `scripts/ai-spike.ts`), with schemas covering valid, confidence, and name_match fields for IDs plus amount, account, and completion fields for payments, defined as **zod** schemas with `.nullable()` fields (Context7-verified OpenAI structured-output constraint), `generateText({model, output: Output.object({schema})})` with `createOpenAICompatible({baseURL, apiKey})` from env (`AI_API_URL`, `AI_API_KEY`, `AI_MODEL`, all deployment env vars, set via `pnpm convex env set`, never in DB/UI (kills J3).)
- Output handling: `passed` → advance (+assignment if payment-final); `failed` → attempts++, issues shown to the registrant in neutral language ("dokumen belum terbaca jelas, coba foto ulang"), exhaustion → `failed`; `error` (provider down/timeout) → **never auto-fail the student**: status stays pending, `aiVerifications.status='error'`, falls into the human queue. Human approve/reject always overrides AI (audit actor=`admin`).
- Prompts are versioned constants in `convex/ai/prompts.ts`; schema/prompt changes are code reviews, not DB edits.
- Cost guardrails: one AI call per upload, image downscaled client-side first, rate limiter, and AI is off unless the form settings say so.

### 8.6 Operator domain

- `lookupParticipant({formSlug, code? | nameQuery? | phone? | studentNumber?})` (staff-guarded): code → exact; others → `registrationValues` exact/prefix + `identity` search index. Returns a **limited projection** (name, code, status, assigned class/gate, payment state, operator state), payment-proof image URL only if `payment` in allowedActions or lead/admin.
- Actions (mutations, each: staff check → transactionally update `registrations.operatorState {checkedInAt?, checkedInBy?, paymentVerifiedAt?, merchGivenAt?, currentLocationId?, updatedAt}` + append `operatorEvents` + audit): `checkIn`, `verifyPaymentManually`, `denyPayment` (→ back to `awaiting_payment_online` with note, frees nothing, quota semantics documented), `giveMerch`, `setLocation` (enter/exit unified: set/clear `currentLocationId`, event type derived).
- `getFormStats` (reactive): counts by status, checked-in, merch-given, per-location occupancy (from denormalised state, no event-log recompute like the old repo), recent events feed.
- Broadcasts: `postBroadcast` (lead/admin) + reactive `listBroadcasts`; banner in operator UI. Polling deleted.
- Staff admin: site/form admins assign `formStaff` rows to existing users (no separate operator passwords (J9 dies)). `allowedActions` default operator = [check_in, merch, location]; payment needs explicit grant.
- Export: `exportAttendees`/`exportOperatorEvents` return row arrays; the **client** builds the CSV (BOM, id-ID dates) and downloads (same output usefulness as the old server CSV endpoints.)

### 8.7 Media, analytics, misc backend

- **Media**: `generateUploadUrl` (admin/form-context/claim guarded per caller, separate guarded variants, never one open endpoint) → client POSTs file → `registerMediaAsset`/`attachFile` mutation validates `ctx.storage.getMetadata` (mime/size) then links. `mediaAssets` powers `/admin/media` (list, search by name, delete = storage delete + doc delete; rows referenced by content refuse deletion with counts). Public entity images are `storageId`s on the entity docs; URLs minted in queries (`ctx.storage.getUrl`), and `next/image` `remotePatterns` allows the Convex storage origin.
- **Content queries**: public list/detail by `(locale, slug)` with requested→default fallback resolution in `convex/lib/locale.ts` (§6.1), `published`/`publishedAt` filters on base rows, per-locale search indexes on translation tables. Queries return the *resolved* locale so pages can redirect wrong-locale slugs canonically. Admin variants return drafts + all locales (role-guarded), mutations slugify + uniqueness-check per `(locale, slug)` server-side.
- **Analytics**: `ingestPageView` internal-only, called by the Next `/api/track` route handler (server-side Convex admin call with a deployment-shared secret env `TRACKING_SECRET`, constant-time compared in the action, or ConvexHttpClient from Next server with the function's own guard; pattern finalised at M7 spike). Retention cron deletes `day < today-180d`. Dashboard aggregates by `by_day`/`by_path_day` indexes.
- **Dashboard**: single `getDashboardStats` query (role-guarded) composing indexed counts: registrations today, awaiting verification queue length, upcoming events, pageviews 7d, per-form completion funnel.

---

## 9. Frontend design (Next.js)

### 9.1 Route map

All paths below are **internal pathnames** inside `app/[locale]/`; externally ID is unprefixed and EN is `/en`-prefixed (`as-needed`, §6.1), and public segments use the localized pathnames of DECISIONS.md C3.

| Route (internal → ID / EN external) | Purpose | Rendering |
|---|---|---|
| `/` → `/`, `/en` | Home: hero, upcoming events w/ countdown, divisions teaser, clubs/communities, latest posts | Static shell per locale + Suspense islands |
| `/about` → `/tentang`, `/en/about` · `/contact` → `/kontak`, `/en/contact` | From per-locale `siteSettings` rows; contact = social cards | Static shell |
| `/sekbid` → `/sekbid`, `/en/sekbid` | Core + 10 divisions + programmes (tabs/accordion per division) | Static shell + client tabs |
| `/events`, `/events/[slug]` → `/acara…`, `/en/events…` | List (upcoming/past), detail w/ markdown, countdown, RSVP block if enabled, form CTA (locale-aware link) | Static shell; RSVP client |
| `/clubs`, `/communities` → `/ekskul…`, `/komunitas…` (+ `/en/…`) | Same `organizations` UI, `kind` filter | Static shell |
| `/blog` `/blog/[slug]` → same both locales | List w/ per-locale search, detail markdown | Static shell + search island |
| `/twibbon` `/twibbon/[slug]` → same both locales | Studio (lazy) | Client-only island |
| `/register/[formSlug]` → `/register/…`, `/en/register/…` | Wizard (resumes via claim token); chrome localized, form labels via `LocalizedString` fallback | Client inside static shell |
| `/register/[formSlug]/status/[code]`, `/restore/[token]`, `/login` | Status check (minimal projection), token swap, staff sign-in | Client |
| `/admin` … | dashboard, content CRUD w/ **locale tabs** (`events`, `blog`, `organizations`, `divisions`, `programs`, `twibbons`, `about`), `forms` (builder + list; ID/EN label toggle), `forms/[id]/registrations`, `media`, `users`, `analytics` | Client reactive (auth-guarded layout) |
| `/operator` `/operator/[formSlug]` | Form picker → console (scan/lookup/actions/stats/broadcasts) | Client reactive, mobile-first |
| `/api/track` | Pageview ingest (POST, secret-guarded, **outside** `[locale]`) | Route handler |
| `sitemap.ts` `robots.ts` `manifest.ts` | SEO incl. hreflang alternates per locale | Generated from Convex queries (both locales) |

Old routes map in Appendix B. There is exactly one public form path shape, `/register/[formSlug]` (ID) / `/en/register/[formSlug]`, linked from event/club/community/form-admin share links (kills J15's three addressing modes); a bare shared (ID) link still works for English visitors, who can switch language in place.

### 9.2 Component system

- `src/components/ui/`, shadcn primitives installed as needed: button, card, input, textarea, label, select, checkbox, radio-group, switch, tabs, dialog, sheet, dropdown-menu, popover, calendar, table, badge, skeleton, sonner (toaster), sidebar (admin), avatar, separator, scroll-area, command (⌘K search in admin), alert-dialog, progress, tooltip. Generated files are committed as-is; project overrides go in CSS tokens, not forks.
- Feature components per `src/features/…` (§7). **One `FormRenderer`** renders any step (used by public wizard *and* builder preview, parity by construction, the old builder had no live preview of the real thing).
- Field registry: `type → component` map (text/textarea/number/email/phone/select/radio/checkbox/date/file), each wired to RHF with the generated zod schema (`buildStepSchema(fields)` in `src/features/forms/schema.ts`, mirroring the pure server validator; parity unit tests feed both the same cases).
- Admin tables: TanStack Table (VERIFY@M2 API) + `nuqs` for filter/sort/page URL state; pagination via Convex `usePaginatedQuery` (`paginationOptsValidator` pattern). Registration inbox: filters (status, class, gate, search), row → detail drawer (values, documents viewer with claim/admin-gated URLs, AI verdict panel, assignment editor, approve/reject/delete, audit timeline from `registrationEvents`).
- Charts: dashboard sparkline/bars via `recharts`, **VERIFY@M8** latest version at install (not pre-verified here; alternatively hand-rolled SVG bars from aggregated counts, decide by bundle math in the M8 audit, defaulting to no chart lib if counts fit stat cards).

### 9.3 Registration UX (public)

Mobile-first wizard: step progress (with document/payment stages labelled), autosave draft to server on blur/debounce (old `/api/registration/save` usefulness, now `saveStep` with `autosave:true` that never advances), expiry countdown **only** when `expiresAt` is set for the current stage (step 0 shows none, old semantics), file inputs with client compression + preview + remove/replace, payment stage showing fee + account list + copy buttons, offline stage showing location/hours/deadline, completion screen: big code, QR (qrcode.react), assigned class/gate if any, WhatsApp group button if configured, event PDF link if attached, **copy restore link** + "save this link" warning. All wizard *chrome* (buttons, stage names, errors) comes from `messages/*.json` in the URL locale; form-authored labels render via `LocalizedString` EN→ID fallback (§6.1). Field errors inline from zod, server errors mapped to fields where applicable.

### 9.4 Operator UX

Mobile-first, big targets, works one-handed: camera scanner (`@zxing/browser`, lazy `next/dynamic`, rear camera, torch/generic fallback, also accepts pasted codes and file-scan), manual search (code/name/phone/nomer induk via `registrationValues`), participant card with action buttons gated by `allowedActions`, location quick-picker (form locations), live stats strip, broadcast banner, recent-activity feed. No OCR (J14), if a QR won't scan, typing the code is the fallback; that's the deliberate trade.

### 9.5 Twibbon UX

Pick frame → upload photo → `react-easy-crop` (square default) → canvas composite (photo + frame overlay) at frame resolution → PNG download + caption generated from `captionTemplate` with field substitutions + copy button. All client-side; route is `dynamic(..., {ssr:false})` so cropper/canvas code never enters the home bundle.

### 9.6 Design system / UI-UX direction

- **Brand: keep navy, systemise it.** Tailwind v4 `@theme` tokens: `--color-navy-*` anchored on the old `#2C3E7C/#1e2a54/#0f1729`, shadcn CSS variables for surfaces, Inter via `next/font/google` (self-hosted by Next, `display:'swap'`), radius scale, shadows. Dark mode via `next-themes` class strategy (`@custom-variant dark` per Tailwind v4 docs), with the system default, a toggle in the header and admin, and persistence.
- **Language: fully multilingual (`id` default + `en`)** per §6.1, static UI via next-intl message files, editorial content via Convex translation tables, form labels via `LocalizedString`, emails via `preferredLocale`. Dates/numbers formatted per active locale (`Intl` through next-intl formatters); currency always IDR; phone display normalisation to `+62`. A language switcher lives in the site header and admin/operator shells and navigates via next-intl routing (never hand-built URLs).
- **A11y is a gate, not garnish**: semantic landmarks, skip-to-content, visible focus rings (shadcn defaults kept), labels on every input, `aria-live` for wizard step changes/toasts, contrast checked on navy tokens, keyboard-operable builder reorder (dnd-kit keyboard support) with up/down button fallbacks.
- Motion: CSS transitions + Tailwind animate utilities only in v1 (§2 restraint). Performance: no scroll-jacking parallax (old home hero complexity simplified to a static-shell hero + solid header after scroll threshold (same feel, less JS).)

---

## 10. Security plan (threats mapped to old flaws)

Full pass with `convex-authz` + `convex-reviewer` skills at M8; design commitments now:

1. **No ambient-authority mistakes**: admin/operator mutations derive identity from `ctx.auth`, load profile, enforce role/scope server-side. Client-side route guards are UX only.
2. **Public data minimisation**: public queries return projections (§8.4/§8.6), never whole docs containing `claimTokenHash`, other registrants, or private file URLs. File URLs minted only by owner-claim or staff-scoped queries, short-lived by Convex design.
3. **Tokens**: registration claim/restore tokens = `crypto.getRandomValues(16 bytes)` hex/base64url, stored SHA-256-hashed; comparison on hashes. (Convex V8 runtime has `crypto` (VERIFY@M4 in convex-test.))
4. **Uploads**: size/mime validated server-side from storage metadata post-upload, unlinked junk deleted; client compression is UX only. Payment proofs/ID photos are never world-readable storage URLs in practice (served via gated queries).
5. **Rate limits**: `@convex-dev/rate-limiter` on `startRegistration` (IP), AI actions (registration), OTP (built into flow), `/api/track` (secret + per-IP token bucket in Next route), public status check (code).
6. **Secrets**: Convex deployment env (`AI_*`, `AUTH_RESEND_KEY`/`RESEND_API_KEY`, `TRACKING_SECRET`), Next env (`NEXT_PUBLIC_CONVEX_URL`, tracking secret server-only). `.env.example` documents names only. CI fails if a committed `.env*` (non-example) appears (gitignore + review.)
7. **Markdown/XSS**: `rehype-sanitize` with a tight schema; no `dangerouslySetInnerHTML` anywhere else; React escaping everywhere (old PHP `htmlspecialchars` ad-hocery dies).
8. **Headers**: Next `headers()` security headers (nosniff, frame deny, referrer, permissions-policy camera=(self) for the scanner route only).
9. **Removed attack surface**: no shell, no FS editor, no raw JSON editing, no API keys in DB (J1 to J3). Media deletion requires unreferenced assets.

---

## 11. Performance plan (`next-performance` workflow)

Default posture is **diagnose, then edit** (skill rule). Standing practices from day one:

- **Budgets** (M8 audit enforces): public landing JS (initial) ≲ 150 KB gzip client JS beyond framework; LCP < 2.5 s on Moto-class emulation; CLS < 0.1. Heavy islands (scanner, twibbon, builder DnD, markdown, charts) are `next/dynamic` lazy (never on `/`.)
- **Images/fonts**: `next/image` with explicit sizes for entity media; `next/font` Inter; no webfont CSS from Google CDN at runtime (old layout preconnects die).
- **Cache Components + partial prefetching** (§6): static shell prerendered, Convex-driven holes streamed behind Suspense; per-route `export const prefetch = 'partial'` where the M2 version-verified docs support it (Context7-verified pattern).
- **Verification loop**: every milestone ends with the `next-dev-loop` ritual, `/_next/mcp` `get_compilation_issues` clean, `get_errors` empty, `agent-browser` drives the touched flow and asserts visible behaviour (react tree check for client boundaries where relevant). M8 adds `next experimental-request-insights` + bundle-optimizer audit; slow-route fixes only on measured evidence.

---

## 12. Testing & QA plan

| Layer | Tool | Must-cover cases (examples, not exhaustive) |
|---|---|---|
| Pure logic | Vitest | Registration state machine: every transition incl. illegal ones (advance from complete, save wrong step, expired mid-step), timeout math (step0=none, offline=deadline), validator parity (client zod vs server pure validator on shared fixtures), slugify, phone normalisation, CSV builder, caption templating, **locale resolution (EN→ID fallback, `LocalizedString` pick)**, message-key parity between `id.json`/`en.json` (CI check: identical key trees, `tsc` AppConfig augmentation also guards usage sites). |
| Backend | convex-test | **Authz negative cases everywhere**: visitor↔admin mutations, operator out-of-scope form, operator without `payment` action, public query leaking draft, claim-token mismatch, expired invite sign-up. **Locale cases**: slug lookup per locale, EN-missing→ID fallback, wrong-locale slug resolves to canonical locale, unpublished-in-locale draft never leaks, `preferredLocale` only writable by self. | **Engine cases**: quota boundary (N fills, N+1 refused (OCC), uniqueness per field incl). phone format variants, expiry sweep + scheduled job, assignment capacity + special-needs, AI-error → stays pending (mocked action), approve/reject audit rows, file mime/size rejection. |
| E2E | Playwright | Public: home renders events/sekbid in ID (root) and EN (`/en`); localized pathname (`/acara` ↔ `/en/events`) + wrong-locale slug redirect; hreflang tags present; blog detail markdown; event RSVP happy path. **Locale switch mid-wizard preserves entered values.** | Registration: simple form end-to-end (start→save→submit→status page→restore link in fresh context); advanced: doc upload (no-AI form) → payment offline → admin approves → completion QR visible. Admin: login OTP (test-mode code capture), create event, build form with preview, inbox filter+export download. Operator: assign staff, lookup by code, check-in reflects in stats, broadcast appears realtime in second context. |
| A11y/perf smoke | axe (Playwright) + Lighthouse CI-ish manual run at M8 | Wizard + operator focus order/labels; budgets §11. |

CI gates (`.github/workflows/ci.yml`, Node 22 + pnpm store cache): `pnpm install --frozen-lockfile` → typecheck (`tsc --noEmit`) → lint → unit+convex-test → build (with dummy Convex URL for static gen) → Playwright smoke (against `pnpm dev` + convex test deployment or `convex-test`-backed harness, exact harness VERIFY@M4; simplest robust: local `pnpm convex dev` headless is not a thing, so E2E runs against a dedicated Convex **dev deployment** with seeded test data and teardown). No gate, no merge (the old repo's build-only pipeline is upgraded, not preserved.)

---

## 13. Project hygiene (standing rules)

- **One lockfile** (`pnpm-lock.yaml`), `packageManager` pinned, Corepack. Dependabot: `npm` (grouped, weekly, ≤5 PRs) + `github-actions` (replaces old bun dependabot). Monthly: `pnpm outdated` review; upgrade = PR with tests green, never silent.
- **Env discipline**: `.env.example` is the contract; vars table in README. Convex env ≠ Next env ≠ CI secrets (documented in `docs/RUNBOOK.md`.)
- **Git/licence**: trunk-based, short branches, squash merges; conventional commits (English); `main` always deployable. `_generated/` committed. Repo `FarelRA/osis-sman1bantul-next` **public, GPL-3.0** (`LICENSE` with the official GPLv3 text fetched at M0 (never typed from memory)). No husky. CI gates suffice for this team size; fewer moving parts. (Revisit if direct pushes become a problem.)
- **Docs**: this plan, `RUNBOOK.md` (bootstrap/deploy/backup/incident), per-milestone ADR notes appended here when a §6/§8 decision changes (amend, don't fork the plan).

---

## 14. Implementation roadmap (milestones M0 to M9)

Each milestone: **exit criteria must all hold**, typecheck+lint+tests green, `next-dev-loop` runtime verification done (or explicitly waived by owner), plan amended if reality diverged. **Owner rule (DECISIONS B1): all agent work happens against the Convex *dev* deployment; every preview handed to the owner is a *prod* deploy (Convex prod + Vercel prod), starting from the first milestone with a deployable preview (M2)**, the owner tests on real devices against prod only, when the agent declares readiness (DECISIONS I).

**M0. Scaffold & hygiene spike.** pnpm via Corepack, `create-next-app@16.5.1` (TS strict, Tailwind v4, ESLint flat, src/), Convex init (`pnpm convex dev` skeleton: schema with auth tables, one probe query), shadcn init + button/card, `cacheComponents` attempt, `@/` alias, CI skeleton, `.env.example`, agent-browser install (DECISIONS.md A9) + preflight (`/_next/mcp` tools/list incl. `get_compilation_issues`, Turbopack confirmed). **i18n is scaffolded here, not bolted on later**: next-intl routing (`src/i18n/`, `messages/id.json`+`en.json` seed keys, `AppConfig` augmentation), `app/[locale]` root layout, `src/proxy.ts`. **Spikes resolving VERIFY items**: TS 6.0.3 vs eslint-config-next ✅ (pre-verified), convex/lib import from Next client build, TanStack Table v9 API skim, **next-intl `createMiddleware` ∘ ConvexAuth guard composition in one `proxy.ts`** (fallback: hand-written proxy calling both), **next-intl × Cache Components static shells for both locales**. *Exit: `/` (ID) and `/en` render via the real routing, probe query realtime-updates, CI green (incl. message-key parity check), dev-loop preflight passes.*

**M1. Identity.** Convex Auth (Email magic link via Resend), invites, roles, `preferredLocale`, proxy guards, `/[locale]/login`, `/admin/users` (invite/list/revoke/role), `authz.ts`. convex-test authz + locale-preference suite (real magic-link flow against the Resend stub). *Exit: invite→magic-link login→admin page works in both locales (**real email dispatched to ADMIN_MAIL, inbox arrival is the owner's one-glance check; if mail doesn't arrive, owner swaps `ADMIN_MAIL` in env to a confirmed `@farelra.my.id` inbox, no code change**); non-invited users stay `pending` (no privileges); negative tests green.*

**M2. Content CMS + media.** Per-locale `siteSettings`, divisions/members/programs, organizations, events, posts, twibbons (data only) with Pattern A translation tables + admin locale-tab editors, media library (upload/list/delete), admin CRUD pages (tables+nuqs), public pages for all of the above incl. localized pathnames, per-locale SEO metadata/hreflang/sitemap, slug fallback + wrong-locale redirect. *Exit: create content in admin (ID, then EN) → appears publicly in each locale; missing-EN falls back to ID (tested); draft invisible publicly; images optimised. **First prod preview (B1/Q2): deploy Convex prod + Vercel prod, attach `osis.farel.is-a.dev` (Cloudflare DNS record via CF API), hand owner the prod URL for real-device testing.***

**M3. Form builder + renderer.** Form CRUD mutations w/ invariant validation (§8.3, `LocalizedString` labels), builder UI (steps/fields, ID/EN label toggle, dnd-kit reorder + keyboard fallbacks, options editor, settings panels for doc/payment/assignment, unique/identity field pickers), live preview = real `FormRenderer`, public `/register/[slug]` shell (both locale prefixes) for simple forms. *Exit: build a 2-step form with EN labels, submit publicly in English, row lands in inbox; ID browser sees ID labels with EN-only strings falling back correctly.*

**M4. Registration engine.** Claim tokens, `saveStep`+validator+uniqueness+quota, autosave, expiry (scheduled + cron), file fields, status pages, restore tokens, completion (QR/copy-link). Full convex-test transition matrix. *Exit: resume-after-reload works; quota/uniqueness/expiry negative tests green; Playwright simple-form E2E green.*

**M5. Verification stages.** Document/payment steps in wizard, AI actions (provider/model chosen by M5 verification of current docs/pricing, env `AI_MODEL`), attempts, human queue in inbox (documents viewer, AI panel, approve/reject/edit assignment, export CSV), offline-payment deadline handling, WhatsApp/PDF links. *Exit: mocked-AI tests + one real provider smoke (owner key) pass; AI-down behaviour verified; operator payment-verify path teased in M5, full console M6.*

**M6. Operator console.** formStaff + locations admin, scanner (ZXing lazy), lookup/search, action bar, denormalised operator state, stats + broadcasts realtime, exports. Negative authz suite (scope/actions). *Exit: two-context realtime test (check-in in phone view → stats update); payment action refused without grant.*

**M7. Extras.** Twibbon studio public route, event RSVPs (admin list + public block), analytics ingest + dashboard + prune cron, contact page from settings, registration share/restore polish. *Exit: twibbon downloads a correct composite in Playwright (canvas pixel sanity); analytics counts a pageview and prunes.*

**M8. Hardening & performance.** `next-performance` diagnosis pass (request insights, bundle audit, dynamic-import fixes on evidence), Cache Components completion, Lighthouse budgets, a11y sweep, `convex-reviewer`+`convex-authz` skill audits, rate-limit tuning, error boundaries/empty states everywhere. *Exit: budgets met or waived in writing; audit findings closed or scheduled.*

**M9. Launch/cutover (final).** Prod already live on `osis.farel.is-a.dev` since M2 (Q2); this milestone is hardening sign-off, not first attachment. Remaining: first site-admin bootstrap on prod if not done at M2 (§16), real content entered via admin (brand media re-uploaded), **dual-host verification** (both `osis.farel.is-a.dev` direct and via school-domain proxy: pages, registration flow, OTP login, per-host passkey note, school proxy mechanics documented in runbook, behaviour we don't control flagged to owner), sitemap submitted for both hosts, backup schedule verified (Convex backups + restore drill per `convex-backup` pattern), runbook finalised, old PHP deployment decommission decision (keep ≥3 months per DECISIONS I6). *Exit: launch checklist (§15) signed.*

---

## 15. Launch checklist (Definition of Done for v1)

- [ ] All M0 to M8 exit criteria + CI green on the release commit
- [ ] Prod envs set (Convex prod: `AI_*` if used, `AUTH_RESEND_KEY`, tracking secret; Vercel: `NEXT_PUBLIC_CONVEX_URL` prod)
- [ ] First site admin invited & logged in; passkey enrolled; a form-admin + one operator seeded as real accounts
- [ ] Real content live (events/orgs/blog/divisions entered via admin; `INTEGRITY`: no sample seed data on prod)
- [ ] A real simple form + a real advanced form (doc+payment off-AI first) smoke-tested end-to-end on prod
- [ ] Operator dry-run on a phone (camera scan outdoors is an explicit test)
- [ ] Backups on (Convex scheduled backups) + one restore drill done into a scratch deployment
- [ ] `docs/RUNBOOK.md` reflects reality; old site still reachable for rollback until owner declares cutover done

---

## 16. Content & brand seeding (no data migration, by owner decision)

Nothing is migrated. Separately, brand assets are *reused*: logo and organisation photos from the old repo (`public/assets/images/osis*.webp`, sekbid/club/event/twibbon webps, 86 files ≈ 9.2 MB) get uploaded through the new media library during M9 content entry (a one-off script may bulk-upload into a **dev** deployment for M2 to M7 development convenience; prod entry is manual via admin, ~30 files, one sitting). `scripts/seed.ts` creates clearly-labelled **sample** divisions/events/forms for local development and test fixtures only, it must refuse to run when `CONVEX_DEPLOYMENT` looks like prod unless `--i-know-this-is-prod` is passed… simpler: seed script checks an explicit `SEED_TARGET=dev` env. Division names/themes are re-entered from the old admin's knowledge, not scraped from filenames (the filename inference in §3.2 is a hint for the humans, nothing more).

---

### Amendments log (build phase)

- **2026-12-11. Auth method:** §8.2 now specifies Convex Auth v2 `setupEmailMagicLink` (invite-gated via post-signup `claimRole`) + username-passkey. §2 table amended likewise. Passkey `rpId` is static per deployment (library constraint); prod RP = `farel.is-a.dev` (live-probed), school host uses magic link. Browser passkey ceremony: raw WebAuthn + server ceremonies verified; modal ceremony via the combined hook hangs under headless/Xvfb virtual authenticators (conditional-mediation slot) (headed hardware check remains an owner manual step (runbook).)
- **2026-12-11. AI structured output:** gateway rejects `response_format=json_schema`; production uses prompt-engineered JSON + zod parse (`scripts/ai-spike.ts` evidence).

- **2026-12-11 (evening). Auth final shape (owner-directed):** single path email+password (register with email-validation link, recovery via code link) → password step-up passkey enrolment on the same account (`convex/passkeyEnroll.ts`, username bound to email) → email+passkey login. Magic-link method removed. Headed Helium ceremony verified; headless CI skips the passkey spec.
- **2026-12-11 (evening). Legacy import:** real old-site content imported into Convex via `scripts/import-legacy.ts` (improved transform: leadership merged into core divisions, program-kerja grouped by sie, twibbon `{{key}}`→`{key}`, AI secrets stripped, stations→operator locations, rundown PDF attached); seed content purged first on dev+prod. Admin listAdmin returns-validator `_creationTime` leaks (crashed every content editor) fixed.

## 17. Risks & open decisions, see DECISIONS.md (single source, revised 2026-12-11)

**All** owner decisions, permissions, credentials, and conventions live in **`DECISIONS.md`** (items A1 to I7, each with an opinionated default and the milestone that needs it). Summary of handling:

- Owner replies `accept all defaults` (+ the genuinely-required values D1/B4/I5), or per-ID overrides. After that the agent does not ask again; missing credentials at a milestone become exact owner-run commands (secrets are **never** pasted in chat (DECISIONS.md header rule).)
- The multilingual conventions (locales, URL strategy, localized pathnames, fallback, form-label model) are items **C1 to C6** there and design §6.1 here.
- Privacy/budget defaults needing ratification: F1 (AI processing of ID/payment images, provider presented at M5 before any prod enablement), F2 (90-day purge of rejected/expired/failed registrations' files+values), G1 (provider spend caps set by owner before paid features enable).

## 18. Risks register

- **Version churn** (Next 16.x / Convex 1.51 / AI SDK 7 moving fast): mitigated by lockfile + monthly upgrade PRs + VERIFY gates; TS pin is the known live example.
- **Convex Auth OTP deliverability** (school emails → spam): Resend domain auth (decision 4) + passkey fallback enrolment.
- **AI false verdicts** on student ID/payment screenshots: human override everywhere, attempts with guided retry, `error ≠ failed`, audit trail. AI is an assistant, never the sole gate when a human queue exists…
  …except fully-auto forms the form-admin chooses to configure that way; that choice is explicit in form settings (`aiVerify` + `maxAttempts`) and visible in the inbox audit.
- **Operator-day connectivity**: venue Wi-Fi assumed; the console is realtime-responsive on 4G; no offline mode in v1 (walk-away risk accepted, revisit if dry-run fails).
- **Key-person risk** (single maintainer): runbook + plan + tests are the mitigation; everything above exists so a successor can operate it.

---

## Appendix A, Old → new status mapping

| Old | New | Meaning |
|---|---|---|
| `pending_form` | `in_progress` | Filling form steps |
| `pending_document` | `awaiting_document` | Must upload/verify ID document |
| `pending_online` | `awaiting_payment_online` | Must upload transfer proof (or awaiting human/AI verdict) |
| `pending_offline` | `awaiting_payment_offline` | Pay at location before deadline |
| `verified` | `verified` | Done (simple forms: submitted) |
| `rejected` / `failed` / `expired` | same names | Terminal states, same semantics |

## Appendix B, Old routes → new routes

| Old | New |
|---|---|
| `/`, `/about`, `/contact`, `/sekbid`, `/events`, `/event/{slug}`, `/clubs`, `/club/{slug}`, `/communities`, `/community/{slug}`, `/blogs`, `/blog/{slug}`, `/twibbon` | Localized (§6.1): ID unprefixed with ID pathnames (`/tentang`, `/kontak`, `/acara`, `/ekskul`, `/komunitas`, `/blog`…), EN under `/en/…`. **No redirects are configured from old URLs** (no data/SEO continuity requirement, owner decision); add 301s only if the owner supplies an old-domain traffic reason at M9 |
| `/form/{slug}`, `/register/{slug}`, `/{type}/{entity}/{form}` | **`/register/{formSlug}`** (canonical, one path; `/en/register/…` for EN chrome) |
| `/restore` | `/restore/{token}` |
| `/internal/bns4` | RSVP block on the event detail page (generalised) |
| `/dash/*` | `/admin/*` |
| orchestrator login/dash | `/operator`, `/operator/{formSlug}` (same Convex Auth login) |
| `/api/registration/save` | `registrations.saveStep` mutation (autosave mode) |
| `/api/events`, `/api/sekbid` (dead) | (never existed; replaced by typed queries) |

## Appendix C, Old admin pages → new admin pages

`dash/index`→`/admin`; `analytics`→`/admin/analytics`; `events/blogs/clubs/communities/about/twibbons/leadership/sekbid/program-kerja`→`/admin/content/…` (leadership+sekbid+program-kerja unified under Divisions & Members); `forms.php`+`forms/{registrations,submissions,settings,orchestrator*}`→`/admin/forms` + `/admin/forms/[id]/registrations` + staff in the form page; `files`→`/admin/media`; `console`→**deleted**; three logins→`/login` (one).

## Appendix D, Evidence log (2026-12-11)

- `npm view` for every package in §2 (versions + peers quoted there; TS 7.0.2 vs eslint-config-next `<6.1.0` conflict found this way).
- Context7: Convex (schema/indexes/search/storage/crons/pagination/`getUserIdentity`), Next.js 16 (Cache Components + `partialPrefetching: true`, per-route `prefetch='partial'`, `proxy.ts` replacing `middleware.ts`), Tailwind v4 (`@tailwindcss/postcss`, dark variant), shadcn/ui, Convex Auth (Resend OTP provider, `convexAuthNextjsMiddleware`, route matchers), Vercel AI SDK (`Output.object`, `.nullable()` rule, `createOpenAICompatible`, file/image parts), **next-intl (Next 16 `src/proxy.ts` setup, `localePrefix:'as-needed'`, `setRequestLocale` for static rendering, `generateStaticParams`, `AppConfig` TS augmentation, sitemap hreflang alternates, localized `pathnames`)** (all on 2026-12-11, next-intl 4.17.2 peers verified via npm.)
- Old-system facts: full file inventory (207 files), `index.php` route table, all `data/*.json` references grepped, controllers/repositories/state machine read entirely, admin sidebar + orchestrator action lists extracted, `wc -l` table (§3.7 J12 numbers), local tool versions (`node v26.15.0`, `bun 1.4.5`, `pnpm` absent).

## Appendix E, Glossary

- **Sekbid** (*Seksi Bidang*, the 10 student-council divisions (+ core: Ketua/Sekretaris/Bendahara).)
- **Panitia** (event committee members (form admins/operators).)
- **Nomer induk** (student ID number on the ID card.)
- **Claim token** (per-registration secret credential replacing the old cookie ID.)
- **Orchestrator** (old name) → **operator console** (new name); "orchestrator" survives only in old-code references.

---

*End of plan. Next step on owner approval: M0 scaffold. Amendments to this document require a dated note in §13 style (the plan is a living contract, not archaeology.*)
