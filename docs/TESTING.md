# Testing

Comprehensive test suite for the OSIS SMAN 1 Bantul platform, built
category by category. Current state: **89 Vitest files / 879 tests** plus
**22 Playwright E2E tests**, all passing in CI together with typecheck,
lint, and the production build.

## How to run

```bash
pnpm test              # unit + component + convex-test suites (Vitest, node + happy-dom)
pnpm test:coverage     # same, with v8 coverage and threshold gates (what CI runs)
pnpm test:e2e          # Playwright against the dev deployment (Helium locally, Chromium in CI)
pnpm typecheck && pnpm lint && pnpm build   # the remaining gates
```

Local E2E uses the system Helium browser when present
(`/usr/bin/helium-browser`, see `playwright.config.ts`); CI installs
Playwright Chromium. E2E is intentionally non-hermetic: it runs against
the shared Convex dev deployment with the legacy-import content and the
`pendaftaran-sintesa-2026` fixture form. Wizard E2E writes real
registrations there; purge them after manual headed runs with empty
imports into `registrations`, `registrationValues`,
`registrationEvents`, `aiVerifications`, and `emailPreferences`.

## Categories and where they live

### Unit tests (pure logic, no I/O)

- `convex/lib/*.test.ts`: registration state machine (stage/timeout/
  status/quota matrix), claim tokens (format, SHA-256 at rest, requireClaim
  via convex-test), content helpers (slugify, resolveLocalized, uniqueSlug
  including collision suffixing past 50), locale fallback, assignment
  capacity and special-needs rules, audit events, rate-limit buckets and
  clientKey fallback, storage metadata fallback, authz guard matrix via
  real signed-in sessions, and the full form-validation matrix (every
  field type, required/partial modes, calendar-date strictness,
  definition validation).
- `convex/lib/formValidation.test.ts` plus `src/lib/formValidation.test.ts`
  keep the canonical server validator covered from both sides.
- `src/lib/*.test.ts`, `src/i18n/*.test.ts`, `src/app/robots.test.ts`:
  Intl formatting (Asia/Jakarta boundaries, IDR), request-origin derivation
  (dual-host, forwarded headers), server fetch ordering, serverAuth and
  convexAuth wiring (sign-in allowlist by function name), routing config
  (localized pathnames, toLocale/isLocale), request config locale fallback,
  cn() smoke.
- `src/features/auth/passkeyCeremonies.test.ts`: base64url round-trips
  (including the 0x8000 chunk boundary), WebAuthn wire shaping, userHandle
  optionality, cancellation classification.
- `src/features/forms/schema.test.ts`: the client zod builder per field
  type, including missing-optional parity with the server validator and
  client/server accept-reject parity fixtures.
- `src/forms` pure helpers are tested via the FormsDashboard suite
  (`slugKeyFromLabel`, `toLocalInput`, and the extracted pure
  `applyDragEnd` reorder logic).
- `src/proxy.test.ts`: the full proxy decision matrix (client-redirect
  conversion, RSC passthrough, cookie preservation, auth guard boundaries,
  trailing-slash normalization) driven through the real handler with the
  intl middleware and auth redirect mocked at the module boundary.
- `src/lib/email-templates/emailTemplates.test.tsx`: `themed()` matrix,
  subject records, and rendered HTML for all three email kinds in both
  locales and themes (link occurrence count, TTL substitution, logo,
  footer copy).
- `src/app/sitemap.test.ts`: static entries for both hosts and locales
  with alternates, entity entries on the canonical host only, single-pass
  query behavior, and failure fallback.

### Integration tests (convex-test, real components in memory)

convex-test runs the real Convex functions with the real auth, email,
 password, passkey, Resend-stub, and rate-limiter components. Shared
 harness: `src/test/convexAuthHarness.ts` (`setupAuthTest`, `signInAs`,
 `signInAsRole`). The argon2id WASM is stubbed for tests only
 (`src/test/passwordHashStub.ts`, aliased in `vitest.config.ts`).

- Auth and roles (`convex/users.test.ts`, `convex/usersAdmin.test.ts`):
  register/verify/login happy path, ADMIN_EMAIL bootstrap, invite claim
  (including expired-invite skipping), self-demote refusal, invite
  pruning, internal createUser/onSignIn callbacks, and deleteUser
  (site-admin gating, self-delete refusal, session revocation, component
  and preference cleanup, creator reassignment).
- Passkeys (`convex/passkeyMultiOrigin.test.ts`,
  `convex/passkeyEnroll.test.ts`): per-origin RP derivation, unknown-email
  rejection without ceremony creation, enrolment password step-up (wrong
  password refused), per-origin start ceremonies, bogus finish responses
  returning error results, list/remove behavior.
- Email personalization (`convex/email.test.ts`,
  `convex/emailSend.test.ts`): classification by subject and link text,
  TTL extraction/localization, prefs capture and update, origin rewriting
  restricted to the allowlist, branded send end to end through the Resend
  stub (profile locale wins, dark theme and school origin applied).
- Forms (`convex/forms/forms.test.ts`): admin authz negatives, definition
  validation, slug clash, public projection stripping admin settings
  (AI flags, attempt caps, unique/identity keys), closed reasons
  (paused/window/full, quota 0 = unlimited).
- Content modules (`convex/content/*.test.ts`): Pattern A
  public/admin surfaces for site, events (ordering, RSVP rules and guest
  clamping), posts (draft/future invisibility, search), organizations
  (kind enforcement, locale fallback), divisions/members/programs, and
  twibbons. Drafts never leak publicly; absent-translation deletion and
  duplicate-locale rejection are asserted per module.
- Media (`convex/media.test.ts`): site-admin gating, registration,
  case-insensitive search, delete cascade, and the unused-storage sweep
  (referenced-set computation across every table, one-hour grace period
  tested with fake timers anchored at real now because convex-test
  clamps `_creationTime` monotonically). Mime/size rejection cannot be
  triggered under convex-test because `storageGetMetadata` falls back to
  jpeg/0 there (see `convex/lib/storage.ts`); that path is exercised
  against the real deployment.
- Analytics (`convex/analytics.test.ts`): sanitization (query stripping,
  referrer host only, UTM slicing), excluded prefixes with segment
  boundaries, dashboard stats aggregation, 180-day prune and 90-day
  terminal purge windows.
- Registrations engine (`convex/registrations.test.ts`,
  `convex/registrations/publicExpanded.test.ts`,
  `convex/registrations/dashboard.test.ts`,
  `convex/registrations/internal.test.ts`): claim-token guard on every
  public mutation, stage mismatches, terminal-closed saves, uniqueness
  (including freed-after-rejection and autosave skipping), quota and
  window gating, document/payment stage branches (method re-choice,
  offline deadline expiry, proof-before-method refusal), restore-token
  rotation, single-use, expiry, and the five-active-token cap, dashboard
  search pagination and phone-prefix matching, detail resolution,
  approve/reject (verified can be rejected), assignment set/clear,
  delete cascade with site-admin-only gating, CSV export shape, AI result
  application (pass advances and reschedules expiry, fail consumes
  attempts, cap fails the registration, provider errors degrade to the
  human queue and consume nothing), scheduled expiry and the cron sweep
  (including the no-deadline null-index case).
- Operator console (`convex/operator.test.ts`, `convex/operator/ocr.test.ts`):
  invite-with-assignment claiming into formStaff, allowed-action and
  station gating, check-in/merch idempotency, payment verify/deny
  (proof blob deleted, status stays awaiting, note recorded), location
  enter/exit logging, lead-only broadcasts/locations/desk imports,
  staff promotion/demotion, inactive staff refusal, stats and exports,
  and the AI OCR lookup action (SDK mocked at the module boundary,
  photo blob deleted on success and failure, non-staff refused).
- AI verification actions (`convex/ai/verify.test.ts`): the SDK is mocked
  at the `ai` module boundary. Structured-parse edge cases (fences, prose,
  nested braces, malformed JSON), env-config failures, scored pass/fail
  mapping with rounded confidence, gateway errors recording error rows
  without failing the student, missing document/fee/fetch failures, and
  per-registration rate limiting.

### Component tests (Testing Library + happy-dom)

Per-file `// @vitest-environment happy-dom` keeps the global node
environment for convex-test untouched. Convex hooks are mocked by
function-reference name (`getFunctionName` dispatch in an async
`vi.mock("convex/react")` factory), Radix Select is replaced by a native
select double (`src/test/selectMock.tsx`), and next-intl runs with the
real message catalogs so assertions use real copy.

Covered components: LoginForm (error mapping, prefs capture ordering,
register/forgot flows, pending state), PasskeyLogin (happy path through
the mocked ceremonies, unsupported browser, cancellation silence),
EmailPrefsSync (dedupe key, theme/locale normalization, failure retry),
VerificationLink and ResetPassword (every error code, claim-once
semantics), SecuritySettings (enrolment option shaping, toasts, remove
flow), FormRenderer (every field type, server errors with ARIA wiring,
file sentinel flow, autosave change events), Wizard (closed reasons,
claim bootstrap and retry, stored-claim reuse, stage routing, form
submit/autosave debounce, document and payment stages, completion and
restore links, terminal cards), StatusCheck, Restore, RsvpForm (guest
clamping, generic error copy), BlogList, Countdown (fake-timer ticking),
Markdown (sanitization), DivisionTabs, LanguageSwitcher (full path
matrix, cookie, query/hash preservation), SiteHeader, PageViewTracker
(UTM extraction, dedupe, swallow failures), and the dashboard editors
(Blog, Events, Organizations, Divisions, Twibbons, Site, Users, Media,
Analytics, Registrations, Forms builder, DashboardHome, DashboardShell
role visibility, fields primitives, useMediaUpload hook and
ImageUploadField). TwibbonStudio covers caption substitution, clipboard
copy/reset timing, and the compose flow with mocked canvas/Image/Cropper.

### Contract tests

Public projection shapes are asserted in the forms/content suites
(stripped fields absent, localized strings, resolver fields). API error
codes are asserted where the backend uses ConvexError codes
(FORBIDDEN, UNAUTHORIZED_CLAIM, VALIDATION with fieldErrors,
FORM_CLOSED, INVALID_ORIGIN, WRONG_PASSWORD).

### E2E tests (Playwright)

- `tests/e2e/public.spec.ts`: home in both locales, metadata/hreflang/OG
  and WebP icon assertions, events list/detail with countdown, council,
  strict blog detail, Indonesian pathnames, localized 404 catch-all,
  dashboard guard in both locales and nested paths, language switching,
  and a mobile-viewport menu journey.
- `tests/e2e/wizard.spec.ts`: full simple-form completion plus status
  page resolution, unknown-code handling, reopening the wizard URL
  preserving autosaved values, and restore-link recovery in a fresh
  browser context.
- `tests/e2e/passkey.spec.ts`: unknown-email passkey sign-in stays on
  login with an error (enrol-only contract).
- `tests/e2e/a11y.spec.ts`: axe scans (WCAG 2.1 A/AA, color-contrast
  disabled because hero text sits over photography) on home EN/ID, login,
  events, wizard step 1, and blog detail; critical/serious violations
  fail the suite.

### Security-focused coverage

Negative authz is asserted throughout: anonymous and pending users on
every admin surface, form_admin refused from site-admin operations,
cross-user isolation (locale prefs, passkey list/remove), claim-token
mismatch on every public registration mutation, draft/future content
invisibility, slug and invite collisions, restore-token single-use and
rotation, and the passkey enrolment step-up. Email origin rewriting is
asserted to never leave the allowlist.

### Accessibility coverage

Component tests assert accessible names, label associations, and ARIA
error wiring (`aria-invalid`/`aria-describedby` on form fields, distinct
confirm-dialog action names, labeled icon buttons). The axe E2E spec
covers the public journeys. The language switcher label-in-name
violation found by axe (WCAG 2.5.3) is fixed and regression-tested.

### Performance coverage

Performance is treated as a correctness-adjacent gate in this suite:
- Indexed access is asserted indirectly through behavior at boundaries
  (take caps, search prefixes); known full-scan patterns were replaced
  (restore-token lookups now use the new `by_registration` index).
- The proxy trailing-slash handling and Set-Cookie handling were fixed
  after measurements in tests showed duplicated cookies and a no-op
  strip; regression tests pin both.
- E2E runs serially against the shared dev deployment by design
  (shared state); CI retries twice in the e2e job only.
- Bundle behavior is not asserted here; check `pnpm build` output sizes
  when touching client dependencies (see the next-bundle-optimizer
  skill). Heavy client work already stays lazy (image compression,
  TwibbonStudio) and those paths are mock-asserted.

### Manual / exploratory (not automated)

Still owed on real devices (see docs/RUNBOOK.md): one hardware
authenticator enrol + sign-in per host, and one real document/payment
registration to exercise the payment AI verdict end to end. Authenticated
dashboard E2E is not automated because it needs a seeded account on the
shared dev deployment and a mailbox; the same flows are covered by
convex-test and component tests with mocked transports.

## Coverage numbers and scope

Measured 2026-12-12 with `pnpm test:coverage` (v8):

- All included files: **83.5% statements / 85.6% lines / 77.9% functions /
  74.2% branches** (measured after the 2026-12-12 reaudit hardening round:
  upload intents, AI verdict binding, operator guards, inbox/RSVP/staff
  editors; thresholds recalibrated a few points below these values).
- Excluding async React Server Component pages under `src/app` (covered
  by Playwright E2E instead, per the Next.js testing guide: Vitest does
  not support async Server Components) and the deploy-time Convex config
  files (`convex.config.ts`, `crons.ts`, validated by `convex deploy`
  and typecheck): **92.8% lines**.
- Convex backend alone: **96.8% lines**; `convex/lib` 99.2%; auth
  features 99.6%; proxy 100%; src/lib 100%.

Thresholds in `vitest.config.ts` sit a few points below the measured
values (global 82 statements / 84 lines / 76 functions / 72 branches;
`convex/**` 90/95/90/80; `src/lib/**` 90/90) so CI fails on regressions
without flaking on the excluded server pages. `src/components/ui/**`
(shadcn vendor wrappers) and generated files are excluded from coverage
by config; the generated email templates are guarded by the CI
generation-freshness check instead.

Known library limits (not testable because no API exists):
`@convex-dev/auth` 2.1.0 cannot delete a password row or a
`createdUserIds` registry row, so `deleteUser` tests assert the reachable
cleanup (sessions revoked, verified email and passkeys gone); removing
the remaining two rows is the documented CLI purge that finishes every
deletion, see docs/RUNBOOK.md.

Known intentionally-uncovered areas: `src/app` async pages (E2E-covered),
the dnd-kit pointer drag itself (the pure reorder logic is extracted as
`applyDragEnd` and unit-tested; pointer simulation in jsdom was judged
worse ROI than the extraction), and canvas pixel output in TwibbonStudio
(draw calls are asserted with mocks; real composition is verified
in-browser via E2E/manual).

## Conventions for new tests

- No em/en dash characters (U+2014/U+2013) anywhere in test names,
  fixtures, comments, or asserted copy; rewrite the sentence instead.
- No `www.` hosts in fixtures; use the three allowlisted origins.
- WebP-first fixtures for image uploads where the mime matters.
- Auth flows go through the single happy path (email+password register
  with verification, then passkey enrolment); negatives assert refusal
  everywhere else.
- Convex suites reuse `src/test/convexAuthHarness.ts`; component suites
  mock Convex by function name and Radix Select via
  `src/test/selectMock.tsx`. Do not copy per-file setup boilerplate.
- Client/server validation changes must land in both validators with
  parity cases in `src/features/forms/schema.test.ts`.
- Bug fixes land test-first: a failing test that characterizes the bug,
  then the fix, then green. Bugs found this way are listed in the commit
  history (search commit messages for `fix(`).
