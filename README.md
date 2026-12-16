<div align="center">

# Intelligence Systems Academy

**A production-grade online academy for practical, verifiable technology skills — from first steps to expert.**

[![CI](https://github.com/Belloblaze-web3/intelligencesystems-live/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Belloblaze-web3/intelligencesystems-live/actions/workflows/ci.yml)
[![Live](https://img.shields.io/badge/live-intelligencesystems--live.onrender.com-2ea44f?logo=render&logoColor=white)](https://intelligencesystems-live.onrender.com)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=black)](https://react.dev/)
[![Fastify](https://img.shields.io/badge/Fastify-5-000000?logo=fastify&logoColor=white)](https://fastify.dev/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-336791?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Tests](https://img.shields.io/badge/tests-89%20Vitest%20%C2%B7%2035%20Playwright-6e40c9)](#testing-and-quality)
[![Security audit](https://img.shields.io/badge/npm%20audit-0%20vulnerabilities-2ea44f)](SECURITY.md)
[![License](https://img.shields.io/badge/license-Proprietary-blue)](LICENSE)

[Live site](https://intelligencesystems-live.onrender.com) · [Report a bug](https://github.com/Belloblaze-web3/intelligencesystems-live/issues) · [Security policy](SECURITY.md) · [Contributing](CONTRIBUTING.md)

</div>

---

## Overview

Intelligence Systems Academy is a full learning platform, not a course brochure. Learners sign up with real accounts, browse a catalog of **10 programs**, enrol in **free** programs (Stripe Checkout is wired up for when paid programs launch), work through **beginner → intermediate → expert** levels, take quizzes and level exams, submit projects, earn **badges**, and receive **verifiable certificate PDFs** with public verification pages.

All progress, enrolments, assessments and credentials live on the server and are enforced by the API — nothing important is trusted from the browser. Staff manage everything through a built-in admin area: program and lesson editor, users and roles, internship applications, badges, audit log, email outbox and certificate revocation.

|                 |                                                                                                                                                 |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **Programs**    | 10 (AI, ML, Generative AI, Data Science, Data Engineering & SQL, Python, Web, Cloud & DevOps, Cybersecurity, Digital Marketing)                 |
| **Curriculum**  | 100 modules, 310 lessons, 100 module quizzes, 30 level exams, 10 capstones                                                                      |
| **Credentials** | Module, level, program and skill badges · Level & professional certificate PDFs · Ed25519-signed JWS · QR public verification · 2-year validity |
| **Accounts**    | Email verification, password reset, consent records, invitations, login lockout, session revocation                                             |
| **Internships** | Public listings, applications, staff review workflow, notes, CSV export                                                                         |
| **Payments**    | Stripe Checkout + signed webhooks (free programs by default)                                                                                    |

## Screenshots

| Home                                             | Catalog                                                   |
| ------------------------------------------------ | --------------------------------------------------------- |
| ![Home page](docs/screenshots/home-desktop.webp) | ![Program catalog](docs/screenshots/catalog-desktop.webp) |

| Learner dashboard                                                                    | Lesson player                                                                      |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| ![Learner dashboard with progress](docs/screenshots/dashboard-enrolled-desktop.webp) | ![Lesson with sticky next-lesson navigation](docs/screenshots/lesson-desktop.webp) |

| New learner welcome state                                                   | Program page                                                         |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| ![Welcoming empty dashboard](docs/screenshots/dashboard-empty-desktop.webp) | ![Program overview](docs/screenshots/program-anonymous-desktop.webp) |

| Mobile home                                                                      | Mobile lesson                                                                   |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| <img src="docs/screenshots/home-mobile.webp" width="300" alt="Mobile home page"> | <img src="docs/screenshots/lesson-mobile.webp" width="300" alt="Mobile lesson"> |

## Curriculum

Every program has three levels with three core modules each, plus one 2026-update module at expert level (10 modules and 31 lessons per program). Each module contains a set of lessons with learning objectives, reading material, resources and a quiz; each level ends with an exam; each program ends with a capstone project.

| #   | Program                    | Slug                        | Level             | Key outcomes                                                                   |
| --- | -------------------------- | --------------------------- | ----------------- | ------------------------------------------------------------------------------ |
| 1   | Artificial Intelligence    | `artificial-intelligence`   | Beginner → Expert | AI concepts, search and reasoning, ML pipelines, responsible and production AI |
| 2   | Machine Learning           | `machine-learning`          | Beginner → Expert | Supervised/unsupervised learning, model evaluation, deployment and monitoring  |
| 3   | Generative AI & LLMs       | `generative-ai-llm`         | Beginner → Expert | Prompting, embeddings and RAG, fine-tuning, agents and LLM safety              |
| 4   | Data Science & Analytics   | `data-science-analytics`    | Beginner → Expert | Statistics, exploratory analysis, visualization and communicating insight      |
| 5   | Data Engineering & SQL     | `data-engineering-sql`      | Beginner → Expert | SQL, data modeling, ETL/ELT pipelines and warehouse design                     |
| 6   | Python Programming         | `python-programming`        | Beginner → Expert | Language fundamentals, data structures, OOP, tooling and testing               |
| 7   | Web Development            | `web-development`           | Beginner → Expert | HTML/CSS/JS, React, APIs, accessibility and deployment                         |
| 8   | Cloud & DevOps             | `cloud-devops`              | Beginner → Expert | Linux, containers, CI/CD, IaC, observability and reliability                   |
| 9   | Cybersecurity Foundations  | `cybersecurity-foundations` | Beginner → Expert | Threats, network security, application security, incident response             |
| 10  | Digital Marketing & Growth | `digital-marketing-growth`  | Beginner → Expert | Strategy, SEO/content, analytics, paid channels and growth experiments         |

Lessons are authored as structured YAML in [`content/programs`](content/programs) and imported with review status `draft`; staff review and publish them in the admin editor (see [Content authoring](docs/CONTENT.md)).

## How learning works

1. **Discover** — browse the catalog, filter by level, preview the first lesson of any program for free.
2. **Enrol** — create an account, verify your email and accept the terms; enrolment is recorded server-side.
3. **Learn** — work through lessons with progress tracking and "Continue learning" on the dashboard.
4. **Check** — pass module quizzes and level exams to unlock module and level badges.
5. **Prove it** — submit the capstone, receive a certificate PDF with a QR code that anyone can verify at `/verify/<id>`.
6. **Apply** — apply to internships listed on the site; staff review applications and notify applicants by email.

## Features

- **Accounts & security** — email/password with scrypt hashing, email verification, password reset, invitations, consent records, login rate limiting and lockout. **Verification without a mail provider:** staff copy the verification link from the outbox, resend it, or mark an address verified.
- **Credential tracks** — every course card, filter and program page shows the credential it leads to (skill badges, certificate of completion, associate certificate, expert certificate), with distinct colours, ribbon shapes and CTAs. See [Credentials research](docs/CREDENTIALS_RESEARCH.md).
- **Sessions** — database-backed, opaque, `__Host-` HttpOnly cookies with CSRF tokens, Origin checks and server-side revocation.
- **Roles** — `learner`, `instructor`, `admin`, `owner`, enforced by the API and the UI.
- **Learning** — programs, levels, modules, lessons, quizzes, exams, projects, feedback and progress.
- **Credentials** — module/level/program/skill badges, PDF certificates, public verification, Ed25519-signed JWS credentials, revocation.
- **Internships** — listings, applications, review workflow, internal notes, CSV export.
- **Monetization** — free programs; Pro membership (AI coach quota, priority review) via Stripe Checkout and Customer Portal; mentor-led cohorts with scholarship seats; employer workspace and sponsorship invoices; revenue dashboard for staff.
- **Credential ladder** — badges, certificates of completion, associate certificates (intermediate level) and the premium **Expert Certificate** (US$29 by card or ₦39,000 in USDT), each with the academy mark, a public verification page and a signed PDF.
- **Internship credential pack** — the signed internship certificate and the mentor's letter of recommendation are released after the intern pays ₦15,000 in USDT (TRC20/BEP20), confirmed by staff on the block explorer.
- **USDT payments** — learner payment requests, transaction-hash submission and staff review in Admin → USDT payments. Learners never pay to apply for internships.
- **AI learning coach** — optional OpenAI-compatible coach mounted in lessons with per-plan daily quotas.
- **Staff MFA** — TOTP two-factor authentication with recovery codes; `REQUIRE_STAFF_MFA` locks staff tools until staff enrol.
- **Payments (Stripe)** — Stripe Checkout and signed webhooks grant enrolment and subscriptions; free programs keep working without Stripe.
- **Admin** — content editor, JSON/YAML import/export, user access management, badges, audit log, email outbox, xAPI export.
- **Privacy** — account data export and deletion (GDPR-style), with anonymous revocation records retained for credential integrity.
- **Email** — durable outbox with retries; console, memory, Resend (HTTPS) and SMTP drivers.
- **Accessibility & UX** — keyboard navigation, skip link, visible focus, ARIA live regions, reduced-motion support, responsive mobile layout, axe-core scans in CI.

## Architecture

```mermaid
flowchart LR
  B[Browser<br/>React 19 + Vite] -->|/api/v1 JSON<br/>CSRF header, cookie session| API[Fastify 5 API<br/>Zod validation, rate limits]
  API --> PG[(PostgreSQL 16<br/>SQL migrations)]
  API --> OB[Email outbox] --> R[Resend / SMTP]
  API --> ST[Stripe Checkout<br/>+ webhooks]
  API --> PDF[PDFKit + QR<br/>Ed25519 JWS]
  D[Docker image<br/>Render] --- API
```

The server serves the built SPA and the API from one container (`Dockerfile`). Migrations run at boot; `SEED_ON_BOOT` imports the curriculum only into an empty database. `/healthz` is a liveness probe and `/readyz` a readiness probe (database check). See [Architecture](docs/ARCHITECTURE.md) for details.

## Technology stack

| Layer              | Implementation                                                              |
| ------------------ | --------------------------------------------------------------------------- |
| Runtime / language | Node.js 22, TypeScript 5.9 (strict)                                         |
| API                | Fastify 5, Zod, `@fastify/helmet`, `@fastify/rate-limit`, `@fastify/cookie` |
| Client             | React 19, React Router 7, Vite 7, TanStack Query, React Hook Form           |
| Database           | PostgreSQL 16, SQL migrations, `pg` connection pool                         |
| Auth               | scrypt passwords, opaque cookie sessions, CSRF tokens                       |
| Credentials        | `jose` (Ed25519/EdDSA), PDFKit, QR codes                                    |
| Email / payments   | Durable outbox; console, memory, Resend, SMTP; Stripe                       |
| Testing / QA       | Vitest, Playwright + axe-core, ESLint, Prettier, custom security probes     |
| Deployment / CI    | Render, Docker, GitHub Actions                                              |

## Getting started

**Prerequisites:** Node.js 22+, npm 10+, PostgreSQL 16 (local or Docker).

```bash
git clone https://github.com/Belloblaze-web3/intelligencesystems-live.git
cd intelligencesystems-live
npm install && npm --prefix web install
cp .env.example .env          # set a random APP_SECRET (32+ chars)
```

On Linux with PostgreSQL running:

```bash
npm run local:db              # creates role isa and isa_dev / isa_test databases
npm run db:migrate
npm run db:seed -- --published --demo
npm run dev                   # API on :3000, web on :5173
```

Open <http://localhost:5173>. The demo seed creates verified `learner@example.com` and `instructor@example.com` (password `Learner-demo-2026!` unless `SEED_PASSWORD` is set). Demo users are never created in production.

## Configuration

Start from [`.env.example`](.env.example). Production requires:

| Variable                                       | Purpose                                                   |
| ---------------------------------------------- | --------------------------------------------------------- |
| `NODE_ENV=production`                          | Enables production guards                                 |
| `DATABASE_URL`                                 | PostgreSQL connection string                              |
| `APP_ORIGIN`                                   | Public HTTPS origin (Origin/CSRF checks, links in emails) |
| `APP_SECRET`                                   | ≥32 random characters (token hashing, sessions)           |
| `CREDENTIAL_SIGNING_JWK`                       | Ed25519 JWK for signing certificates                      |
| `MAIL_DRIVER` / `RESEND_API_KEY` / `MAIL_FROM` | Transactional email                                       |
| `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET`  | Card payments (Pro, cohorts, expert certificates)         |
| `STRIPE_PRICE_PRO_MONTHLY` / `_ANNUAL`         | Stripe Price IDs for Pro                                  |
| `USDT_WALLET_ADDRESS` / `USDT_NGN_RATE`        | Enable USDT credential payments and set the naira rate    |
| `REQUIRE_STAFF_MFA=true`                       | Block staff tools until owners/admins enrol in MFA        |
| `AI_COACH_API_URL` / `AI_COACH_API_KEY`        | Optional AI learning coach (OpenAI-compatible)            |
| `TRUST_PROXY=true`                             | Behind Render's proxy                                     |
| `SEED_ON_BOOT=true`                            | Import curriculum into an empty database                  |

Generate secrets with `npm run gen:keys`. See [Operations](docs/OPERATIONS.md) for the full list and deployment procedures.

## Scripts

| Command                                           | Purpose                                     |
| ------------------------------------------------- | ------------------------------------------- |
| `npm run dev`                                     | API (watch) + Vite dev server               |
| `npm run build` / `npm start`                     | Build web + server / run production server  |
| `npm run check`                                   | Typecheck + lint + format check             |
| `npm test`                                        | Vitest unit + integration (real PostgreSQL) |
| `npm run test:coverage`                           | Coverage report                             |
| `npm run test:e2e`                                | Playwright E2E (desktop + mobile)           |
| `npm run db:migrate` / `db:reset` / `db:seed`     | Database lifecycle                          |
| `npm run admin:create -- --email you@example.com` | Create/update a verified staff account      |
| `npm run content:validate` / `content:export`     | Validate or export program YAML             |
| `npm run verify:prod`                             | HTTP smoke checks against a deployed URL    |
| `npm run badges:images`                           | Generate badge SVG assets                   |

## Testing and quality

CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs on every push and pull request:

| Gate                       | What it covers                                                                                                                                                                                     |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint / format / typecheck  | ESLint, Prettier, `tsc` for server and client                                                                                                                                                      |
| Vitest (89 tests)          | Unit tests plus integration tests against a real PostgreSQL service                                                                                                                                |
| Playwright (50 tests)      | Registration → verification → enrolment → lessons → quizzes → dashboard → admin, axe-core scans, mobile project, bug-hunt and security regression specs                                            |
| Docker                     | Builds the production image and boots it against PostgreSQL                                                                                                                                        |
| Security probe (44 checks) | Headers, TRACE/TRACK, path traversal, SQL injection, XSS, invalid JSON, oversized bodies, foreign Origin, CSRF, test hooks in prod, cookie flags, rate limiting, no stack traces, no wildcard CORS |
| Route crawl                | 120 routes × 4 personas (anonymous, learner, admin, mobile) — no 404 links, console errors or unnamed controls                                                                                     |
| Dependency audit           | `npm audit` reports 0 vulnerabilities (root and web)                                                                                                                                               |

Scripts for the probes and crawl live in [`scripts/security`](scripts/security) (see [Testing](docs/TESTING.md)).

## Security

- OWASP-aligned headers (CSP, HSTS in production, `nosniff`, frame denial, Permissions-Policy), strict Origin checks and CSRF tokens.
- Passwords hashed with scrypt; sessions are opaque and revocable; `__Host-` cookies.
- Rate limiting on login and globally; login lockout after repeated failures.
- All input validated with Zod; parameterized SQL only; lesson HTML sanitized.
- Error responses never include stack traces; internal test hooks are disabled in production.
- Dependency upgrades tracked via `npm audit` in CI.

If you find a vulnerability, please follow our [security policy](SECURITY.md) (do not open a public issue).

## Deployment

The app ships as a Docker image and is deployed to **Render** (Oregon, free plan) with Render PostgreSQL 16:

- Web service: `intelligencesystems-live` (Docker, branch `main`, auto-deploy on push)
- Database: `intelligencesystems-db` (PostgreSQL 16)
- Health checks: `/healthz` (liveness), `/readyz` (readiness, includes DB)
- Migrations and first-boot curriculum import run automatically

After deploying: `PROD_URL=https://intelligencesystems-live.onrender.com npm run verify:prod`.

> **Free-plan notes:** the web service sleeps after inactivity (first request is slow), free PostgreSQL expires after 30 days and has no backups, and outbound SMTP ports are blocked — so transactional email must use an HTTPS provider such as Resend.

## Roadmap

- [x] Professional rebuild: real accounts, enrolment, certificates, internships, Stripe-ready
- [x] Student-welcoming UI refresh, accessibility and mobile polish
- [x] Security hardening and bug-hunt regression suite
- [ ] Subject-matter review of the 310 draft lessons and publish
- [ ] Resend sending domain + verification/reset emails in production
- [ ] Paid programs via Stripe (pricing already modelled)
- [ ] Route-level code splitting and performance budget
- [ ] Upgrade to paid Render plans (always-on, DB backups)

## Monetization

The product catalogue, prices, USDT flow, credential ladder and staff operations are documented in [Monetization](docs/MONETIZATION.md). Prices are defined once in `src/shared/pricing.ts`.

Courses and digital guides are also sold through Selar. Active Selar products appear only in the **Academy store** (`/store`) instead of the free curriculum, and buyers unlock them at `/unlock` with their Selar order e-mail or a one-time access code. Setup is covered in [Selar store](docs/SELAR.md).

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [API reference](docs/API.md)
- [Operations (deploy, email, Stripe, backups)](docs/OPERATIONS.md)
- [Security](docs/SECURITY.md)
- [Content authoring](docs/CONTENT.md)
- [Testing](docs/TESTING.md)
- [Selar store (selling courses)](docs/SELAR.md)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Run `npm run check && npm test && npm run test:e2e` before opening a pull request.

## License

Proprietary and confidential. Copyright © 2026 Intelligence Systems Academy. All rights reserved. See [LICENSE](LICENSE). Certificates issued by the academy do not imply external accreditation.
