# RUNBOOK — OSIS SMAN 1 Bantul (osis-sman1bantul-next)

## Topology

| Piece | Value |
|---|---|
| GitHub | `FarelRA/osis-sman1bantul-next` (public, GPL-3.0) |
| Frontend | Vercel project `osis-sman1bantul-next` (team/account `farellrraa`, region sin1, framework nextjs, Node 22 via `.nvmrc`) |
| App domain | `osis.farel.is-a.dev` (Cloudflare DNS CNAME → Vercel, DNS-only). `www.farel.is-a.dev` → 307 redirect to apex |
| School domain | `osis.sman1bantul.sch.id` (school-managed; proxies/forwards to `osis.farel.is-a.dev` — school-side behaviour, not ours to configure) |
| Convex dev | `energized-eel-526.convex.cloud` (team `farel`, project `osis-sman1bantul-next`) |
| Convex prod | `patient-crab-773.convex.cloud` |
| Mail | Resend, **only** from `noreply@osis.farelra.my.id` (send-only key; domain `osis.farelra.my.id`) |
| AI | Owner OpenAI-compatible gateway (`AI_API_URL` env), model from `AI_MODEL` env |

Secrets live in: machine `.env.local` (dev), Convex deployment envs (per deployment), Vercel project envs (production: `NEXT_PUBLIC_CONVEX_URL`, `NEXT_PUBLIC_CONVEX_SITE_URL`, `TRACKING_SECRET`). `.env.production` (gitignored) holds the prod Convex deploy key (`CONVEX_DEPLOY_KEY`). **Never print or commit secret values.**

## Day-to-day deploy

```bash
pnpm install
pnpm typecheck && pnpm lint && pnpm test
pnpm convex dev --once            # push backend to DEV deployment (agent work)
# prod backend:
set -a; source .env.production; set +a   # exposes CONVEX_DEPLOY_KEY
pnpm convex deploy                # pushes to PROD deployment (patient-crab-773)
pnpm dlx vercel@latest --prod     # build + deploy frontend to prod
```

CI (`.github/workflows/ci.yml`) runs typecheck/lint/unit/build + Playwright on every push/PR. It does **not** deploy (no deploy secrets in GitHub) — deploys are the CLI commands above; this is deliberate.

## First-admin bootstrap (per deployment)

Auth path (single): **email + password** (register → email validation link → land on `/sign-in-with-link`), then optionally enrol a passkey at `/dashboard/security` (password step-up; sign in afterwards with email + passkey on any host).

1. Ensure Convex env `ADMIN_EMAIL` = `farel@farel.is-a.dev`, `ADMIN_NAME` set (`pnpm convex env set --prod ADMIN_EMAIL …` for prod).
2. Visit `/login` → *Register*, create the account, open the validation link from your email **in the same browser** within 10 minutes.
3. On landing, `users.claimRole` grants `site_admin` to the bootstrap email automatically. Verify at `/dashboard`.
   - Existing pre-password accounts (created in the brief magic-link era): use **Forgot password** on `/login` — the recovery link sets your first password and signs you in.
4. Invite everyone else from `/dashboard/users` (invites are claimed on their first sign-in). Pending users can be promoted manually there.
5. `Legacy import` is the content-import service profile (`site_admin`, no login) — demote it to `pending` once imports are done with.

## Passkeys (all hosts, per-origin RP)

Passkeys are multi-origin: the server derives the RP ID from an exact origin allowlist (`https://osis.farel.is-a.dev` + www -> RP `farel.is-a.dev`, `https://osis.sman1bantul.sch.id` -> RP `sman1bantul.sch.id`, `http://localhost:3000` -> RP `localhost`; see `convex/passkeyMultiOrigin.ts`). One account can hold one passkey per origin — enrol separately on each host you sign in from (`/dashboard/security`). Sign-in only — there is no passkey registration: create the account by email+password first (the email verification link completes registration; login itself never needs a link), log in, then enrol at `/dashboard/security`. Verified: convex-test start-ceremony checks per origin (`convex/passkeyMultiOrigin.test.ts`), headed browser round trip on localhost, e2e `tests/e2e/passkey.spec.ts`. Manual check still owed: one hardware-authenticator enrol + sign-in per host on your real devices.

## Content seeding (fresh deployment)

```bash
pnpm convex run content/seed:seedDev          # sample site/divisions/events/orgs/posts (idempotent guard: refuses if posts exist)
pnpm convex run content/seed:seedSimpleForm   # demo registration form pendaftaran-sintesa-2026
pnpm convex run --prod content/seed:seedDev   # same on prod
```

Sample content is replaced through the admin UI; there is **no data migration** from the old PHP site by design.

## Auth emails (personalized, React Email)

All auth mail (verification, password recovery, password-changed notice) is sent through the branded wrapper in `convex/email.ts`, which re-renders the library's text templates from React Email + Tailwind templates in `src/lib/email-templates/` (generated to static HTML/text at build time by `pnpm emails:generate`, which also runs inside `pnpm build`; output committed as `convex/emailTemplates.generated.ts` — regenerate after editing templates, never hand-edit).

Personalization is captured client-side at register/login/recovery submit (`rememberEmailPreferences`: locale, theme, visited origin) and synced while signed in (`EmailPrefsSync`); resolution order at send time: profile `preferredLocale` -> captured prefs -> defaults (id / light / canonical link host). Links are rewritten to the captured origin (allowlisted hosts only). A stored "system" theme renders light.

## Backups & recovery

- Convex automated backups: enable/verify in dashboard → Settings → Backups (prod). Drill: restore into a scratch deployment, spot-check tables before trusting it.
- Vercel: previous deployments remain available for instant rollback (dashboard → Deployments → Promote previous). Convex code rollback: `pnpm convex deploy` from the previous git commit (checkout in a worktree, deploy, return).
- Schema changes are additive-only at launch; never drop a table/field in a rollback.

## Incident basics

- Site down: check `vercel ls`, dashboard deployment health; rollback per above.
- Convex errors: `pnpm convex logs` (dev) / dashboard Logs for prod; `convex insights` via MCP skill if available.
- Mail not arriving: Resend dashboard → Emails (key is send-only; check domain `osis.farelra.my.id` status there). OTP link only works in the browser that requested it.
- School domain misbehaving while `osis.farel.is-a.dev` works: it's the school proxy — escalate to school IT with this runbook; nothing to fix on our side (app derives URLs per-request).
- AI verification errors: registrations with `status='error'` AI rows fall into the human queue automatically; check gateway status/model envs (`AI_*`) only if errors spike.

## Retention (automated crons)

- Registration expiry: per-registration scheduled timer + hourly sweep.
- Terminal registrations (rejected/expired/failed): files + field values purged after 90 days (cron).
- Pageviews: pruned after 180 days (cron). No IP/UA is ever stored.
