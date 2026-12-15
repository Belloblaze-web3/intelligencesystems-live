# Monetization: products, credentials and operations

This document describes what the academy sells, how money and credentials flow, and how staff operate the paid features. All prices live in one place, `src/shared/pricing.ts`, so the website, API and tests cannot drift apart.

## Product catalogue

| Product                    | Price                                              | Who pays                                                     | How                                                                                                                                                           |
| -------------------------- | -------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Self-paced programs        | Free                                               | —                                                            | Every lesson of all 10 programs is free. Quizzes, exams, badges and the certificate of completion are free.                                                   |
| Pro membership             | US$5.99 / month or US$39 / year                    | Learners (optional)                                          | Stripe Checkout; 100 AI coach messages a day instead of 5; 2 business-day capstone review target instead of 10.                                               |
| Mentor-led cohorts         | US$149 per 8-week cohort (default)                 | Learners (optional)                                          | Stripe Checkout. Half of each cohort's seats are reserved for sponsored scholarships.                                                                         |
| Expert Certificate         | US$29 by card or ₦39,000 by USDT                   | Learners who already hold the free certificate of completion | USDT payment request (TRC20 or BEP20) confirmed by staff, or Stripe when a price is configured. Issued automatically on confirmation.                         |
| Internship credential pack | ₦15,000 by USDT                                    | Interns after completing an internship                       | USDT payment request; the signed internship certificate PDF and the mentor's letter of recommendation stay locked (HTTP 402) until staff confirm the payment. |
| Internship placements      | Learners never pay                                 | Sponsors and employers                                       | Sponsor stipend plus academy fee; employer placement fee when `EMPLOYER_FEES_ENABLED=true`.                                                                   |
| Employer roles             | Launch partners free for 6 months, then paid plans | Employers                                                    | Employer workspace at `/employer`.                                                                                                                            |

Academy-issued credentials are training records. They are not accredited qualifications and the site says so on the credentials, policy and refund pages.

## Credential ladder

The ladder is driven by learner progress and by `CREDENTIAL_TIERS` in `src/shared/pricing.ts`.

1. **Digital badges** are awarded automatically when module quizzes and projects are completed. They are free.
2. **Certificates of completion** are issued when every lesson, level exam and the professional exam of a program are passed. Serial prefix `ISA-P-`. They are free and are the prerequisite for the Expert Certificate.
3. **Associate certificates** are issued for a completed **intermediate** level (foundations certificates keep the `level` kind and the `ISA-L-` prefix). Serial prefix `ISA-A-`. They are free.
4. **Expert certificates** are the premium paid credential. Staff or the USDT confirmation issues them only when the learner already holds the certificate of completion for that program. Serial prefix `ISA-E-`. They are signed, publicly verifiable and downloadable as a PDF that carries the academy mark.
5. **Internship completion certificates** are issued by staff when a placement is completed. Serial prefix `ISA-I-`. The PDF and the recommendation letter are gated by the credential pack payment.

Every certificate has an Ed25519-signed Open Badges 3.0-shaped JSON-LD representation (`/api/v1/verify/:serial/vc`), a public verification page (`/verify/:serial`) and a PDF (`/api/v1/verify/:serial/pdf`). Internship certificates also have `/api/v1/verify/:serial/recommendation`.

## Internship credential pack (₦15,000 in USDT)

1. Staff complete a placement with `POST /api/v1/admin/placements/:id/complete` and `issueCredential: true`. The certificate is issued but `internship_placements.credential_paid_at` is `null`.
2. The intern sees the certificate in the dashboard with `letterAvailable: false` and a "Download PDF" button that explains the pack is locked.
3. The intern opens `/credentials` or the dashboard's USDT tab, chooses "Create USDT payment request" and receives the exact amount in USDT, the wallet address, the network and the quoted rate.
4. The intern sends USDT from any wallet on the quoted network, then submits the 64-character transaction hash. The UI accepts it with `POST /api/v1/me/usdt-payments/:id/submit`.
5. Staff open **Admin → USDT payments**, check the transaction on the block explorer (address, amount, network, confirmations), and confirm with `POST /api/v1/admin/usdt-payments/:id/confirm`. Confirmation sets `credential_paid_at` and `letter_issued_at`; the PDF and the letter of recommendation return 200 immediately afterwards.
6. Rejected payments need a note so the learner knows what went wrong; the learner can then create a fresh request.

Learners never need a card and the intern is never charged before the internship is completed.

## Expert Certificate (US$29 or ₦39,000)

- The learner must hold the free certificate of completion for the program (`hasCompletionCertificate`).
- USDT: `POST /api/v1/payments/usdt/orders` with `{ "kind": "expert_certificate", "programSlug": "…" }`. Staff confirm the payment in **Admin → USDT payments**, and `issueExpertCertificate` runs.
- Card: when `STRIPE_SECRET_KEY` and an Expert Certificate Stripe price are configured, the certificate can be bought through Stripe Checkout. Until a price is configured the button explains that card payments are not switched on.
- One open payment per learner and program; a second order for a program that already has an Expert Certificate returns 409.

## USDT payments: how they work and their limits

- `USDT_WALLET_ADDRESS` switches the feature on. Without it, `GET /api/v1/payments/usdt/config` reports `enabled: false` and order creation returns 503. Free learning is unaffected.
- `USDT_NETWORK` is `TRC20` (Tron) or `BEP20` (BNB Chain). `USDT_NGN_RATE` is naira per 1 USDT (default 1550) and is used to quote the amount: `ceil(kobo / rate)` USDT cents, so the academy never under-charges. Set a realistic rate before going live.
- Confirmation is **manual** and performed by staff after checking the block explorer. This is the deliberate first release: it needs no hot wallet, no private keys and no on-chain API keys. The trade-off is that a payment sits in `submitted` until a staff member reviews it.
- Recommended next step: a scheduled TRON/BEP20 watcher that polls the address for matching amounts and calls the same confirm logic automatically. Keep the manual review as a fallback for mismatches.
- The system never asks for, stores or transmits wallet private keys or seed phrases. Only the public wallet address and the transaction hash are stored.
- Staff should reconcile daily: `SELECT status, count(*), sum(amount_ngn_kobo) FROM usdt_payments GROUP BY status` and compare `confirmed` totals with the wallet balance.

## Pro, cohorts and employers

- **Pro**: Stripe subscription checkout (`POST /api/v1/checkout` with `kind: "pro"`), Stripe Customer Portal (`POST /api/v1/me/billing/portal`) and receipts/history (`GET /api/v1/me/billing`). Entitlements (`GET /api/v1/me/entitlements`) tell the UI the plan, coach quota, capstone review target and payment availability.
- **Cohorts**: staff create cohorts in **Admin → Cohorts**; learners browse `/cohorts` and check out per cohort. Scholarship seats are granted by staff (`source` shows as scholarship/grant on `/me/cohorts`).
- **Employers**: organisation sign-up at `/for-employers`, employer workspace at `/employer`, staff review in **Admin → Partners & employers**. Placement and sponsorship invoices are recorded in `b2b_invoices`.

## Staff security (MFA)

- Any learner can turn on TOTP two-factor authentication from **Dashboard → Security**.
- Owners and administrators must enrol before `REQUIRE_STAFF_MFA=true` is enforced; after that staff without MFA are asked to enrol at login.
- Recovery codes are shown once; staff can regenerate them from the same panel.
- Keep the `APP_SECRET` and `CREDENTIAL_SIGNING_JWK` secrets stable; rotating the signing key breaks verification of already-issued credentials.

## Environment variables

| Variable                                                                               | Purpose                                                                                                               |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`                                           | Card payments. Webhook endpoint: `/api/v1/webhooks/stripe/webhook` (signature verified with `STRIPE_WEBHOOK_SECRET`). |
| `STRIPE_PRICE_PRO_MONTHLY`, `STRIPE_PRICE_PRO_ANNUAL`                                  | Stripe Price IDs for Pro.                                                                                             |
| `STRIPE_TAX_ENABLED`, `STRIPE_PORTAL_CONFIGURATION_ID`                                 | Optional Stripe Tax and Customer Portal configuration.                                                                |
| `USDT_WALLET_ADDRESS`                                                                  | Public wallet that receives USDT. Required to enable USDT.                                                            |
| `USDT_NETWORK`                                                                         | `TRC20` (default) or `BEP20`.                                                                                         |
| `USDT_NGN_RATE`                                                                        | Naira per 1 USDT, default 1550.                                                                                       |
| `USDT_EXPLORER_TX_URL`                                                                 | Optional base URL used to link a transaction hash to an explorer (for example `https://tronscan.org/#/transaction/`). |
| `REQUIRE_STAFF_MFA`                                                                    | Set to `true` once owners/administrators have enrolled.                                                               |
| `AI_COACH_API_URL`, `AI_COACH_API_KEY`, `AI_COACH_MODEL`, `AI_COACH_MAX_OUTPUT_TOKENS` | OpenAI-compatible AI learning coach. Hidden from learners until configured.                                           |
| `RESEND_API_KEY`, `MAIL_FROM`                                                          | Transactional email.                                                                                                  |
| `EMPLOYER_FEES_ENABLED`, `EMPLOYER_PLACEMENT_FEE_CENTS`                                | Employer placement fees.                                                                                              |
| `SEO_CANONICAL_ORIGIN`                                                                 | Canonical origin for SEO metadata.                                                                                    |

## Tests that protect this behaviour

- `tests/monetization.test.ts` covers pricing math, USDT order/confirm flows, the expert certificate, the internship pack 402 → 200 transition (PDF and recommendation letter), rejection with a note, MFA login with TOTP and recovery codes, and the "USDT not configured" state.
- `e2e/monetization.spec.ts` covers the public pricing, credentials, cohorts, employers and refund pages (including axe scans), learner billing/offers/USDT/security panels and the two-step MFA login.
- `catalog-learning.test.ts` covers the free certificate tiers.
