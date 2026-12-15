# Architecture

Intelligence Systems Academy is a modular monolith: one Fastify process serves the JSON API, built React SPA, and local badge SVGs. PostgreSQL stores application state. The email outbox worker runs inside the same process. See [README](../README.md) for delivery status.

## Processes and request flow

```mermaid
flowchart LR
  subgraph FastifyProcess [Single Fastify process]
    F[API + SPA + badge SVGs]
    W[In-process outbox worker]
    F --- W
  end
  B[Browser: React SPA] -->|HTTPS or local HTTP| F
  F --> P[(PostgreSQL\nstate + outbox + audit)]
  F -->|Checkout and signed webhook| S[Stripe]
  W -->|Reads/updates outbox| P
  W --> M
  M --> R[Resend HTTPS]
  M --> T[SMTP]
```

`src/server/index.ts` loads validated configuration, builds the app, runs migrations, initialises the credential signer, optionally bootstraps the first owner/imports content, then starts the outbox and HTTP listener. SIGTERM/SIGINT close Fastify and the database pool. Migrations run before listening.

A normal request passes through request ID generation, IP hashing, cookie-session lookup, mutation Origin/CSRF checks, route authentication/role guards, Zod input validation, SQL-backed service logic, and DTO mapping. JSON uses camelCase; database columns use snake_case. Errors use the envelope in [API](API.md). API responses disable caching. Built static assets receive long-lived immutable caching; SPA HTML uses no-cache. Unknown API paths remain JSON 404s; other GET/HEAD HTML requests fall back to `web/dist/index.html`.

Fastify is configured with a 1 MiB body limit, trusted proxy handling, compression, request logging, and global rate limiting. The rate limiter is memory-based per process. Helmet supplies CSP/HSTS in production and standard security headers. See [Security](SECURITY.md).

## Authentication and sessions

| Item          | Implementation                                                                               |
| ------------- | -------------------------------------------------------------------------------------------- |
| Cookie        | Development/test `isa_sid`; production `__Host-isa_sid`                                      |
| Attributes    | HttpOnly, SameSite=Lax, Path=/, Secure in production                                         |
| Lifetime      | 14 days; 30 days with `remember`                                                             |
| Session token | Random 32-byte token; only SHA-256 hash stored in PostgreSQL                                 |
| CSRF          | Random per-session token returned in login/session responses; mutation header `x-csrf-token` |
| Origin        | A supplied Origin must match the configured app origin's host                                |
| Lockout       | Five failed password checks lock the account for 15 minutes                                  |
| Passwords     | scrypt, random salt; see [Security](SECURITY.md)                                             |
| Roles         | learner < instructor < admin < owner                                                         |

A cookie-bearing mutation requires both a current session and its CSRF header. CSRF is not required on anonymous POSTs, such as registration or an internship application. Existing sessions are destroyed on login; password changes/reset revoke other sessions. Suspended/deleted accounts cannot resolve a session.

Instructors and above can edit curriculum and preview unpublished programs. Admin/owner access adds people, internship applications, badges, project review, audit, outbox, certificates, feedback, and xAPI exports. Owner checks protect owner grants and demotions, prevent self-role/status changes, and preserve at least one active owner. Roles are checked on the server, not just in the SPA.

Verified email is required for enrolment, learning-record writes, assessments, certificate requests, orders, and project submission. The catalog and preview lessons are public. Full lessons require enrolment, except staff access. Staff still need program enrolment to take its assessments through the normal learner API.

Email verification tokens last 24 hours, reset tokens one hour, and invites 72 hours. Raw tokens appear only in email links; PostgreSQL stores their SHA-256 hashes. Resending a token invalidates the previous unused token of that type.

## Module layout and shared contracts

| Location                                                            | Responsibility                                               |
| ------------------------------------------------------------------- | ------------------------------------------------------------ |
| `src/server/app.ts`                                                 | Plugins, routes, error handling, health, static/SPA serving  |
| `src/server/config.ts`                                              | Environment schema and production guards                     |
| `src/server/index.ts`                                               | Startup, migrations, bootstrap, graceful shutdown            |
| `src/server/modules/auth.ts`, `me.ts`                               | Accounts, authentication, profile, data rights               |
| `src/server/modules/catalog.ts`                                     | Public catalog, program trees, verification, issuer          |
| `src/server/modules/learning.ts`, `quizzes.ts`                      | Enrolment, progress, projects, feedback, assessments         |
| `src/server/modules/internships.ts`                                 | Public application intake                                    |
| `src/server/modules/admin.ts`                                       | Staff operations, review, exports, audit                     |
| `src/server/modules/admin-content.ts`                               | Content CRUD, quiz replacement, import/export                |
| `src/server/modules/badges.ts`, `certificates.ts`, `credentials.ts` | Awards, eligibility, PDF/JWS credentials                     |
| `src/server/modules/payments.ts`                                    | Program checkout, orders, Stripe webhook                     |
| `src/server/modules/commerce.ts`, `billing.ts`                      | Pro/cohort/expert checkout, subscriptions, refunds, revenue  |
| `src/server/modules/cohorts.ts`, `employers.ts`                     | Mentor-led cohorts, employer workspace, placements, invoices |
| `src/server/modules/usdt.ts`                                        | USDT payment requests and staff confirmation                 |
| `src/server/modules/mfa.ts`, `lib/totp.ts`                          | Staff TOTP MFA with recovery codes                           |
| `src/server/modules/coach.ts`, `seo.ts`, `lib/analytics.ts`         | AI coach, per-route SEO/sitemap, analytics funnel            |
| `src/shared/pricing.ts`                                             | Single source of prices, limits and USDT conversion          |
| `src/server/modules/users.ts`, `test.ts`                            | User lookup; non-production test hooks                       |
| `src/server/security/*`                                             | Session middleware, guards, email tokens                     |
| `src/server/mail/*`, `notify.ts`, `audit.ts`                        | Mail delivery, templates, audit/xAPI writes                  |
| `src/server/db/*`                                                   | Pool/transactions and checksum-tracked migrations            |
| `src/server/content/*`                                              | YAML import/seed, export, SVG badge generation               |
| `src/shared/api.ts`                                                 | Request schemas and response DTO contracts                   |
| `src/shared/content.ts`, `constants.ts`, `validation.ts`            | Content schema, enumerations, shared validation              |
| `web/src/pages/*`                                                   | Public, auth, learner, admin UI                              |

## Data model

`migrations/001_init.sql` creates the following tables. UUID keys, timestamptz, foreign keys, uniqueness checks, and cascading content relations are used throughout.

| Table                     | Purpose                                                            |
| ------------------------- | ------------------------------------------------------------------ |
| `users`                   | Accounts, roles/status, password hash, email verification, lockout |
| `sessions`                | Hashed session tokens, CSRF tokens, expiry, hashed IP, user agent  |
| `email_tokens`            | Hashed verification/reset/invite tokens and usage                  |
| `consents`                | Versioned terms/privacy/marketing consent decisions                |
| `programs`                | Program metadata, pricing, standards, publication                  |
| `levels`                  | Three-level program structure and learning outcomes                |
| `modules`                 | Module metadata, objectives, ordering, standards                   |
| `lessons`                 | Markdown, lesson kind, video, duration, preview/review state       |
| `lesson_resources`        | Ordered external resources attached to lessons                     |
| `glossary`                | Program glossary storage; no public glossary API is implemented    |
| `quizzes`                 | Module quiz, level exam, or program assessment; one parent scope   |
| `questions`               | Prompts, explanations, points, Bloom level, difficulty             |
| `question_options`        | Ordered answer labels and correctness flags                        |
| `quiz_attempts`           | Submitted answers, scores, pass state, attempt number              |
| `enrollments`             | User/program access, source, active/completed/revoked state        |
| `lesson_progress`         | Completion timestamp and recorded seconds per lesson               |
| `project_submissions`     | Versioned secure URLs, learner notes, review outcome               |
| `badges`                  | Published badge definitions, kind, criteria, JSON rule             |
| `badge_awards`            | Awards, timestamp, revocation, one active award per user/badge     |
| `certificates`            | Serial, kind, immutable payload/JWS, expiry, revocation            |
| `xapi_statements`         | Local Experience API-shaped learning statements                    |
| `orders`                  | Stripe Checkout/payment references and order state                 |
| `stripe_events`           | Webhook event deduplication and processing errors                  |
| `internship_roles`        | Role description, linked program, open/closed state                |
| `internship_applications` | Applicant details, pipeline state, private notes                   |
| `notification_outbox`     | Durable mail bodies, dedupe key, attempts, errors                  |
| `audit_log`               | Best-effort actor/action/entity/data trail and hashed IP           |
| `feedback`                | One rating/comments record per user/program                        |

Additional tables: `revoked_credentials` (`002`) preserves serial-only revocation after account deletion; `schema_migrations` records migration versions/checksums; `notification_outbox.seq` (`003`) gives a stable insertion sequence. There is no separate glossary UI/API, so glossary content needs another planned delivery path.

Program trees load levels, modules, lessons, quizzes, question counts, and per-user assessment statistics. DTOs are defined in `src/shared/api.ts`.

## Content import and seed pipeline

```text
Program
  └─ Level: beginner / intermediate / expert
      └─ Module
          ├─ Lessons
          ├─ Optional module quiz
          └─ Optional level exam
```

`src/server/content/seed.ts` reads `content/programs/*.yaml`, `content/badges/special.yaml`, and `content/internships.yaml`. It delegates each program to `import.ts`. The schema validates content, then a single transaction upserts program, levels, modules, lessons/resources, and assessments by slug/scope. Imported lessons default to `review_status='draft'`; `reviewed: true` overrides this. Program publication and lesson review are separate. Seed program status defaults to published, while the CLI defaults to draft. See [Content](CONTENT.md).

Import auto-creates a module badge for every module, a level badge for every level, and a professional/program badge. Authored skill/special badges are mapped from YAML slugs to database UUIDs. Special badge seed records are manual awards.

## Badge rules

`src/server/modules/badges.ts` evaluates published, unawarded badges and inserts awards idempotently.

| Rule               | Current meaning                              |
| ------------------ | -------------------------------------------- |
| `lesson_complete`  | Referenced lesson completed                  |
| `module_complete`  | All lessons in referenced module completed   |
| `quiz_pass`        | Referenced assessment passed                 |
| `project_approved` | Referenced lesson has an approved submission |
| `level_complete`   | All lessons in referenced level completed    |
| `program_complete` | All program lessons completed                |
| `manual`           | No automatic condition; staff awards it      |

Auto module/level/program badges use completion rules, not assessment or certificate conditions. Their descriptive text must not imply stronger criteria than the actual rule. Evaluation occurs after lesson completion, quiz submission, project approval, and certificate issuance; it is not a continuous monitor. Email enqueue failure is logged, but does not roll back the award.

## Certificates and credentials

A level certificate requires enrolment, all lessons completed in that level, and a passed level exam if one exists. A program certificate requires all program lessons completed, all existing level exams passed, and the professional exam passed if one exists. The policy reports `capstoneRequired: false`: a project lesson counts through normal lesson completion; a separately approved capstone/project is not a certificate gate.

Serials use `ISA-L-YYYY-XXXXXXXXXX` or `ISA-P-YYYY-XXXXXXXXXX`. The suffix is ten uppercase hexadecimal characters derived from random bytes, not arbitrary ten-character base32. Default validity is two years from issue. The one-active-level/program-per-user uniqueness indexes and service lookup return an existing certificate rather than issuing duplicates. Admin revocation blocks PDF download; public verification retains the revoked record. Account deletion erases certificates but preserves anonymous `revoked_credentials` serials.

`CredentialService` uses `jose` CompactSign with EdDSA and Ed25519. The protected header uses `kid: isa-signing-key-1`, `alg: EdDSA`, `cty: vc+ld+json`, and `typ: JWT`. Production requires `CREDENTIAL_SIGNING_JWK`; development generates `tmp/dev-signing-key.json`. Payloads are Open Badges 3.0-shaped JSON-LD/VC data, including issuer, subject, achievement, criteria, and mapped alignments.

Public routes:

- `/api/v1/credentials/issuer` returns public JWK metadata, never private `d`.
- `/api/v1/verify/:serial` reads the current database registry and reports valid, expired, revoked, or not-found.
- `/api/v1/verify/:serial/vc` returns payload plus JWS proof. It does not check current validity state before returning the proof.
- `/api/v1/verify/:serial/pdf` generates an A4 landscape PDF with QR link; revoked certificates return 410, missing ones 404.

The normal verification route checks registry state, not a cryptographic signature. External JWS verification needs the published key. There is one current key ID and no retired-key JWKS or rotation procedure; replacing the JWK breaks old-key external verification. The signature does not establish current revocation status by itself. PDFs render on demand and are not stored.

## Payments

Programs default to `price_cents=0`, so verified learners enrol directly. Paid programs require both `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` for enabled payments. Admin configuration is numeric minor-unit price and currency, not Stripe Price IDs.

Checkout creates a `payment` session using inline `price_data`, references the user/program, and records a pending order. It rejects already-enrolled users and free programs. Success/cancel URLs return to the program page.

The raw-body endpoint is `POST /api/v1/webhooks/stripe/webhook`. Stripe signature verification precedes the event insert. Event IDs are unique. `checkout.session.completed` marks an order paid and upserts purchase enrolment; `checkout.session.expired` cancels a pending order. Duplicate completed events are acknowledged without reprocessing. Failed handlers store an error and return 500; resending the same already-recorded event does not reprocess it. Refund events, subscriptions, tax handling, and a payment reconciliation UI are not implemented.

## Email outbox

`OutboxWorker` enqueues durable mail bodies with optional dedupe keys and sends batches every five seconds. Rows are claimed atomically using `FOR UPDATE SKIP LOCKED` and `seq` order. The worker permits at-least-once delivery, not a guaranteed single send. It retries up to ten attempts by default (three in tests), with exponential backoff from 30 seconds, capped at one hour. Failed messages can be requeued by admin.

| Driver    | Use                                                       |
| --------- | --------------------------------------------------------- |
| `console` | Local default; logs metadata only, does not deliver mail  |
| `memory`  | Tests/E2E; keeps messages in process memory               |
| `resend`  | HTTPS API, recommended for free Render                    |
| `smtp`    | Nodemailer SMTP, subject to provider/network restrictions |

Driver selection is explicit via `MAIL_DRIVER`, otherwise memory for tests, Resend when its API key exists, SMTP when its host exists, or console. Templates include text/HTML and escaped user-supplied strings. Deployment and retry operations are in [Operations](OPERATIONS.md).

## Decisions and tradeoffs

- A modular monolith keeps API, client, and worker deployment simple. It does not provide independent worker scaling or per-tenant isolation.
- PostgreSQL owns sessions, migrations, orders, audit, and outbox state. There is no Redis, external queue, or separate xAPI LRS service.
- Opaque sessions permit immediate database revocation. Token lookup and session validation add database work to requests.
- Memory rate limits and in-process mail scheduling suit a small deployment, but coordination is limited across multiple instances. Outbox claiming is database-coordinated.
- Content YAML is the source for seeded authoring; the database is the operational source after editing. Admin export is not a complete backup and cannot round-trip every field.
- Published curriculum updates are immediate; there is no editorial version history, scheduled publishing, or two-person review gate.
- A single signing key makes publishing simple but needs a planned versioned-key approach before rotation. See [Operations](OPERATIONS.md).

Related documentation: [API](API.md), [Security](SECURITY.md), [Content](CONTENT.md), [Testing](TESTING.md).
