# Security Policy

## Reporting a vulnerability

Please report suspected vulnerabilities privately by email to **Belloblaze8@gmail.com**. Do not open a public GitHub issue, and do not test against the live service in ways that could affect real users' data.

Include:

- the affected page, API route, or component;
- steps to reproduce, with a proof of concept where possible;
- the impact you believe it has;
- any suggested fix.

We aim to acknowledge reports within 3 business days and to keep you updated while we investigate. Please give us reasonable time to fix the issue before public disclosure.

## Scope

In scope: this repository's code and the hosted service at https://intelligencesystems-live.onrender.com — authentication, sessions and CSRF, access control, the admin area, certificate issuance and verification, the Stripe webhook, content rendering, and email delivery.

Out of scope: findings that require access to a user's own account without any privilege escalation, automated scanner noise without a demonstrated impact, social engineering, physical attacks, and third-party services (Render, Resend, Stripe) — report those to the provider directly.

## What we already do

- scrypt password hashing, opaque database-backed sessions, `__Host-` HttpOnly Secure cookies, CSRF header checks, Origin checks, and login lockout.
- Strict Content Security Policy, HSTS, frame-ancestors none, nosniff, Permissions-Policy, and no framework banner.
- Zod validation on every input, parameterized SQL, DOMPurify sanitization of rendered Markdown.
- Route and global rate limits, production-only headers, and test hooks that are never registered in production.
- Signed Stripe webhooks with event deduplication, and Ed25519-signed credentials with public verification.
- Dependency audits (`npm audit` is clean at release time), CI security-relevant tests (`tests/security.test.ts`), and a production hardening probe (`docs/SECURITY.md`).

See [docs/SECURITY.md](docs/SECURITY.md) for the threat model and design decisions.

## Supported versions

Only the latest commit on `main` (the deployed version) is supported.
