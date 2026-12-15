# Testing

Three layers run in CI: Vitest unit and integration tests against a real PostgreSQL database, and a Playwright browser suite (desktop and mobile) that also runs axe-core accessibility scans. Delivery status is described in [README](../README.md).

## Test pyramid

| Layer       | Current implementation                        | Scope                                                                                                               |
| ----------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Unit        | Vitest, Node environment                      | Password/crypto, policy/schemas, content validation, config, mail escaping, badge SVG                               |
| Integration | Vitest + real PostgreSQL + Fastify `inject`   | Auth, CSRF, access control, content/admin, learning, assessments, badges, certificates, mail outbox, Stripe webhook |
| Browser E2E | Playwright + axe-core, built app on port 3100 | Public pages, auth flows, enrolment/lessons/quiz, dashboard, admin screens, accessibility, mobile viewport          |

Current counts: 18 unit, 24 auth, 18 catalog/learning, 14 admin, and 9 security tests (83 total), plus 29 Playwright tests across the desktop and mobile projects.

Vitest does not use a mock database. Integration tests create a real PostgreSQL schema and application instance. Fastify injection exercises the HTTP request lifecycle without opening a listening socket or starting the outbox timer. Tests flush the worker explicitly.

## Existing test files

| File                             | Main coverage                                                                                                                                                                    |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/unit.test.ts`             | scrypt, random tokens/comparison, password/schema/config rules, templates, SVG escaping                                                                                          |
| `tests/auth.test.ts`             | Registration, cookies, CSRF/Origin, verification/reset/invites, lockout, roles, profile/session/data rights, health/hooks                                                        |
| `tests/catalog-learning.test.ts` | Catalog/access, enrolment, progress, quiz scoring/attempt limits, projects/feedback, certificates/PDF/JWS, revocation/deletion, xAPI                                             |
| `tests/admin.test.ts`            | Stats/audit, content CRUD/import/export/review, manual badges, applications/outbox/CSV, Stripe event handling                                                                    |
| `tests/security.test.ts`         | Production headers/cookies/hooks, route rate limiting, SPA/assets/cache, path traversal, API 404                                                                                 |
| `tests/monetization.test.ts`     | Pro checkout/webhook routing, cohorts, employer invoices/placements, USDT orders/confirmations (incl. amount rounding), staff MFA, AI coach quota, internship pack letter gating |

`tests/helpers.ts` is the harness; `tests/fixtures/program.yaml` is a small three-level program (seven lessons, three questions per quiz/exam). It is not a replacement for production-curriculum validation.

## Run tests locally

```bash
npm run local:db
DATABASE_URL=postgres://isa:isa@localhost:5432/isa_test npm test
npm test -- tests/auth.test.ts
npx vitest run tests/catalog-learning.test.ts -t 'certificates'
npm run test:watch
npm run test:coverage
```

The supplied URL is the harness default. `TEST_DATABASE_URL` overrides it; if your database URL is different, set that variable rather than relying only on `DATABASE_URL`:

```bash
TEST_DATABASE_URL=postgres://user:password@localhost:5432/isa_test npm test
```

Requirements: PostgreSQL running, Node 22, migrations files present. The role needs permission to create/drop tables in the test database. Each integration file calls `setupHarness()`, which drops/recreates `public`, migrates, builds Fastify with no web assets, and initialises the credential signer.

This setup is destructive. Use only a disposable database. Production guardrails on `db:reset` do not replace choosing the right test URL. Do not run tests with the production database URL or production signing keys.

Vitest is configured for Node, 30-second test/hook timeouts, forked workers, and `fileParallelism:false` because test files share/recreate the database. Running several files concurrently manually can cause destructive-schema conflicts.

Pure unit tests do not need PostgreSQL, but `npm test` runs the complete suite and therefore needs it. V8 coverage includes `src/server/**/*.ts` and `src/shared/**/*.ts`, excluding `index.ts` and `modules/test.ts`. There is no configured coverage threshold.

## Test harness and hooks

The harness uses memory mail, a development/test app secret, `APP_ORIGIN=http://localhost:5173`, disabled rate limits, and `TEST_HOOKS_TOKEN=test-hooks-token`. Use a separate harness with `RATE_LIMIT_DISABLED: 'false'` when testing rate limits. Test-hook registration requires both that token and non-production environment.

```ts
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  api,
  enroll,
  registerVerified,
  seedSampleProgram,
  setupHarness,
  teardownHarness,
  type Harness,
  type Authed,
} from './helpers';

let h: Harness;
let learner: Authed;

beforeAll(async () => {
  h = await setupHarness();
  await seedSampleProgram(h);
  learner = await registerVerified(h, 'new-learner@example.com');
});
afterAll(async () => teardownHarness(h));

it('requires enrolment before progress is saved', async () => {
  const lesson = (await h.db.one<{ id: string }>('SELECT id FROM lessons ORDER BY id LIMIT 1'))!;
  const before = await api(h, learner, 'POST', `/api/v1/lessons/${lesson.id}/complete`, {});
  expect(before.statusCode).toBe(403);
  await enroll(h, learner);
  const after = await api(h, learner, 'POST', `/api/v1/lessons/${lesson.id}/complete`, {});
  expect(after.statusCode).toBe(200);
});
```

`api(harness, auth, method, url, payload, extraHeaders)` includes Origin and, when auth is supplied, cookie/CSRF. `createStaff(h,'instructor'|'admin'|'owner')` verifies a user and updates its role in the test DB. Helpers `lastMailToken`, `completeAll`, `correctAnswers`, and `examIdForLevel` retrieve disposable test data or send synthetic learning requests.

Hook routes require `x-test-token`; they read/flush memory mail. They are never registered in production, and production configuration rejects a test-hook token. Reading a raw verification token is a test-only convenience; never log/commit real account tokens.

## Write a new test

1. Choose the smallest layer. Test pure logic without PostgreSQL; use the harness for validation/access/auth/side effects.
2. Put a new Vitest file in `tests/<area>.test.ts`, using beforeAll/afterAll lifecycle and unique synthetic email addresses.
3. Seed the fixture or create only the records needed. Prefer API setup helpers to direct DB writes; direct writes must use parameterized SQL.
4. Assert status, error envelope, DTO fields, and durable side effects. Include unauthenticated, wrong-role, unverified, non-enrolled, and missing-resource cases where relevant.
5. Test invalid input and limits explicitly. A valid happy path alone does not prove access control or failure handling.
6. Run the single file first, then the full suite and quality/build checks. Keep test files independent and clean up through harness shutdown.

For new content, add schema tests for wrong level order/count, duplicate slugs, invalid correct-answer combinations, and short content. For new endpoints, cover 401/403/404/validation, CSRF/cookie mutations, owner/last-owner constraints, and data isolation. Test worker failures with a disposable injected driver and assert pending/retry/failed transitions.

For payments, use synthetic payloads and `stripe.webhooks.generateTestHeaderString` with the test signing secret. Existing tests prove signature rejection and signed completed-event enrolment/deduplication; they do not create real Checkout sessions. Browser checkout and webhook retry/replay recovery still need coverage.

Do not use real provider keys, real applicant data, production sessions, or secrets in test fixtures. Mock external mail/Stripe calls rather than sending messages or charging money. A production smoke test is separate and described in [Operations](OPERATIONS.md).

## Browser end-to-end suite

Playwright runs the compiled app (`npm run build`) as a single process serving the API and the built React client on port 3100.

| File                   | Coverage                                                                                                                          |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `e2e/smoke.spec.ts`    | Home, catalog, program page, internships, not-found page, credential verification/issuer, legal pages; axe-core scans (@mobile)   |
| `e2e/auth.spec.ts`     | Register and verify by e-mail, sign in/out, wrong password, validation errors, password reset, protected redirects, admin lockout |
| `e2e/learning.spec.ts` | Enrol, open and complete a lesson, module quiz scoring with explanations, learner dashboard sections (@mobile)                    |
| `e2e/admin.spec.ts`    | Owner overview, editor, users, badges, outbox, audit, applications screens, program editor                                        |
| `e2e/helpers.ts`       | `login`, `registerAndVerify`, `signOut`, `lastMailToken` (test hook), `expectNoConsoleErrors`                                     |

Tests marked `@mobile` also run in the `mobile-chromium` project (Pixel 7). Every test fails on any browser console error via `expectNoConsoleErrors`.

```bash
npm run build
npx playwright install chromium
npm run test:e2e                 # starts scripts/e2e-server.sh automatically
npx playwright test e2e/auth.spec.ts -g 'password reset'
npx playwright test --project=mobile-chromium
npx playwright show-report
```

With a server already running, set `E2E_BASE_URL` to skip the webServer fixture (the fixture resets the database, so do not reuse a server you want to keep).

### E2E server and database

`scripts/e2e-server.sh` (also `npm run e2e:server`) prepares a disposable environment and then execs `node dist/server/index.js`:

1. Creates the database `isa_e2e` (override with `E2E_DATABASE_URL`) if it is missing.
2. Runs `npm run db:reset`, seeds published programs, special badges and internships, seeds the demo learner (`learner@example.com` / `Learner-demo-2026!`), and creates owner `admin@example.com` / `Admin-Password-2026!`.
3. Starts with `NODE_ENV=test`, `MAIL_DRIVER=memory`, `TEST_HOOKS_TOKEN=e2e-token`, `RATE_LIMIT_DISABLED=true`, `APP_ORIGIN=http://localhost:3100`.

Registration tests read verification and reset tokens from `/api/v1/test/last-mail`, which only exists outside production and with the test token header. Never enable test hooks in production. The reset is destructive: only point `E2E_DATABASE_URL` at a disposable database.

The suite covers UI flows; certificates, PDFs, JWS verification, Stripe webhook handling, rate limits and xAPI are covered by Vitest integration tests. Browser checkout against Stripe test mode and a full WCAG audit remain manual or future work.

## CI and release checks

[`.github/workflows/ci.yml`](../.github/workflows/ci.yml) runs on pull requests and pushes to `main`, with read-only repository permissions and cancellation of superseded runs.

**quality** runs on Ubuntu with Node 22 and PostgreSQL 16 Alpine. It installs root/web lockfile dependencies, then runs:

```text
npm run lint
npm run format:check
npm run typecheck
npm run content:validate
npm test
npm run build
```

It uploads server/client build, migrations, content, and badge assets for three days. The integration database uses the supplied test URL and `NODE_ENV=test`.

**e2e** depends on quality. It provisions a fresh `isa_e2e` PostgreSQL service, rebuilds the app, installs Chromium with `npx playwright install --with-deps chromium`, and runs `npx playwright test`. Playwright starts `scripts/e2e-server.sh` itself. On failure the HTML report, traces, screenshots and videos are uploaded as the `playwright-report` artifact (7 days).

**docker** depends on quality, builds `isa:ci`, and starts it with `NODE_ENV=development`, a dummy CI app secret, and a disposable `isa_docker` PostgreSQL service reached through `host.docker.internal`. It polls `/readyz` for up to 60 seconds, checks `/healthz` and `/api/v1/meta`, prints container logs, removes the container, and fails the job if it never became ready.

The delivery branch is `rebuild/professional-v2`; confirm the workflow ran on the actual PR before release. Render targets `main`, not that branch. No coverage percentage, penetration test, or browser-test pass should be inferred from an existing test suite alone.

Related: [Architecture](ARCHITECTURE.md), [API](API.md), [Security](SECURITY.md), [Content](CONTENT.md).

## Manual security and bug-hunt scripts

`scripts/security/probe.mjs` runs 44 HTTP hardening checks (headers, TRACE/TRACK, traversal, SQL injection, XSS input, malformed and oversized bodies, foreign Origin, CSRF, production test hooks, cookie flags, rate limiting, stack traces, CORS) against a production-mode server. `scripts/security/crawl.mjs` crawls the routes as anonymous, learner, admin and mobile personas and reports 404 links, console errors and unnamed controls. See [scripts/security/README.md](../scripts/security/README.md).
