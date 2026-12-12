# RUNBOOK, OSIS SMAN 1 Bantul (osis-sman1bantul-next)

## Topology

| Piece | Value |
|---|---|
| GitHub | `FarelRA/osis-sman1bantul-next` (public, GPL-3.0) |
| Frontend | Vercel project `osis-sman1bantul-next` (team/account `farellrraa`, region sin1, framework nextjs, Node 22 via `.nvmrc`) |
| App domain | `osis.farel.is-a.dev` (Cloudflare DNS CNAME to Vercel, DNS-only) |
| School domain | `osis.sman1bantul.sch.id` (school-managed; proxies/forwards to `osis.farel.is-a.dev` (school-side behaviour, not ours to configure)) |
| Convex dev | `energized-eel-526.convex.cloud` (team `farel`, project `osis-sman1bantul-next`) |
| Convex prod | `patient-crab-773.convex.cloud` |
| Mail | Resend, **only** from `noreply@osis.farelra.my.id` (send-only key; domain `osis.farelra.my.id`) |
| AI | Owner OpenAI-compatible gateway (`AI_API_URL` env), model from `AI_MODEL` env |

Secrets live in: machine `.env.local` (dev), Convex deployment envs (per deployment), Vercel project envs (every environment carries only `NEXT_PUBLIC_CONVEX_URL`, pointing at the respective Convex deployment). `.env.production` (gitignored) holds the prod Convex deploy key (`CONVEX_DEPLOY_KEY`). **Never print or commit secret values.**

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

CI (`.github/workflows/ci.yml`) runs typecheck/lint/unit/build + Playwright on every push/PR. It does **not** deploy (no deploy secrets in GitHub) (deploys are the CLI commands above; this is deliberate.)

## First-admin bootstrap (per deployment)

Auth path (single): **email + password** (register → email validation link → land on `/verify-email`), then optionally enrol a passkey at `/dashboard/security` (password step-up; sign in afterwards with email + passkey on any host).

1. Ensure Convex env `ADMIN_EMAIL` = `farel@farel.is-a.dev`, `ADMIN_NAME` set (`pnpm convex env set --prod ADMIN_EMAIL …` for prod).
2. Visit `/login` → *Register*, create the account, open the validation link from your email **in the same browser** within 10 minutes.
3. On landing, `users.claimRole` grants `site_admin` to the bootstrap email automatically. Verify at `/dashboard`.
   - Existing pre-password accounts (created in the brief magic-link era): use **Forgot password** on `/login`, the recovery link sets your first password and signs you in.
4. Invite everyone else from `/dashboard/users` (invites are claimed on their first sign-in). Pending users can be promoted manually there.

## Passkeys (all hosts, per-origin RP)

Passkeys are multi-origin: the server derives the RP ID from an exact origin allowlist (`https://osis.farel.is-a.dev` -> RP `farel.is-a.dev`, `https://osis.sman1bantul.sch.id` -> RP `sman1bantul.sch.id`, `http://localhost:3000` -> RP `localhost`; see `convex/passkeyMultiOrigin.ts`). One account can hold one passkey per origin, enrol separately on each host you sign in from (`/dashboard/security`). Sign-in only, there is no passkey registration: create the account by email+password first (the email verification link completes registration; login itself never needs a link), log in, then enrol at `/dashboard/security`. Verified: convex-test start-ceremony checks per origin (`convex/passkeyMultiOrigin.test.ts`), headed browser round trip on localhost, e2e `tests/e2e/passkey.spec.ts`. Manual check still owed: one hardware-authenticator enrol + sign-in per host on your real devices.

## Deleting users and unused files

- **Users** (`/dashboard/users`, site admins only, never your own row): revokes every session of the deleted user, deletes their verified emails and passkeys through the auth components' own `deleteUser`, removes their email preferences and their own invites, reassigns forms, media uploads, and invites they created to the acting admin, and clears them as the actor on registration audit events. Deletion goes through `convex/users.ts:deleteUser`; never bulk-delete `users` rows with imports, because that bypass skips this cleanup and orphans component data (this is how the residuals below were created).
- **Library limit, and the mandatory second half of every deletion:** `@convex-dev/auth` 2.1.0 (latest published; upstream main is the same) exposes no delete for the password component or for the core `createdUserIds` registry (passwords can only be set and verified; `createdUserIds` can only be recorded; app code cannot reach component tables at all). A dashboard deletion therefore leaves that user's password hash and registry row behind. Every deletion must be finished with the purge procedure below, which rewrites both tables keeping only rows whose `userId` still exists in `users` (add `--prod` for prod). The deployment is only clean once both halves ran. The unmounted `authUsername` component is purged the same way (empty replace; username sign-in no longer exists).

```bash
# 1. Live user ids, one per line:
pnpm convex data users --format jsonArray   # keep the _id values
# 2. Export each component table, delete rows whose userId is not live,
#    then import the filtered file back:
pnpm convex import --component authPassword --table passwords --replace --yes filtered.json
pnpm convex import --component auth --table createdUserIds --replace --yes filtered.json
# (an empty filtered file is correct when no live user has a row)
```
- **Unused files** (`/dashboard/media`): the sweep button previews and then deletes stored blobs that no app row references and that are at least one hour old. The grace hour guarantees a fresh upload (registered or attached by the same user action seconds later) can never be swept mid-flow. Replacing a registration file field, document, or payment proof deletes the previous blob in the same mutation, and deleting a registration from the dashboard removes all of its blobs.

## Content on a fresh deployment

No seeding or import code ships in the repo. After first-admin bootstrap (above), create content through the admin UI. The dev deployment currently carries the one-time legacy import plus the `pendaftaran-sintesa-2026` fixture form the wizard e2e spec runs against.

There is **no repeatable data migration** from the old PHP site by design.

## Auth emails (personalized, React Email)

All auth mail (verification, password recovery, password-changed notice) is sent through the branded wrapper in `convex/email.ts`, which re-renders the library's text templates from React Email + Tailwind templates in `src/lib/email-templates/` (generated to static HTML/text at build time by `pnpm emails:generate`, which also runs inside `pnpm build`; output committed as `convex/emailTemplates.generated.ts` (regenerate after editing templates, never hand-edit).)

Personalization is captured client-side at register/login/recovery submit (`rememberEmailPreferences`: locale, theme, visited origin) and synced while signed in (`EmailPrefsSync`); resolution order at send time: profile `preferredLocale` -> captured prefs -> defaults (id / light / canonical link host). Links are rewritten to the captured origin (allowlisted hosts only). A stored "system" theme renders light.

## Backups & recovery

- Convex automated backups: enable/verify in dashboard → Settings → Backups (prod). Drill: restore into a scratch deployment, spot-check tables before trusting it.
- Vercel: previous deployments remain available for instant rollback (dashboard → Deployments → Promote previous). Convex code rollback: `pnpm convex deploy` from the previous git commit (checkout in a worktree, deploy, return).
- Schema changes are additive-only at launch; never drop a table/field in a rollback.

## Incident basics

- Site down: check `vercel ls`, dashboard deployment health; rollback per above.
- Convex errors: `pnpm convex logs` (dev) / dashboard Logs for prod; `convex insights` via MCP skill if available.
- Mail not arriving: Resend dashboard → Emails (key is send-only; check domain `osis.farelra.my.id` status there). Verification and recovery links only work in the browser that requested them.
- School domain misbehaving while `osis.farel.is-a.dev` works: it's the school proxy, escalate to school IT with this runbook; nothing to fix on our side (app derives URLs per-request).
- AI verification errors: registrations with `status='error'` AI rows fall into the human queue automatically; check gateway status/model envs (`AI_*`) only if errors spike.

## Retention (automated crons)

- Registration expiry: per-registration scheduled timer + hourly sweep.
- Terminal registrations (rejected/expired/failed): files + field values purged after 90 days (cron).
- Pageviews: pruned after 180 days (cron). No IP/UA is ever stored.

## Operator console (/dashboard, no /operator route)

- Entry points: form row "Operator console" button, registrations inbox header, or operator home cards. Pages: `/dashboard/forms/[formId]/operator` (stats, occupancy, activity feed, broadcasts, exports, desk CSV), `/operator/scan` (duty station, camera QR, photo QR, AI OCR photo, code/manual lookup, check-in/merch/payment/location actions), `/operator/accounts` (stations, staff assignments, operator invites).
- Roles: `operator` users act only through active `formStaff` rows (permission `operator` = allowed actions/stations only; `lead` = any action on that form plus console management). Site/form admins are implicitly lead. Account management (staff rows, operator invites) requires site/form admin or the form lead. Participant values (including phone/student number) are visible to any form staff, matching the old scanner; only the payment-proof image is gated by the payment action.
- Operator invites carry their assignment in the invite row; `claimRole` creates the staff row on acceptance. Invite emails are sent by the scheduled branded invite mailer. Per-form operator invites (with assignment) are created on the Team page (`/dashboard/forms/[formId]/operator/accounts`); the Users page creates only site/form-admin invites. Pending operator invites can be resent or revoked from the Team page, and existing operators can accept an additional form assignment invite.
- Deleting a user also deletes their `formStaff` rows; `operatorEvents` audit history is kept.
- Prod core team photos for sekretaris/bendahara divisions: upload `sekretaris_team.webp` / `bendahara_team.webp` (old repo `public/assets/images/sekbid/inti/...`) via `/dashboard/media`, then in the Divisions editor use "Choose from library" on the team photo field to select the uploaded file (no re-upload needed). Dev already has them assigned.
