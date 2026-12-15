# Intelligence Systems Academy

Intelligence Systems Academy is an online learning and certification application. A React client uses a Fastify API and PostgreSQL database for accounts, learning records, assessments, projects, and verifiable certificates.

## Delivery status

The implementation is on `rebuild/professional-v2`. The pull request is pending owner approval. It has not been deployed from this branch. `render.yaml` targets `main`; do not merge or deploy without owner approval.

The checked-in curriculum contains ten program definitions and 280 authored lessons (three levels per program, 90 modules, 90 module quizzes, 30 level exams, 10 capstones). Lessons are imported with review status `draft` and need subject-matter review in the admin editor. Quality gates: 83 Vitest tests against real PostgreSQL and 29 Playwright browser tests (desktop and mobile, axe-core accessibility scans).

## Implemented features

- Email/password accounts, email verification, password reset, invitations, and consent records.
- Database-backed sessions with HttpOnly cookies, CSRF protection, login lockout, password changes, and session revocation.
- Server-side roles: learner, instructor, admin, and owner.
- Ten program definitions with beginner, intermediate, and expert levels, modules, lessons, module quizzes, and level exams.
- Preview lessons, verified-learner enrolment, saved progress, project submissions and review, and program feedback.
- Module, level, program, skill, and manual special badges.
- Level and professional certificate PDFs, public verification records, Ed25519-signed JWS credentials, and two-year validity.
- Public internship listings and applications; staff review, notes, archiving, and CSV export.
- Stripe Checkout and signed webhooks. Programs are free by default; paid access requires configured secrets and prices.
- Staff content editor, JSON/YAML import/export, user access management, badges, audit log, email outbox, xAPI exports, and certificate revocation.
- Account data export and deletion with anonymous credential-revocation records.

## Technology

| Layer          | Implementation                                        |
| -------------- | ----------------------------------------------------- |
| Runtime        | Node.js 22, TypeScript 5.9                            |
| API            | Fastify 5, Zod                                        |
| Client         | React 19, React Router 7, Vite 7, TanStack Query      |
| Database       | PostgreSQL, SQL migrations, `pg` pool                 |
| Authentication | scrypt passwords, opaque cookie sessions, CSRF        |
| Credentials    | `jose`, Ed25519/EdDSA, PDFKit, QR codes               |
| Email/payments | Durable outbox; console, memory, Resend, SMTP; Stripe |
| Tests/tools    | Vitest, Playwright/axe-core, ESLint, Prettier         |
| Deployment     | Render, Docker, GitHub Actions                        |

## Quick start

Requires Node.js 22, npm, and PostgreSQL.

```bash
npm install
npm --prefix web install
cp .env.example .env
```

Set a random `APP_SECRET` in `.env`. Do not reuse the example. The API uses port 3000 and Vite uses port 5173. Development `APP_ORIGIN` is `http://localhost:5173`; Vite proxies `/api` to the API.

On Linux with PostgreSQL running and access to the local `postgres` account:

```bash
sudo service postgresql start
npm run local:db
```

Alternatively set `DATABASE_URL` to an existing database. The local script creates role `isa` and databases `isa_dev` and `isa_test`. Its default credentials are for development only.

```bash
npm run db:migrate
npm run dev
```

Open <http://localhost:5173>. For published demo content in development:

```bash
npm run db:seed -- --published --demo
```

This creates verified users `learner@example.com` and `instructor@example.com`. The default password is `Learner-demo-2026!`; set `SEED_PASSWORD` to override it. Demo users are skipped in production. Seed status defaults to draft. Mark lessons reviewed only after subject-matter review; see [Content](docs/CONTENT.md).

## Scripts

| Command                                     | Purpose                                             |
| ------------------------------------------- | --------------------------------------------------- |
| `npm run dev`                               | API watch mode plus Vite                            |
| `npm run dev:server`, `npm run dev:web`     | Run one process                                     |
| `npm run build`                             | Typecheck/build web, compile server                 |
| `npm run build:web`, `npm run build:server` | Build one side                                      |
| `npm start`                                 | Start `dist/server/index.js`                        |
| `npm run check`                             | Typecheck, lint, formatting check                   |
| `npm run typecheck`, `npm run lint`         | Individual quality checks                           |
| `npm run format`, `npm run format:check`    | Format or check formatting                          |
| `npm test`, `npm run test:watch`            | Vitest once or watch                                |
| `npm run test:coverage`                     | V8 coverage                                         |
| `npm run test:e2e`                          | Playwright E2E (build first; starts its own server) |
| `npm run e2e:server`                        | Start the seeded E2E server on port 3100 manually   |
| `npm run db:migrate`                        | Apply pending migrations                            |
| `npm run db:reset`                          | Recreate public schema; non-production only         |
| `npm run db:seed -- [flags]`                | Import YAML and optional demo users                 |
| `npm run admin:create -- --email ...`       | Create/update verified staff account                |
| `npm run content:validate -- <paths>`       | Validate program YAML                               |
| `npm run content:export -- [slug] [dir]`    | Export database programs to YAML                    |
| `npm run local:db`                          | Create development/test databases                   |
| `npm run gen:keys`                          | Print secrets to the terminal                       |
| `npm run badges:images`                     | Generate SVG assets from database badges            |
| `npm run verify:prod`                       | HTTP production smoke checks                        |

## Configuration and testing

Start with [`.env.example`](/home/ubuntu/intelligencesystems-live/.env.example). Production requires PostgreSQL, HTTPS `APP_ORIGIN`, `APP_SECRET` of at least 32 characters, and an Ed25519 `CREDENTIAL_SIGNING_JWK`. Configure a verified mail provider before relying on invitations or account recovery.

`SEED_ON_BOOT=true` imports published programs only when the database has zero programs. Lessons remain draft unless separately marked reviewed. See [Operations](docs/OPERATIONS.md) for deployment, email, Stripe, backup, and incident procedures.

Vitest unit and integration tests need a disposable PostgreSQL database:

```bash
DATABASE_URL=postgres://isa:isa@localhost:5432/isa_test npm test
npm run check
```

The harness supports `TEST_DATABASE_URL` for non-default test databases. It recreates the public schema; never point it at production.

Playwright end-to-end tests cover the public site, registration/verification/reset, enrolment and lessons, quiz player, learner dashboard, admin screens, and axe-core scans on desktop and mobile. Run `npm run build && npx playwright install chromium && npm run test:e2e`. The suite starts `scripts/e2e-server.sh`, which resets a disposable `isa_e2e` database and seeds published programs, a demo learner, and an owner account. See [Testing](docs/TESTING.md).

## Deployment and documentation

[`render.yaml`](/home/ubuntu/intelligencesystems-live/render.yaml) defines a free Oregon web service and free PostgreSQL database. Migrations run on boot; `/readyz` is the health check. The free service sleeps and its database expires after 30 days without backups.

The Dockerfile builds a Node 22 image with the API, migrations, content, badge assets, and compiled React client. Deployment and production verification are in [Operations](docs/OPERATIONS.md).

- [Architecture](docs/ARCHITECTURE.md)
- [API reference](docs/API.md)
- [Operations](docs/OPERATIONS.md)
- [Security](docs/SECURITY.md)
- [Content authoring](docs/CONTENT.md)
- [Testing](docs/TESTING.md)

## License

Proprietary and confidential. Copyright © 2026 Intelligence Systems Academy. All rights reserved. See [LICENSE](/home/ubuntu/intelligencesystems-live/LICENSE) for permitted use and educational-content disclaimers. Certificates do not imply external accreditation.
