# Contributing

Thanks for helping improve Intelligence Systems Academy. This guide covers the workflow we expect for code, content, and documentation changes.

## Before you start

- Read the [architecture](docs/ARCHITECTURE.md), [security](docs/SECURITY.md), and [testing](docs/TESTING.md) docs.
- For substantial changes, open an issue first so we can agree on the approach.
- Never commit secrets. Use `.env` locally (ignored) and `.env.example` for the variable list.

## Local setup

```bash
npm ci && npm ci --prefix web
cp .env.example .env            # set a random APP_SECRET (32+ characters)
npm run local:db                # creates the isa role and isa_dev / isa_test databases
npm run db:migrate
npm run db:seed -- --published --demo
npm run dev                     # API on :3000, Vite on :5173
```

Node 22 is required (see `.nvmrc`).

## Workflow

1. Branch from `main`: `git switch -c feat/short-description`.
2. Keep commits focused and write clear messages.
3. Run the full local gate before opening a pull request:

   ```bash
   npm run check      # typecheck, lint, formatting
   npm test           # Vitest against a disposable PostgreSQL database
   npm run build
   npx playwright install chromium
   npm run test:e2e   # Playwright, desktop and mobile
   ```

4. Open a pull request using the template. Describe the change, how it was tested, and any user-facing or security impact.
5. CI must pass: lint/format/typecheck, content validation, Vitest, build, browser E2E, and the Docker smoke test.

## Pull request rules

- One topic per pull request.
- New API routes need Zod input validation, authentication/role checks, tests for 401/403/404/validation, and an entry in [docs/API.md](docs/API.md).
- New UI screens need accessible markup (labels, focus states, keyboard use) and should pass the axe-core scans in `e2e/smoke.spec.ts`.
- Database changes are new SQL files in `migrations/` with a monotonically increasing number. Never edit an applied migration; migrations are checksummed.
- Do not merge your own pull request without review unless you are a maintainer. `main` deploys to production on Render.

## Content

Curriculum lives in `content/programs/*.yaml`. See [docs/CONTENT.md](docs/CONTENT.md).

- Validate with `npm run content:validate` before committing.
- Imported lessons start as `draft` review status. Mark lessons `reviewed` in the admin editor only after subject-matter review.
- Do not copy copyrighted course material. Cite sources and keep claims accurate: certificates are academy-issued and are not externally accredited.

## Security

Please report vulnerabilities privately as described in [SECURITY.md](SECURITY.md). Do not open public issues for security problems.

## License

Contributions are accepted under the repository's proprietary license (see [LICENSE](LICENSE)).
