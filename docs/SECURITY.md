# Security

This document describes implemented controls and their limits. The academy stores personal account and internship data, assessment records, and credentials. Deployment requires operational controls beyond application code. Delivery status and owner approval are described in [README](../README.md).

## Threat model

The primary trust boundary is the browser/API boundary. Anonymous visitors can read published content and submit internship applications. Authenticated learners access only their own records and enrolled learning paths. Staff can edit curriculum; admin/owner roles can access private operational data. PostgreSQL, mail providers, and Stripe are separate external trust boundaries.

Relevant threats are stolen passwords/session cookies, CSRF, XSS in authored Markdown, privilege escalation or insecure object access, account-enumeration attempts, application spam, spoofed Stripe webhooks, leaked signing keys, unsafe dependency updates, and accidental data loss. The deployment also depends on trusted proxy/TLS configuration and access control to the database and provider accounts.

## Implemented controls

| Control              | Implementation and scope                                                                                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Transport headers    | Helmet CSP/HSTS in production; HTTPS origin required; strict-origin-when-cross-origin referrer policy                                                                           |
| Cookies              | `__Host-isa_sid`, HttpOnly, Secure in production, SameSite=Lax, Path=/; development `isa_sid` is not Secure                                                                     |
| Sessions             | Random opaque tokens; only SHA-256 token hashes stored; 14/30-day expiry; database lookup requires active account                                                               |
| CSRF                 | Mutation requests carrying a session cookie require matching `x-csrf-token`; session-bound token is returned after login                                                        |
| Origin               | Supplied Origin on mutations must match configured origin by host; scheme is not separately compared here                                                                       |
| Passwords            | scrypt N=32768, r=8, p=1, random 16-byte salt, 64-byte derived key; shared password policy                                                                                      |
| Lockout              | Five failed checks lock for 15 minutes; successful login clears failures; nonexistent-email login runs dummy scrypt                                                             |
| Rate limits          | Memory-based per IP; global 300/minute, stricter auth/internship route limits; health exempt                                                                                    |
| Roles                | Server-side instructor/admin/owner guards and account-status checks; owner/self-demotion safeguards                                                                             |
| Email verification   | Enrolment, assessments, progress, projects, orders, and certificates require verified email                                                                                     |
| Input                | Zod body/query/path validation; JSON limit 1 MiB; UUID and slug validation                                                                                                      |
| SQL                  | Parameterised values and escaped LIKE patterns; dynamic ordering/columns use controlled code, not arbitrary SQL                                                                 |
| XSS                  | React text escaping; authored Markdown sanitised with DOMPurify, with iframe/object/form/style blocked                                                                          |
| Tokens               | Random 32-byte verification/reset/invite tokens; SHA-256 at rest; single-use lookup and expiry                                                                                  |
| Staff MFA            | TOTP (RFC 6238, 30 s, ±1 step) with 10 single-use recovery codes; codes hashed at rest; `REQUIRE_STAFF_MFA` blocks staff API routes until enrolled                              |
| Payments             | Stripe Checkout only (no card data touches the server); webhook signatures verified on the raw body; event IDs deduplicated                                                     |
| USDT                 | Public wallet address only; no private keys or seeds are stored. Learners submit a transaction hash; staff confirm on-chain. Amounts are server-computed, never client-supplied |
| AI coach             | Disabled unless an API key is configured; message quota per plan; learner text is sent to the configured provider                                                               |
| Analytics            | Event store keyed by random visitor ID; retention days configurable; funnel dashboard is staff-only                                                                             |
| Session revocation   | Login rotates sessions; logout deletes current; password change/reset deletes other sessions; admin suspension blocks access                                                    |
| Data export/deletion | Authenticated JSON export; password-confirmed deletion and anonymous credential serials                                                                                         |
| Payments             | Raw-body Stripe signature verification; event-ID deduplication; server-side checkout/order logic                                                                                |
| Email                | Durable outbox; escaped template values; secret headers redacted from Fastify logs                                                                                              |
| Errors               | Production input/conflict errors use safe messages; unexpected exceptions return generic 500                                                                                    |

The HTTP CSP permits scripts from self only, styles from self/inline, and frames only for specified YouTube/Vimeo origins. HSTS is one year, includes subdomains, and preload is false. Cross-origin embedder policy is disabled for video compatibility. The API sends `no-store`, and `nosniff`.

### Authentication limits

Anonymous POSTs without a session cookie do not require CSRF; SameSite=Lax reduces cookie-bearing cross-site requests. A non-cookie mutation with no Origin header is not independently rejected. Protect anonymous endpoints through rate limits, validation, and the honeypot.

Registration conflict responses disclose an existing email. Login distinguishes suspended/locked accounts from ordinary incorrect credentials, so public enumeration resistance is not universal. Password recovery uses the same response whether an account exists or not. Do not advertise this as a strict uniform-response account API.

Password checks are constant-time for equal-length derived values, with length comparison beforehand. There is no MFA/SSO, account-recovery administrator override, session-management IP/device restriction, or compromised-password/HIBP check. The common-password denylist is small. Passwords are not kept in per-user history; only equality with the current password is checked on self-service change.

### Production database and proxy settings

`PG_SSL_MODE=require` encrypts transport but sets `rejectUnauthorized:false`; it does **not** validate the database server certificate. Use `verify-full` and a trusted CA configuration for certificate verification. Local development defaults to disabling TLS. Restrict database/provider access and use separate credentials for tests, deployment, and backup operations.

`TRUST_PROXY=true` is the default and Render is the intended deployment. Trust only intended proxies; do not expose the application directly with untrusted clients controlling forwarded IP headers. HSTS assumes the app owns its deployment domain and its HTTPS subdomains. A custom domain requires matching `APP_ORIGIN`, cookie/verification links, issuer URLs, and HTTPS configuration.

## Credentials and verification

Credentials use Ed25519/EdDSA CompactSign with a single `kid=isa-signing-key-1`. Production requires a valid private Ed25519 JWK in `CREDENTIAL_SIGNING_JWK`. The issuer endpoint exposes public JWK metadata only, not private `d`. Development generates `tmp/dev-signing-key.json`; never use that temporary key for real credentials.

The default certificate lifetime is two years. PDF download and registry status check database eligibility, revocation, and expiry. The `/verify/:serial/vc` route returns the stored proof; it does not reject an expired/revoked credential or perform an on-request registry transaction for that proof. A valid cryptographic signature does not by itself prove current registry status. External verifiers should validate the signature, issuer, expiry, subject, and separately check `/verify/:serial`.

The current issuer has one key ID and no retired-key JWKS or automated rotation. Replacing the JWK breaks verification of previously signed credentials under the new key. Keep the original public JWK available to external verifiers; see [Operations](OPERATIONS.md) for the planned versioned-key approach. There is no renewal route or automated re-signing.

The JWS/VC format is Open Badges 3.0-shaped and uses JSON-LD/VC context URLs. No standards-conformance certification or complete credential-schema conformance test suite is claimed.

## Privacy and data retention

`GET /me/export` returns the user's profile, consents, learning/progress/assessment data, badges, certificate metadata, xAPI statements, and matching internship applications. `DELETE /me` requires the password. It deletes sessions, tokens, enrolment/progress, quiz attempts, project submissions, feedback, badge awards, xAPI statements, and certificates. The user becomes `deleted` with a synthetic email and no password/handle. Linked internship applications are anonymised, and serial-only revocation records retain `account deleted`.

Account deletion is not immediate erasure of every historical copy. The `audit_log` actor foreign key may become null and older records are not rewritten. Database dumps, backups, provider logs, and recipient mailboxes can retain prior data until their retention policies expire. Maintain a documented retention schedule, backup expiry, restricted staff access, and a process for legal/safety holds and related records. No automatic retention sweep is implemented.

Consent versions and decisions are recorded at registration. There is no public self-service consent-history editing endpoint or marketing-unsubscribe workflow; an owner-approved support process is needed. Do not claim full GDPR compliance, DPA accreditation, or an audited data-processing program. The export/delete features are application capabilities, not a legal certification.

IP addresses are HMAC-SHA-256 hashed with `APP_SECRET` and truncated; the secret is not used to encrypt the IP value. User-agent values can remain in session records. Outbox bodies include email content, and application/staff notifications may include applicant contact details. Restrict mail and database access accordingly.

## Secrets and operational controls

Keep `.env` out of source control. Use `npm run gen:keys`; store `APP_SECRET` and the private JWK in the deployment's secret manager. Back up the JWK separately and retain old public keys before rotation. Back up database dumps with encryption. Rotate provider/database credentials if exposed; do not log or commit them.

Generate secrets locally, not inside untrusted chat/tool output. Remove bootstrap owner email/password immediately after first boot; they are reused only while no owner exists, but should not remain in configuration. Remove test-hook tokens from any non-test/production environment. Production rejects test hooks at configuration load.

`APP_SECRET` rotation changes IP-hash keying and is not a session-revocation operation. Existing opaque sessions remain valid until explicitly revoked. Delete session rows or use account/password revocation when an incident requires immediate logout; see [Operations](OPERATIONS.md).

Audit logging is best effort: write failures are logged and do not roll back the business action. It is not immutable, externally witnessed, or complete for every action. `recordStatement` stores local xAPI-shaped data; this is not a remote Learning Record Store or an external audit guarantee.

The outbox avoids silently dropping a queued message, but email enqueue and the original account/application transaction are not one atomic transaction across every operation. Delivery is at-least-once; retries, provider acceptance, or process crashes can produce duplicates. There is no guaranteed email-delivery SLA.

## Dependency updates and reporting

[`.github/dependabot.yml`](../.github/dependabot.yml) enables weekly npm updates for `/` and `/web`, up to five open PRs each, plus monthly GitHub Actions and Docker updates. Review dependency changes and run the CI checks in [Testing](TESTING.md); Dependabot is configured, not proof of continuous vulnerability-free status.

Report suspected vulnerabilities privately to **internships@intelligencesystems.in**. This is the repository's placeholder support/notification contact; the owner should replace it with a monitored security-reporting mailbox before launch. Include affected route/version, reproducible impact, and non-sensitive evidence. Do not submit passwords, session tokens, private JWKs, or applicant data. No bug bounty, response SLA, or dedicated security team is claimed.

## Claims and standards scope

No SOC 2, ISO 27001, ISO certification, independent penetration-test clearance, or accreditation is claimed. Framework references in program content are educational alignment or design principles, not certification of the platform or learner. The website/certificate does not confer professional licensure or external recognition.

Playwright axe-core scans (`e2e/smoke.spec.ts`) assert zero serious or critical violations on the home, catalog, program, login, register, verify and dashboard pages on desktop and mobile. That is automated baseline coverage, not a complete WCAG audit or certification. Content authors must supply meaningful resource/video alternatives and accessible project instructions; see [Content](CONTENT.md).

Related documentation: [Architecture](ARCHITECTURE.md), [API](API.md), [Operations](OPERATIONS.md).
