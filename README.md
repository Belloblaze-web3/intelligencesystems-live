<div align="center">

# Intelligence Systems Academy

**Learn. Build. Innovate.**

A full-stack learning platform for practical, verifiable technology skills — and a Selar-powered store for premium courses and digital guides.

[![CI](https://github.com/Belloblaze-web3/intelligencesystems-live/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Belloblaze-web3/intelligencesystems-live/actions/workflows/ci.yml)
[![Live](https://img.shields.io/badge/live-intelligencesystems--live.onrender.com-2ea44f?logo=render&logoColor=white)](https://intelligencesystems-live.onrender.com)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=black)](https://react.dev/)
[![Fastify](https://img.shields.io/badge/Fastify-5-000000?logo=fastify&logoColor=white)](https://fastify.dev/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-336791?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Tests](https://img.shields.io/badge/tests-132%20Vitest%20%C2%B7%2050%20Playwright-6e40c9)](#testing-and-quality)
[![License](https://img.shields.io/badge/license-Proprietary-blue)](LICENSE)

[Live site](https://intelligencesystems-live.onrender.com) · [Academy store](https://intelligencesystems-live.onrender.com/store) · [Report a bug](https://github.com/Belloblaze-web3/intelligencesystems-live/issues) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md)

</div>

---

## Overview

Intelligence Systems Academy (ISA) teaches artificial intelligence, data, software, cloud and cybersecurity skills to students, graduates, entrepreneurs and professionals. It is a complete platform, not a course brochure: learners create real accounts, enrol, work through **beginner → intermediate → expert** levels, take quizzes and level exams, submit projects, earn badges and receive **verifiable certificate PDFs** with public verification pages.

It is also a working education business. Premium courses and digital guides are sold through [Selar](https://selar.com) in a dedicated **Academy store** that buyers unlock after payment with their order e-mail or an access code. Everything else — Pro membership, mentor-led cohorts, employer sponsorship and USDT credential payments — is built in.

All progress, enrolments, purchases and credentials are enforced by the API; nothing important is trusted from the browser.

| Area            | What is included                                                                                                                              |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| **Programs**    | 10 (AI, Machine Learning, Generative AI, Data Science, Data Engineering & SQL, Python, Web, Cloud & DevOps, Cybersecurity, Digital Marketing) |
| **Curriculum**  | 100 modules, 310 lessons, 100 module quizzes, 30 level exams, 10 capstones                                                                    |
| **Store**       | Selar checkout, buyer e-mail or access-code unlock, digital downloads, admin console                                                          |
| **Credentials** | Module, level, program and skill badges · Level and expert certificate PDFs · Ed25519-signed JWS · QR verification · 2-year validity          |
| **Accounts**    | Email verification, password reset, consent records, login lockout, session revocation, staff MFA                                             |
| **Business**    | Pro plan (Stripe), mentor-led cohorts, employer sponsorship, USDT payments, revenue dashboard                                                 |

## Screenshots

| Home                                             | Program catalog                                           |
| ------------------------------------------------ | --------------------------------------------------------- |
| ![Home page](docs/screenshots/home-desktop.webp) | ![Program catalog](docs/screenshots/catalog-desktop.webp) |

| Learner dashboard                                                                    | Lesson player                                                                      |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| ![Learner dashboard with progress](docs/screenshots/dashboard-enrolled-desktop.webp) | ![Lesson with sticky next-lesson navigation](docs/screenshots/lesson-desktop.webp) |

| Academy store (Selar)                                 | Product page                                                 |
| ----------------------------------------------------- | ------------------------------------------------------------ |
| ![Academy store](docs/screenshots/store-desktop.webp) | ![Product page](docs/screenshots/store-product-desktop.webp) |

| Unlock a Selar purchase                                               |
| --------------------------------------------------------------------- |
| ![Unlock page for Selar buyers](docs/screenshots/unlock-desktop.webp) |

| Mobile home                                                                      | Mobile lesson                                                                   |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| <img src="docs/screenshots/home-mobile.webp" width="300" alt="Mobile home page"> | <img src="docs/screenshots/lesson-mobile.webp" width="300" alt="Mobile lesson"> |

## Curriculum

Every program has three levels with three core modules each, plus a 2026-update module at expert level (10 modules and 31 lessons per program). Each module contains lessons with learning objectives, reading material, resources and a quiz; each level ends with an exam; each program ends with a capstone project.

| #   | Program                             | Slug                                  | Key outcomes                                                                             |
| --- | ----------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------- |
| 1   | Artificial Intelligence             | `artificial-intelligence`             | AI concepts, search and reasoning, ML pipelines, responsible and production AI           |
| 2   | Machine Learning                    | `machine-learning`                    | Supervised/unsupervised learning, model evaluation, deployment and monitoring            |
| 3   | Generative AI & LLMs                | `generative-ai-llm`                   | Prompting, embeddings and RAG, fine-tuning, agents and LLM safety                        |
| 4   | Data Science & Analytics            | `data-science-analytics`              | Statistics, exploratory analysis, visualization and communicating insight                |
| 5   | Data Engineering & SQL              | `data-engineering-sql`                | SQL, data modeling, ETL/ELT pipelines and warehouse design                               |
| 6   | Python Programming                  | `python-programming`                  | Language fundamentals, data structures, OOP, tooling and testing                         |
| 7   | Web Development                     | `web-development`                     | HTML/CSS/JS, React, APIs, accessibility and deployment                                   |
| 8   | Cloud & DevOps                      | `cloud-devops`                        | Linux, containers, CI/CD, IaC, observability and reliability                             |
| 9   | Cybersecurity Foundations           | `cybersecurity-foundations`           | Threats, network security, application security, incident response                       |
| 10  | Digital Marketing & Growth          | `digital-marketing-growth`            | Strategy, SEO/content, analytics, paid channels and growth experiments                   |
| 11  | Cisco CCST Networking               | `cisco-ccst-networking`               | CCST topic areas: standards, IPv4/IPv6, media, devices, troubleshooting, security        |
| 12  | Cisco CCNA                          | `cisco-ccna-networking`               | CCNA v1.1 domains: fundamentals, access, IP connectivity, services, security, automation |
| 13  | Cisco CCNP Cybersecurity            | `cisco-ccnp-cybersecurity`            | Network security, detection, threat hunting and incident response (NIST SP 800-61)       |
| 14  | Microsoft Azure Fundamentals        | `microsoft-azure-fundamentals`        | AZ-900 topic areas: cloud, data, identity, security and cost                             |
| 15  | Microsoft Azure Administrator       | `microsoft-azure-administrator`       | AZ-104 topic areas: identities, governance, storage, compute and virtual networking      |
| 16  | Microsoft Azure Solutions Architect | `microsoft-solutions-architect`       | AZ-305 topic areas: Well-Architected design, identity, data, networking and continuity   |
| 17  | NVIDIA AI Foundations               | `nvidia-ai-accelerated-computing`     | Accelerated computing, CUDA-style thinking, deep learning and LLMs                       |
| 18  | NVIDIA AI Infrastructure & Ops      | `nvidia-ai-infrastructure-operations` | GPU platforms, data-centre networking, operations and capacity                           |
| 19  | NVIDIA Generative & Agentic AI      | `nvidia-llm-agents-production`        | LLM applications, RAG, agents and production evaluation                                  |
| 20  | IBM AI Literacy                     | `ibm-ai-literacy`                     | Responsible generative AI literacy for every workplace                                   |
| 21  | IBM Data Science Foundations        | `ibm-data-science-foundations`        | Data science method, Python, statistics, visualisation and ML                            |
| 22  | IBM watsonx AI Solutions            | `ibm-watsonx-ai-architecture`         | Enterprise data science and generative AI on the watsonx stack                           |

**Vendor-aligned programs (11–22)** are independently authored by Intelligence Systems Academy and mapped to the published topic areas and learning objectives of Cisco, Microsoft, NVIDIA and IBM academies (exam blueprints and domain weights checked December 2026; e.g. CCNA v1.1 weights and the AZ-900/AZ-104/AZ-305 domains). ISA is not affiliated with, endorsed by or sponsored by these companies, and completion leads to an ISA certificate, not a vendor certification. Because blueprints change (CCNA v2.0 begins 3 February 2027; several Microsoft fundamentals exams retire in 2026), each program is reviewed against current vendor pages; see `content/programs/*.yaml` `standards` for the references used. Structure check: `node scripts/content-check.mjs <file>`.

Lessons are authored as structured YAML in [`content/programs`](content/programs), validated in CI and imported automatically on boot when they change (see [Content authoring](docs/CONTENT.md)).

## The Academy store (Selar)

Premium courses and digital guides are sold on Selar, where buyers pay by card, bank transfer or USD. ISA handles delivery, so buyers get the real learning experience, not a zip file.

```mermaid
sequenceDiagram
  participant B as Buyer
  participant S as Selar (payment)
  participant A as ISA site
  B->>S: Pays for a product
  S-->>B: Thank-you page → redirect to /unlock
  B->>A: Signs in with the same e-mail (or registers)
  B->>A: Enters order e-mail or access code
  A-->>B: Course enrolment (lessons, quizzes, projects, certificate) or the download link
```

- **`/store`** lists active products with prices in naira and a "Buy on Selar" button.
- **`/unlock`** verifies the buyer's e-mail (it must match their verified account and the admin's buyer list) or a one-time access code.
- **Courses** unlock as a normal enrolment (`source = 'selar'`), so progress and certificates work as usual; sold courses stay listed in the catalog with their Selar price, but their lessons unlock only after purchase.
- **Digital downloads** are returned only to the signed-in buyer.
- **Admin → Selar store** manages products, buyer imports (Selar order CSV), access codes (shown once, hashed at rest) and revoking buyers or codes for refunds.

The AI Productivity Starter Kit (₦2,500) and a draft course product for every program are seeded **inactive**; they go live once you paste a Selar link and switch them on. Full setup: [Selar store](docs/SELAR.md).

### Selar launch

Each program has a printable **course guide PDF** (learning objectives, worked examples, labs, projects, resources and a capstone brief) with a square cover. The listing lives on Selar; the product's redirect URL is `https://intelligencesystems-live.onrender.com/unlock?product=<slug>-selar`, and no file is attached on Selar, so the guide can only be downloaded from ISA after a verified unlock. Guides are generated with `npx tsx scripts/selar/build-guides.ts`; prices and links live in `scripts/selar/catalog.ts`, and migrations 011 (wave 1) and 012 (wave 2) are generated from it.

**Wave 1 — hot demand (launched first)**

| Course guide                          | Price   | Selar listing               |
| ------------------------------------- | ------- | --------------------------- |
| Generative AI & Large Language Models | ₦12,500 | https://selar.co/7y3p686641 |
| Artificial Intelligence               | ₦12,500 | https://selar.co/m57747749u |
| Data Science & Analytics              | ₦9,900  | https://selar.co/42p1977761 |
| Cybersecurity Foundations             | ₦8,900  | https://selar.co/79fkyl8824 |
| Python Programming                    | ₦7,900  | https://selar.co/9347631j37 |

**Wave 2**

| Course guide               | Price  | Selar listing               |
| -------------------------- | ------ | --------------------------- |
| Machine Learning           | ₦7,500 | https://selar.co/9722995ha1 |
| Web Development            | ₦6,500 | https://selar.co/477xx7tg47 |
| Data Engineering & SQL     | ₦6,500 | https://selar.co/74j9a1dvf5 |
| Cloud & DevOps             | ₦6,500 | https://selar.co/5t41y06736 |
| Digital Marketing & Growth | ₦2,500 | https://selar.co/899e5099f5 |

**Wave 3 — vendor-aligned, hot demand (live on Selar)**

| Course guide                                 | Price   | Selar listing                                              |
| -------------------------------------------- | ------- | ---------------------------------------------------------- |
| Microsoft Azure Solutions Architect          | ₦12,500 | [https://selar.co/dm90995175](https://selar.co/dm90995175) |
| NVIDIA Generative & Agentic AI in Production | ₦12,500 | [https://selar.co/95991v9129](https://selar.co/95991v9129) |
| Cisco CCNA                                   | ₦9,900  | [https://selar.co/1u3b919110](https://selar.co/1u3b919110) |
| Microsoft Azure Fundamentals                 | ₦6,500  | [https://selar.co/m747725t70](https://selar.co/m747725t70) |
| NVIDIA AI Foundations                        | ₦5,900  | [https://selar.co/9541995zez](https://selar.co/9541995zez) |

**Wave 4 — vendor-aligned, full beginner-to-expert catalog (live on Selar)**

| Course guide                          | Price   | Selar listing                                              |
| ------------------------------------- | ------- | ---------------------------------------------------------- |
| Cisco CCNP Cybersecurity              | ₦11,900 | [https://selar.co/1507nkf757](https://selar.co/1507nkf757) |
| IBM watsonx AI Solutions              | ₦9,500  | [https://selar.co/1t34057u09](https://selar.co/1t34057u09) |
| Microsoft Azure Administrator         | ₦8,900  | [https://selar.co/609678419u](https://selar.co/609678419u) |
| NVIDIA AI Infrastructure & Operations | ₦8,900  | [https://selar.co/1b07691n57](https://selar.co/1b07691n57) |
| IBM Data Science Foundations          | ₦6,500  | [https://selar.co/c0557q110k](https://selar.co/c0557q110k) |
| Cisco CCST Networking                 | ₦4,900  | [https://selar.co/6577110401](https://selar.co/6577110401) |
| IBM AI Literacy                       | ₦2,500  | [https://selar.co/7316913lci](https://selar.co/7316913lci) |

All 22 course guides are now live on Selar (waves 1–4), sold across Cisco, Microsoft, NVIDIA, IBM and the original ISA curriculum.

**Buyer flow:** Selar checkout → automatic redirect to `/unlock?product=<slug>-selar` → buyer signs in with the same verified e-mail used to pay (or enters an access code) → the guide downloads from `/api/v1/selar/download/<slug>`, which returns 401/403 unless the buyer's unlock is recorded. The public `/store` lists only products with a Selar link; it never exposes the PDFs.

## Credentials and the 100% completion rule

Every credential a course can award is visible on the **Credentials** page from day one, together with the
learner's exact progress toward it. Nothing is issued before the course is **100% complete**, which the server
computes from a single source of truth (`src/server/modules/completion.ts`): every lesson completed **and**
every quiz, test and exam passed.

The **credential gallery** (`/credentials#gallery`) shows the real artwork of every badge and certificate every
published course awards — module badges, beginner, associate and expert-level certificates, certificates of
completion and the Expert Certificate — as locked previews for visitors and with live progress, serials and
"Claim certificate" actions for signed-in learners. It is backed by the public `GET /api/v1/credential-catalog`
endpoint (`src/server/modules/credential-progress.ts`); signed-in visitors see their own progress in the same
catalogue. Tabs filter by credential type and a selector filters by course.

Certificates and badges use a classic, international-standard design: ivory paper, navy and gold engraved borders
with guilloche bands and corner flourishes, serif typography, a foil seal with ribbon, two signature blocks, the
credential ID, validity dates and a QR code linking to public verification. The on-screen artwork
(`web/src/components/CertificateArtwork.tsx`, `BadgeArtwork.tsx`) and the PDF (`renderCertificatePdf` in
`src/server/modules/credentials.ts`) share the same layout, so the preview is what the learner receives.

| Credential                      | Awarded for                                                                               | Scope      |
| ------------------------------- | ----------------------------------------------------------------------------------------- | ---------- |
| Certified badge                 | One badge per module: all lessons + all module quizzes/tests                              | Module     |
| Level badge                     | Every module in a level at 100%                                                           | Level      |
| Beginner certificate            | Beginner level at 100%, including the level exam                                          | Level      |
| Associate certificate           | Intermediate level at 100%, including the level exam                                      | Level      |
| Expert level certificate        | Expert level at 100%, including the level exam and capstone                               | Level      |
| Certificate of completion       | Whole course at 100%: every lesson, quiz, test and exam                                   | Course     |
| Expert certificate              | Certificate of completion plus the Expert upgrade (recommended for internship completion) | Course     |
| Internship certificate + letter | Mentor-confirmed internship completion, unlocked credential pack                          | Internship |

The tracker is exposed read-only at `GET /api/v1/me/credential-progress`; certificates are only ever written by
the gated issue functions in `certificates.ts`, which re-evaluate completion on every request. Certificates are
Open Badges 3.0-shaped JSON-LD signed with Ed25519 and carry the academy branding and logo on the PDF.

## How learning works

1. **Discover** — browse the catalog, filter by level or credential, preview the first lesson of any program for free.
2. **Enrol** — create an account, verify your email and accept the terms; enrolment is recorded server-side (or buy on Selar and unlock).
3. **Learn** — work through lessons with progress tracking and "Continue learning" on the dashboard.
4. **Check** — complete every lesson and pass every module quiz, test and level exam to unlock certified badges.
5. **Prove it** — at 100% completion the associate, completion and expert certificates are issued as a PDF with a QR code anyone can verify at `/verify/<id>`.
6. **Apply** — apply to internships listed on the site; staff review applications and notify applicants by email.

## Features

- **Accounts & security** — email/password with scrypt hashing, email verification, password reset, invitations, consent records, login rate limiting and lockout; verification links can be copied from the outbox when no mail provider is set.
- **Sessions & roles** — database-backed opaque sessions, `__Host-` HttpOnly cookies, CSRF tokens, Origin checks, server-side revocation; `learner`, `instructor`, `admin`, `owner`.
- **Learning** — programs, levels, modules, lessons, quizzes, exams, projects, feedback and progress.
- **Selar store** — storefront, verified buyer unlock, access codes, digital downloads, refund revocation.
- **Credentials** — module/level/program/skill badges, certificate PDFs, public verification, Ed25519-signed JWS, revocation.
- **Internships** — listings, applications, review workflow, internal notes, CSV export; learners never pay to apply.
- **Monetization** — Pro membership via Stripe Checkout and Customer Portal, mentor-led cohorts with scholarship seats, employer workspace and sponsorship invoices, USDT payments (TRC20/BEP20), revenue dashboard.
- **AI learning coach** — optional OpenAI-compatible coach with per-plan daily quotas.
- **Staff MFA** — TOTP two-factor authentication with recovery codes.
- **Admin** — program and lesson editor, JSON/YAML import/export, users and roles, badges, audit log, email outbox, certificate revocation, xAPI export.
- **Privacy** — account data export and deletion (GDPR-style), with anonymous revocation records retained for credential integrity.
- **Email** — durable outbox with retries; console, memory, Resend (HTTPS) and SMTP drivers.
- **Accessibility** — keyboard navigation, skip link, visible focus, ARIA live regions, reduced motion, axe-core scans in CI.

## Architecture

```mermaid
flowchart LR
  B[Browser<br/>React 19 + Vite] -->|/api/v1 JSON<br/>CSRF header, cookie session| API[Fastify 5 API<br/>Zod validation, rate limits]
  API --> PG[(PostgreSQL 16<br/>SQL migrations)]
  API --> OB[Email outbox] --> R[Resend / SMTP]
  API --> ST[Stripe Checkout<br/>+ webhooks]
  API --> PDF[PDFKit + QR<br/>Ed25519 JWS]
  S[Selar<br/>checkout + redirect] -. buyer pays .-> B
  API --- D[Docker image on Render<br/>serves SPA + API]
```

```text
content/programs/*.yaml   ← curriculum source of truth
src/shared/               ← Zod schemas, DTOs, constants shared by API and web
src/server/               ← Fastify API, modules, db, security, email, payments, selar
web/src/                  ← React SPA (pages, components, api client)
migrations/               ← ordered SQL migrations (applied at boot)
tests/ · e2e/             ← Vitest integration tests · Playwright E2E
docs/                     ← architecture, API, operations, security, Selar setup
```

The server serves the built SPA and the API from one container (`Dockerfile`). Migrations run at boot; `SEED_ON_BOOT` imports the curriculum into an empty database and `CONTENT_SYNC_ON_BOOT` re-imports published programs when the YAML changes. `/healthz` is a liveness probe and `/readyz` a readiness probe (database check). See [Architecture](docs/ARCHITECTURE.md).

## Technology stack

| Layer              | Implementation                                                              |
| ------------------ | --------------------------------------------------------------------------- |
| Runtime / language | Node.js 22, TypeScript 5.9 (strict)                                         |
| API                | Fastify 5, Zod, `@fastify/helmet`, `@fastify/rate-limit`, `@fastify/cookie` |
| Client             | React 19, React Router 7, Vite 7, TanStack Query, React Hook Form           |
| Database           | PostgreSQL 16, SQL migrations, `pg` connection pool                         |
| Auth               | scrypt passwords, opaque cookie sessions, CSRF tokens, TOTP MFA             |
| Credentials        | `jose` (Ed25519/EdDSA), PDFKit, QR codes                                    |
| Commerce           | Selar (store), Stripe Checkout (Pro, cohorts, certificates), USDT           |
| Testing / QA       | Vitest, Playwright + axe-core, ESLint, Prettier, custom security probes     |
| Deployment / CI    | Render (Docker + PostgreSQL), GitHub Actions                                |

## Getting started

**Prerequisites:** Node.js 22+, npm 10+, PostgreSQL 16 (local or Docker).

```bash
git clone https://github.com/Belloblaze-web3/intelligencesystems-live.git
cd intelligencesystems-live
npm install && npm --prefix web install
cp .env.example .env          # set a random APP_SECRET (32+ chars)
```

With PostgreSQL running on Linux:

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
| `CONTENT_SYNC_ON_BOOT=true`                    | Re-import published programs when `content/` changes      |

Generate secrets with `npm run gen:keys`. The Selar store needs no extra variables: Selar links are entered in Admin → Selar store. See [Operations](docs/OPERATIONS.md).

## Deployment (Render)

The service is deployed from this repository with Render's Docker runtime (Oregon, branch `main`, auto-deploy on push):

| Setting   | Value                                                                                     |
| --------- | ----------------------------------------------------------------------------------------- |
| Service   | `intelligencesystems-live` — Dockerfile `./Dockerfile`, free plan, URL on `.onrender.com` |
| Database  | Render PostgreSQL 16                                                                      |
| Health    | `/healthz` (liveness), `/readyz` (readiness, includes DB)                                 |
| On boot   | Migrations, first-boot curriculum import, content sync                                    |
| Blueprint | [`render.yaml`](render.yaml) documents the environment for new environments               |

After deploying: `PROD_URL=https://intelligencesystems-live.onrender.com npm run verify:prod`.

> **Free-plan notes:** the web service sleeps after inactivity (first request is slow), free PostgreSQL expires after 30 days and has no backups, and outbound SMTP ports are blocked — use Resend for email. Upgrade before you rely on it.

**Launch checklist**

- [x] Selar storefront, buyer unlock and access codes live
- [x] Create the 10 Selar course-guide products and link them in the store (see [Selar launch](#selar-launch))
- [ ] Resend sending domain for verification and reset emails
- [ ] Bootstrap the owner account and enable `REQUIRE_STAFF_MFA`
- [ ] Subject-matter review of the 310 draft lessons and publish
- [ ] Upgrade to paid Render plans (always-on, DB backups)

## Scripts

| Command                                           | Purpose                                     |
| ------------------------------------------------- | ------------------------------------------- |
| `npm run dev`                                     | API (watch) + Vite dev server               |
| `npm run build` / `npm start`                     | Build web + server / run production server  |
| `npm run check`                                   | Typecheck + lint + format check             |
| `npm test`                                        | Vitest unit + integration (real PostgreSQL) |
| `npm run test:e2e`                                | Playwright E2E (desktop + mobile)           |
| `npm run db:migrate` / `db:reset` / `db:seed`     | Database lifecycle                          |
| `npm run admin:create -- --email you@example.com` | Create/update a verified staff account      |
| `npm run content:validate` / `content:export`     | Validate or export program YAML             |
| `npm run verify:prod`                             | HTTP smoke checks against a deployed URL    |

## Testing and quality

CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs on every push and pull request:

| Gate                       | What it covers                                                                                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Lint / format / typecheck  | ESLint, Prettier, `tsc` for server and client                                                                                                                |
| Vitest (131 tests)         | Unit tests plus integration tests against a real PostgreSQL service, including the Selar store and unlock flow                                               |
| Playwright (50 tests)      | Registration → verification → enrolment → lessons → quizzes → dashboard → admin, axe-core scans, mobile project, bug-hunt and security regressions           |
| Docker                     | Builds the production image and boots it against PostgreSQL                                                                                                  |
| Security probe (44 checks) | Headers, TRACE/TRACK, path traversal, SQL injection, XSS, invalid JSON, oversized bodies, foreign Origin, CSRF, cookie flags, rate limiting, no stack traces |
| Route crawl                | 120 routes × 4 personas (anonymous, learner, admin, mobile) — no broken links, console errors or unnamed controls                                            |
| Dependency audit           | `npm audit` reports 0 vulnerabilities (root and web)                                                                                                         |

See [Testing](docs/TESTING.md).

## Security

- OWASP-aligned headers (CSP, HSTS in production, `nosniff`, frame denial, Permissions-Policy), strict Origin checks and CSRF tokens.
- Passwords hashed with scrypt; sessions are opaque and revocable; `__Host-` cookies; TOTP MFA for staff.
- All input validated with Zod; parameterized SQL only; lesson HTML sanitized; Selar access codes stored as SHA-256 hashes and shown once.
- Error responses never include stack traces; internal test hooks are disabled in production.

If you find a vulnerability, please follow our [security policy](SECURITY.md) — do not open a public issue.

## Roadmap

- [x] Professional rebuild: real accounts, enrolment, certificates, internships
- [x] Monetization: Pro, cohorts, employers, credential ladder, USDT
- [x] Academy store on Selar with verified buyer access
- [x] Accessibility, mobile polish and security regression suite
- [ ] Subject-matter review of the 310 draft lessons and publish
- [ ] Route-level code splitting and performance budget
- [ ] Native Selar webhooks to import buyers automatically

## Documentation

| Document                                                  | Contents                                       |
| --------------------------------------------------------- | ---------------------------------------------- |
| [Architecture](docs/ARCHITECTURE.md)                      | Modules, data model and request flow           |
| [API reference](docs/API.md)                              | Every endpoint, schema and DTO                 |
| [Selar store](docs/SELAR.md)                              | Selling courses, unlock flow, buyers and codes |
| [Monetization](docs/MONETIZATION.md)                      | Pro, cohorts, USDT, credential ladder          |
| [Operations](docs/OPERATIONS.md)                          | Deploy, email, Stripe, backups                 |
| [Content authoring](docs/CONTENT.md)                      | Writing and importing lessons                  |
| [Security](docs/SECURITY.md) · [Testing](docs/TESTING.md) | Security policy · test suites                  |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Run `npm run check && npm test` before opening a pull request.

## License

Proprietary and confidential. Copyright © 2026 Intelligence Systems Academy. All rights reserved. See [LICENSE](LICENSE). Certificates issued by the academy do not imply external accreditation.
