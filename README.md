# OSIS SMAN 1 Bantul, Next

New platform for OSIS SMAN 1 Bantul (Next.js 16 + Convex + Tailwind CSS v4), built from scratch.
Licence: GPL-3.0 (see `LICENSE`).

## Documents

- `docs/IMPLEMENTATION_PLAN.md`, the full build contract (architecture, schema, milestones M0 to M9)
- `docs/DECISIONS.md` (every owner decision/credential/convention, recorded 2026-12-11)
- `docs/TESTING.md` (test categories, harnesses, coverage scope, and how to run everything)
- `docs/RUNBOOK.md` (operations: bootstrap, deploy, env, manual checks still owed)

## Development

Prereqs: Node >= 22, pnpm (Corepack). Secrets live in `.env.local` (never committed).

```bash
pnpm install
pnpm convex dev        # pushes convex/ to the dev deployment (terminal 1)
pnpm dev               # Next.js dev server (terminal 2)
```

Checks: `pnpm typecheck && pnpm lint && pnpm test && pnpm build`

## Deploy

- Dev deployment for agent work; every owner-facing preview is **prod** (Convex prod + Vercel prod).
- App domain: `osis.farel.is-a.dev` (also served via school proxy `osis.sman1bantul.sch.id`).
- Mail sends **only** from `noreply@osis.farelra.my.id` (Resend).
