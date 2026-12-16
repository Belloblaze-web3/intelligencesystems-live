# Operations

Use a disposable database for development/tests and a managed PostgreSQL service with backups for production. The implementation is on `rebuild/professional-v2`, awaiting owner approval; it has not been deployed. `render.yaml` deploys `main`. See [README](../README.md), [API](API.md), and [Security](SECURITY.md).

## Environments and configuration

| Environment | Intended use              | Important defaults                                           |
| ----------- | ------------------------- | ------------------------------------------------------------ |
| development | Local work                | Port 3000, Vite 5173, non-Secure cookie, console mail        |
| test        | Vitest and Playwright E2E | Memory mail, test hooks with `TEST_HOOKS_TOKEN`, silent logs |
| production  | Real accounts/data        | HTTPS origin, Secure cookie, HSTS/CSP, SSL database required |

Use [`.env.example`](../.env.example) as the variable index. Production requires `DATABASE_URL`, HTTPS `APP_ORIGIN`, `APP_SECRET` of at least 32 characters, and `CREDENTIAL_SIGNING_JWK`. Development accepts a 16-character app secret, but use a random one. Production rejects test hooks.

`PG_SSL_MODE` defaults to `disable` in development/test and `require` in production; use `verify-full` for verified managed certificates. `PG_POOL_MAX` defaults to 10. `TRUST_PROXY` defaults to true, so deploy behind the intended trusted reverse proxy. `LOG_LEVEL` defaults to info, except silent in tests. `WEB_DIST_DIR`/`MIGRATIONS_DIR` point to built assets and SQL files.

`ENABLE_REGISTRATIONS=false` closes public signup. `CONTENT_BETA_BANNER=true` displays draft-content notices. `SUPPORT_EMAIL` defaults to `internships@intelligencesystems.in`; `ADMIN_NOTIFICATION_TO` controls application/staff notification recipients.

## Local development and database maintenance

```bash
npm install
npm --prefix web install
cp .env.example .env
# Set APP_SECRET and APP_ORIGIN=http://localhost:5173.
sudo service postgresql start
npm run local:db
npm run db:migrate
npm run db:seed -- --published --demo
npm run dev
```

`local:db` uses `sudo -u postgres` and creates role `isa` with password `isa`, plus `isa_dev` and `isa_test`. Provide an existing PostgreSQL `DATABASE_URL` if that setup is unavailable. CLI database tools default to `postgres://isa:isa@localhost:5432/isa_dev` unless `DATABASE_URL` is set.

`npm run db:migrate` applies migrations with an advisory lock, checksum tracking, and transactions. The running server also applies migrations automatically before it listens. There is no down-migration command. Do not edit an already-applied migration; add a new migration instead.

`npm run db:reset` drops and recreates `public`, then migrates again. It refuses `NODE_ENV=production`, but destructive tools must still use the correct database URL. Never run reset or test setup against production.

## Content seeding and first owner

Validate programs first:

```bash
npm run content:validate -- content/programs
npm run db:seed -- --published --reviewed
```

CLI status defaults to draft; `--published`, `--review`, or `--draft` chooses program status. `SEED_STATUS` supplies the default when no status flag is present. `--reviewed` (or `SEED_REVIEWED=true`) marks lessons reviewed. Obtain subject-matter review before using that flag; see [Content](CONTENT.md).

The same CLI imports special badges and internship roles. Upserts preserve existing records; omitted descendants are not automatically deleted. It is not a full content synchronization or rollback mechanism.

`SEED_ON_BOOT=true` imports published programs, special badges, and internships only when `programs` is empty. On-boot import does **not** pass `reviewed: true`: all imported lessons remain draft until staff review them. There is no file-watcher/redeploy sync for later content edits.

Create a verified staff account without putting a password on a command line:

```bash
ADMIN_EMAIL=owner@example.com ADMIN_NAME='Academy Owner' \
ADMIN_PASSWORD='<strong-password>' ADMIN_ROLE=owner npm run admin:create
```

The script uses `--email`, `--password`, `--name`, `--role` or the corresponding `ADMIN_*` variables, updates an existing matching account, and requires at least 10 password characters. It prints the resulting email/role, not a password hash. Prefer Render bootstrap below for an empty deployment.

## Generate and retain secrets

```bash
npm run gen:keys
```

The output contains a random `APP_SECRET` and private Ed25519 JWK JSON. Paste them directly into the deployment secret manager, not into Git, screenshots, logs, or documentation. Store a secure offline backup of the JWK. Retain it even after signing-key rotation: certificates signed with it need that public key to verify externally.

`APP_SECRET` signs no credential; changing it changes the key used to hash IP addresses. Existing sessions continue until expiry/revocation. See the incident procedure below.

## Render deployment

1. After owner approval, merge the reviewed branch into `main`. Confirm the Render workspace, service, database, region, and plan before creating resources. Do not deploy the unapproved branch through a production alias.
2. Create/sync [`render.yaml`](../render.yaml). It defines `intelligencesystems-live`, free Oregon Node web service, free Oregon `academy-db`, build `npm ci && npm ci --prefix web && npm run build`, start `npm start`, and `/readyz` health checks. Blueprint deploys follow `main` automatically.
3. Confirm generated `APP_SECRET`, `APP_ORIGIN=https://intelligencesystems-live.onrender.com`, `DATABASE_URL`, `PG_SSL_MODE=require`, and `SEED_ON_BOOT=true`. Preserve the generated app secret; a later redeploy must not replace it casually.
4. Generate keys locally. Set `CREDENTIAL_SIGNING_JWK`, `RESEND_API_KEY`, and `MAIL_FROM` in the Render dashboard. `MAIL_FROM` must use an approved/verified mail domain; use `MAIL_DRIVER=resend` explicitly if desired.
5. Before first boot, set `BOOTSTRAP_OWNER_EMAIL` and a strong `BOOTSTRAP_OWNER_PASSWORD`. Both must be present. It creates a verified owner only when no owner exists. Remove both variables immediately after the first successful boot and verify the owner can sign in.
6. Wait for migration/content bootstrap and healthy `/readyz`. Open the app and content studio. Review/approve draft lessons before declaring curriculum production-ready. Verify badge SVGs and internship data were seeded; invalid content can fail startup.
7. Run production checks:

```bash
PROD_URL=https://intelligencesystems-live.onrender.com npm run verify:prod
```

The script checks health/readiness, meta/catalog/internships, unknown certificate status, unauthenticated `/me`, security headers, and HTTPS target. It does not test login, checkout, mail delivery, or a real certificate. Complete those flows separately after configuration.

Render free services have no shell. For additional CLI seeding or one-off recovery, use a supported paid one-off execution environment or a paid plan; do not pretend an absent shell exists. The current free database was created in December 2026; Render's dashboard shows a deletion date (expected around 2027-01-14) if the plan is not upgraded. Upgrade to paid PostgreSQL before then.

## Docker

```bash
docker build -t isa:local .
docker run --rm --name isa -p 3000:3000 \
  -e NODE_ENV=production \
  -e APP_ORIGIN=https://academy.example.com \
  -e DATABASE_URL='postgres://user:password@database-host:5432/isa' \
  -e PG_SSL_MODE=require \
  -e APP_SECRET='<random-32-plus-character-secret>' \
  -e CREDENTIAL_SIGNING_JWK='<private-ed25519-jwk-json>' \
  isa:local
```

The image runs as non-root `app`, contains server/migrations/content/badge assets/client build, and checks `/readyz` every 30 seconds. Configure real reverse-proxy HTTPS, a reachable PostgreSQL instance, and secrets before production use. For a plain local development image, use `NODE_ENV=development`, `APP_ORIGIN=http://localhost:3000`, and a reachable database; the signer creates a temporary development JWK when none is provided.

## Email via Resend

Verify the sending domain in Resend, create an API key, then set `MAIL_DRIVER=resend`, `RESEND_API_KEY`, `MAIL_FROM`, and optionally `MAIL_REPLY_TO`/`SUPPORT_EMAIL`. The HTTPS API avoids outbound SMTP restrictions. Free Render blocks SMTP ports 25, 465, and 587.

If a provider driver is selected without its required API key/host, startup fails. Console mail logs only metadata and does not deliver links. Memory mail works only inside one process. With console or provider failures, outbox rows remain pending/failed and the app still starts.

Default worker policy: every five seconds, batches of ten; ten attempts (three in tests); exponential backoff starting at 30 seconds, capped at one hour. Claimed rows are reserved for three minutes. Delivery is at-least-once and can duplicate after a crash following provider acceptance. Inspect `/admin/outbox`, retry failed rows, and do not send a second independent flush while investigating.

## Stripe configuration

Both `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` must be set to enable payments. Set a positive `priceCents` and matching three-letter currency in the admin program editor for paid access. The code creates Checkout sessions with Stripe inline `price_data`; it does not read Stripe Price IDs. No Price ID admin field or subscription integration exists.

In Stripe, register:

```text
https://<your-app-origin>/api/v1/webhooks/stripe/webhook
```

Store the endpoint signing secret as `STRIPE_WEBHOOK_SECRET`. Use Stripe test keys initially. Free programs enrol without checkout; a paid program returns payments-unavailable if the keys are missing. Do not set production price changes until Checkout and the webhook have been tested.

The server verifies the raw webhook signature, deduplicates event IDs, completes paid enrolment, and expires pending orders. A failed event is stored with an error and returns 500; replaying that already-recorded ID acknowledges a duplicate rather than rerunning the handler. Recovery requires a documented corrective process, not merely resending from Stripe. Pro membership, mentor-led cohorts, employer invoices and expert certificates are added to the same webhook through `src/server/modules/commerce.ts` (subscription, invoice, refund and checkout events are routed by metadata `kind`). Staff can list orders, refund an order from Admin -> Billing, and trigger `POST /api/v1/admin/stripe/reconcile` to re-check pending orders with Stripe. Use Stripe test keys first; development Stripe CLI forwarding (`stripe listen`) is optional tooling.

## Backups, restore, and secrets retention

Free PostgreSQL has no backups and expires about 30 days after creation. Upgrade before launch. A paid database's platform backups still need an off-provider recovery plan. `scripts/db-backup.sh` writes a gzip dump plus SHA-256 checksum with a retention window; copy the output off-site (S3/R2) and run it from a scheduled job:

```bash
DATABASE_URL=postgres://... BACKUP_DIR=/var/backups/isa bash scripts/db-backup.sh
```

Create an encrypted external custom-format dump and retain the signing-key/application-secret backups separately:

```bash
pg_dump "$DATABASE_URL" --format=custom --file=backup.dump
```

Use a protected destination and encrypt it with the organization's approved tooling. Content YAML and admin exports are not database backups. Track dump dates, migration version, and retention.

To restore, stop app writes, isolate/repair the target database, then use a compatible PostgreSQL client:

```bash
pg_restore --clean --if-exists --no-owner --dbname="$DATABASE_URL" backup.dump
```

Validate owner accounts, enrollment/progress counts, certificates, and mail outbox before reopening traffic. Reinstall the same signing key for verification continuity. Database backup/restore does not reset sessions; explicitly revoke sessions if credentials may have leaked. Rotate exposed provider/database passwords through their respective systems.

## Monitoring and incidents

Pino emits JSON logs, including request IDs. Request ID can be supplied in `x-request-id` or is generated as a UUID. Cookie, CSRF, authorization, test-hook, and Stripe signature headers are redacted. Logs may still contain operational/user context; restrict access and define retention. No APM, alerting, or automated incident pager is configured.

Use `/healthz` for process liveness and `/readyz` for database readiness. Neither checks Resend, Stripe webhook health, certificate signing, or content quality. Monitor failed outbox rows, migration/startup failures, webhook errors, and security headers. Admin audit/stats/outbox views provide operational evidence but are not immutable external monitoring.

For suspected session/secret compromise:

1. Preserve relevant logs/evidence without collecting passwords or full tokens. Suspend affected accounts and revoke suspected credentials/provider keys as appropriate.
2. Rotate `APP_SECRET` and redeploy to stop new identifiers using the old secret. This does **not** sign everyone out: the database lookup uses SHA-256 session tokens, not an app-secret-derived session key. To revoke every login, explicitly execute `DELETE FROM sessions;` through an authorized, backed-up database connection, or revoke accounts individually. Tell affected users to reset passwords.
3. Generate a replacement `CREDENTIAL_SIGNING_JWK` only with a planned key-rotation procedure. The current implementation has one hard-coded key ID and no retired-key JWKS. Existing JWS credentials fail external verification under the new key unless old public keys remain available to verifiers. Registry verification still reflects current database state. A versioned multi-key approach is planned.
4. Rotate exposed Resend/database secrets, inspect failed outbox delivery, and notify affected parties through the owner's incident/legal process. Do not publish applicant data in an incident ticket.

## Monetization operations

Product catalogue, prices and the credential ladder are in [Monetization](MONETIZATION.md); prices live in `src/shared/pricing.ts`.

| Setting                                                                                             | Effect when set                                                                                                                                                                           |
| --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO_MONTHLY`, `STRIPE_PRICE_PRO_ANNUAL` | Enables Pro (US$5.99/month or US$39/year), cohorts, expert certificates and employer invoices. Without keys the checkout routes return 503 and free courses keep working.                 |
| `STRIPE_PORTAL_CONFIGURATION_ID`, `STRIPE_TAX_ENABLED`                                              | Optional Customer Portal layout and Stripe automatic tax.                                                                                                                                 |
| `USDT_WALLET_ADDRESS`, `USDT_NGN_RATE`, `USDT_NETWORK`, `USDT_EXPLORER_TX_URL`                      | Enables USDT credential payments. Amount = ceil(naira / rate) USDT, rounded up to the cent. The default example rate (₦1,550/USDT) quotes ₦39,000 as 25.17 USDT and ₦15,000 as 9.68 USDT. |
| `REQUIRE_STAFF_MFA`                                                                                 | Blocks instructor/admin/owner API routes (403 `mfa_required`) until the staff member enrols TOTP MFA. Turn it on only after the owner has enrolled.                                       |
| `AI_COACH_API_URL`, `AI_COACH_API_KEY`, `AI_COACH_MODEL`, `AI_COACH_MAX_OUTPUT_TOKENS`              | Enables the in-lesson coach (OpenAI-compatible). Quota: 5 messages/day free, 100/day Pro.                                                                                                 |
| `EMPLOYER_FEES_ENABLED`, `EMPLOYER_PLACEMENT_FEE_CENTS`                                             | Charges employers for placements (off during launch; employers get six months free).                                                                                                      |
| `SEO_CANONICAL_ORIGIN`                                                                              | Canonical URL used in metadata and the sitemap.                                                                                                                                           |

### USDT credential payments (Expert Certificate, internship pack)

USDT is collected manually; the server never stores private keys. The learner chooses Expert Certificate (US$29 by card or the naira equivalent in USDT) or the internship pack (₦15,000) after a placement is completed, creates a request, pays to `USDT_WALLET_ADDRESS`, and submits the 64-hex transaction hash. A learner payment is **not** released automatically: staff confirm it in Admin -> USDT payments after checking the block explorer. Daily reconciliation query (read-only):

```sql
SELECT p.id, p.kind, p.amount_cents, p.status, p.tx_hash, p.created_at, u.email
FROM usdt_payments p JOIN users u ON u.id = p.user_id
WHERE p.status IN ('awaiting_payment','submitted')
ORDER BY p.created_at;
```

Confirm only when the hash exists on-chain, is the right network, has enough confirmations, and the amount and recipient match. Confirmation issues the Expert Certificate or unlocks the internship certificate and the letter of recommendation PDF; the learner receives an email. Reject with a note when the payment is missing or wrong. A learner may resubmit a hash; a hash can only be attached to one request. If volume grows, replace manual review with a TRON/BEP20 watcher that calls the same confirmation path.

### Staff MFA rollout

1. Each owner/admin opens Dashboard -> Security and enrols an authenticator app; store the recovery codes offline.
2. Verify a test login completes the second step (`POST /api/v1/auth/mfa`).
3. Only then set `REQUIRE_STAFF_MFA=true` and redeploy. Recovery codes are single-use; reissue with the password + code.

### Internship credential pack

After Admin -> Placements -> complete (with `issueCredential`), the learner sees the internship certificate and a locked letter of recommendation. The letter PDF (`/verify/:serial/recommendation`) returns 402 until the pack is paid. Interns never pay to apply; the fee covers the certificate and mentor letter only.

## Email verification without a mail provider

Production only delivers email when `RESEND_API_KEY` (and a verified `MAIL_FROM` domain) or `SMTP_HOST` is set. Until then the app runs with the console driver: the admin overview shows an "Email delivery is off" banner and no message leaves the server. Verification still works through staff:

1. **Admin -> People & access -> Manage access -> Resend verification email** re-queues the message for the learner.
2. **Admin -> Notification outbox** lists every queued message. Press **Copy link** on a learner's verification email and send the link by WhatsApp, SMS or email. The link opens the public verify page and verifies the learner immediately.
3. If a learner cannot receive the link, staff can use **Mark email as verified** in People & access (audited as `admin.user_verified`).
4. To deliver email automatically, add `RESEND_API_KEY` in Render (or set `MAIL_DRIVER=smtp` with SMTP settings) and verify the sending domain in Resend.

The same Copy link action works for password reset and invitation emails.

## Free-to-paid upgrade and limits

Switch the Render web service to the paid web plan and database to paid PostgreSQL through the dashboard after owner approval. The planning budgets are $7/month for the web service plus $6/month for PostgreSQL; confirm current pricing and region availability before purchase. Paid web removes sleep behavior; paid PostgreSQL provides a backup-capable service.

Other known limits: memory rate limits are per instance; a single signer key has no rotation history; versioned-key rotation is planned. Browser E2E and axe-core scans cover the main pages, but they are not a full WCAG certification. APP_SECRET rotation does not revoke existing sessions. Admin JSON/YAML export is not a lossless full backup. USDT confirmations are manual (no on-chain watcher), so staff must review the queue daily. Review these before relying on the deployment for paid or regulated use.

Related: [Architecture](ARCHITECTURE.md), [Security](SECURITY.md), [Content](CONTENT.md), [Testing](TESTING.md), [Monetization](MONETIZATION.md).

## Content sync on boot

Render's free plan has no shell, so content edits in `content/` never reached production after the first seed. `CONTENT_SYNC_ON_BOOT=true` (set in `render.yaml`) re-imports all published programs, special badges and internships on boot whenever a SHA-256 hash of `content/programs/*.yaml`, `content/badges/special.yaml` and `content/internships.yaml` differs from the value stored in the `content_sync` table (migration 007). Learner progress is keyed by slugs and is preserved. Lesson review flags (`draft` / `reviewed`) are preserved too. Lesson text edited in Admin is overwritten by the file version, so edit files and open a PR for lasting changes. Set `CONTENT_SYNC_ON_BOOT=false` to freeze the database copy.
