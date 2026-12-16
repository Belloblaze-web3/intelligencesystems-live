# API reference

The application API base is `/api/v1`. JSON responses use camelCase and ISO-8601 timestamps. The source of truth is `src/shared/api.ts` for shared request/response contracts, `src/shared/validation.ts` for input rules, and `src/server/modules/*.ts` for routes. See [Architecture](ARCHITECTURE.md) for lifecycle and [Security](SECURITY.md) for controls.

## Authentication and access

Send the session cookie with requests; the web client uses `credentials: 'include'`. Sign-in/session responses return a raw `csrfToken`. Send it as `x-csrf-token` for mutations carrying a session cookie. Cookie names are `isa_sid` in development/test and `__Host-isa_sid` in production. Supplied Origin headers on mutations must match `APP_ORIGIN` by host.

Access labels below mean:

| Label    | Permission                                                        |
| -------- | ----------------------------------------------------------------- |
| Public   | Anonymous request allowed; a session may add personal information |
| Auth     | Active session required                                           |
| Verified | Auth plus email verification                                      |
| Learner  | Verified learner taking a normal enrolled learning path           |
| Staff    | Instructor, admin, or owner                                       |
| Admin    | Admin or owner                                                    |
| Owner    | Owner-only additional role-management rules                       |

Staff preview access and the normal learner assessment enrolment requirement are both enforced. Admin access is hierarchical, not a separate cookie type.

## Errors, rate limits, and body size

The verified error envelope is:

```json
{
  "error": {
    "code": "bad_request",
    "message": "Please correct the highlighted fields.",
    "fields": { "email": "Enter a valid email address." }
  }
}
```

`fields` is optional; keys are dot paths, with one message per path. Common codes include `bad_request`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `rate_limited`, `payment_required`, `payments_unavailable`, `internal_error`, and `unavailable`. Account lockout returns 423 `locked`; revoked certificate PDFs return 410 `revoked`. API responses use `cache-control: no-store`. Unknown API routes return JSON 404. Validation failures return 400. Unexpected exceptions return a generic 500 in all environments.

Except for the Stripe webhook's explicit non-envelope error cases, errors use `ApiErrorBody`. Inputs must be JSON. Fastify has a 1 MiB body limit. Most mutations return `{ "ok": true }` or 204 when no body is specified below.

Default rate limits are per IP, per process, in memory. A disabled limiter bypasses limits, including route limits through the allowlist. The global limit is 300 requests/minute; `/healthz` and `/readyz` are exempt.

| Additional limit                   | Window     |
| ---------------------------------- | ---------- |
| Registration: 10 requests          | 60 minutes |
| Login: 15 requests                 | 15 minutes |
| Verify email: 20 requests          | 15 minutes |
| Resend verification: 5 requests    | 60 minutes |
| Forgot password: 8 requests        | 60 minutes |
| Reset password: 10 requests        | 15 minutes |
| Accept invitation: 20 requests     | 15 minutes |
| Internship application: 5 requests | 60 minutes |

Independent account lockout applies after five failed password checks for 15 minutes. Limits do not grant protection across separate instances.

## Request schemas

Names below refer to exported Zod schemas in `src/shared/api.ts`. They are the actual runtime validators.

| Schema                 | Key input rules                                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `registerSchema`       | `name`, `email`, `password`, required true `acceptTerms`/`acceptPrivacy`; optional `marketing`, `website` honeypot |
| `loginSchema`          | `email`, `password`; optional `remember`                                                                           |
| `forgotPasswordSchema` | `email`                                                                                                            |
| `tokenSchema`          | `token`, trimmed, 20–300 characters                                                                                |
| `resetPasswordSchema`  | `token`, new `password`                                                                                            |
| `acceptInviteSchema`   | `token`, new `password`; optional `name`                                                                           |
| `changePasswordSchema` | `currentPassword`, `newPassword`                                                                                   |
| `updateMeSchema`       | Optional `name`, `handle` (string or null), `publicProfile`                                                        |
| `deleteAccountSchema`  | Password confirmation                                                                                              |
| `completeLessonSchema` | Optional integer `secondsSpent`, 0–86400                                                                           |
| `submitProjectSchema`  | HTTPS `url`, optional `notes` (max 2000)                                                                           |
| `quizAttemptSchema`    | `answers`: map of question UUID to selected option UUID array (max 10 per question)                                |
| `feedbackSchema`       | Integer `rating` 1–5, optional comments (max 2000)                                                                 |
| `checkoutSchema`       | `programSlug`                                                                                                      |
| `applySchema`          | `name`, `email`, `message` (10–1200), true `acceptTerms`; optional phone/HTTPS portfolio/LinkedIn/honeypot         |
| `projectReviewSchema`  | `status`: `approved` or `revision_requested`; optional review notes                                                |
| `reorderSchema`        | Nonempty UUID `ids` array, max 500                                                                                 |

New passwords use the shared password schema: 12–128 characters, at least six distinct characters, no repeated adjacent spaces, and a small common-password denylist. Slugs are lowercase letters/numbers with single hyphens. User-facing URLs are HTTPS; catalog cover paths are asset paths, not uploads.

### Admin upsert schemas

| Schema                       | Key fields                                                                                                                                         |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `programUpsertSchema`        | `slug`, `title`, optional metadata/Markdown, `status`, `priceCents`, three-letter currency, `sortOrder`, estimated hours, prerequisites, standards |
| `levelUpsertSchema`          | `level`, `title`, summary, outcomes `{text,bloom}`, sort order; create also requires `programId`                                                   |
| `moduleUpsertSchema`         | `slug`, `title`, summary, objectives `{text,bloom}`, minutes, standards, sort order; create requires `levelId`                                     |
| `lessonUpsertSchema`         | `slug`, `title`, `kind`, summary/content Markdown, HTTPS/null video URL, minutes, preview, review status, sort order; create requires `moduleId`   |
| `resourceUpsertSchema`       | `label`, HTTPS `url`, resource `kind`, sort order                                                                                                  |
| `questionUpsertSchema`       | `kind`, prompt/explanation Markdown, points, optional Bloom/difficulty, sort order, 2–8 options `{label,correct}`                                  |
| `quizUpsertSchema`           | `title`, `kind` (`quiz`/`exam`), pass percentage, attempts, optional minutes, sort order, 3–60 questions                                           |
| `internshipRoleUpsertSchema` | Defined for a role editor, but no internship-role CRUD route uses it                                                                               |
| `applicationUpdateSchema`    | Optional pipeline status, private notes, archived flag                                                                                             |
| `userUpdateSchema`           | Optional `role`, `status`: active/suspended                                                                                                        |
| `inviteUserSchema`           | `email`, `name`, role; default instructor                                                                                                          |
| `badgeUpsertSchema`          | `slug`, name, description/criteria Markdown, image URL, kind, status, `rule`                                                                       |
| `awardBadgeSchema`           | User UUID and badge UUID                                                                                                                           |
| `revokeCertificateSchema`    | Reason, 3–300 characters                                                                                                                           |

Question kinds are `single_choice`, `multi_choice`, `true_false`. Single choice requires exactly one correct option; multi choice requires at least two correct and one incorrect; true/false requires two options labeled True/False and one correct.

## Response DTOs

Use these shared definitions rather than reverse-engineering SQL column names.

| DTO                                                                                                        | Main fields                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `PageDto<T>`                                                                                               | `items`, `total`, `page`, `pageSize`                                                                                                |
| `UserDto`                                                                                                  | `id`, `email`, `name`, `role`, `status`, `emailVerified`, `handle`, `publicProfile`, `createdAt`                                    |
| `SessionDto`                                                                                               | `user` or null; nullable `csrfToken`                                                                                                |
| `AuthResultDto`                                                                                            | Non-null `user`, non-null `csrfToken`                                                                                               |
| `ProgramSummaryDto`                                                                                        | ID/slug/title/tagline/summary/category/accent/icon/coverPath/status/price/currency/estimatedHours, `levels`, `totals`               |
| `LevelRefDto`                                                                                              | ID, level, title, moduleCount, lessonCount                                                                                          |
| `ProgramDetailDto`                                                                                         | Summary metadata with full `levels`, plus `descriptionMd`/prerequisites/standards, certificatePolicy, enrollment, publishedAt       |
| `LevelDto`, `ModuleDto`                                                                                    | Level outcomes/modules/exam; module objectives/standards/lessons/quiz                                                               |
| `LessonSummaryDto`                                                                                         | ID/slug/title/kind/summary/duration/preview/hasVideo/reviewStatus                                                                   |
| `LessonDetailDto`                                                                                          | Lesson fields plus nullable content, `locked`, video/resources, completion, program/module references, quiz, project, previous/next |
| `QuizInfoDto`                                                                                              | ID/title/kind/passPercent/maxAttempts/timeLimit/questionCount/attemptsUsed/bestScorePercent/passed                                  |
| `QuizDto`                                                                                                  | Assessment settings/statistics and questions with options; correctness hidden                                                       |
| `AttemptResultDto`                                                                                         | Attempt ID, score/maxScore/percent/passed, passPercent, attempts used/left, per-question answers/explanations, optional newBadges   |
| `EnrollmentSummaryDto`                                                                                     | Status, source, createdAt, completedAt                                                                                              |
| `LearningDto`                                                                                              | `courses`, `badges`, `certificates`; each course contains program/enrollment/progress/program certificate                           |
| `BadgeDto`                                                                                                 | ID/slug/name/description/criteria/image URL/kind; nullable earnedAt                                                                 |
| `CertificateDto`                                                                                           | ID/serial/kind/title/programSlug/level/issuedAt/expiresAt/revokedAt/verifyUrl/pdfUrl                                                |
| `VerificationDto`                                                                                          | Status (`valid`/`expired`/`revoked`/`not_found`), valid flag, serial, certificate metadata, issuer, verifyUrl                       |
| `IssuerDto`                                                                                                | Name, URL, publicJwk with kid/alg/use and no private key material                                                                   |
| `InternshipRoleDto`                                                                                        | ID/slug/title/team/location/workType/duration/stipend/description/requirements/status/linked program                                |
| `MetaDto`                                                                                                  | Name/version/issuer/paymentsEnabled/mailEnabled/standards/contentBeta                                                               |
| `AdminApplicationDto`, `AdminUserDto`                                                                      | Application contact/notes/pipeline; user plus lastLogin/enrollments                                                                 |
| `AdminProgramDto`, `AdminLevelDto`, `AdminModuleDto`, `AdminLessonDto`, `AdminQuizDto`, `AdminQuestionDto` | Full editable trees including IDs, sort order and correct options                                                                   |
| `AdminStatsDto`                                                                                            | User/program/enrollment/certificate/badge/application/outbox aggregates, recent signups                                             |
| `AuditEntryDto`                                                                                            | ID, actor, action, entity type/ID, data, createdAt                                                                                  |
| `OutboxEntryDto`                                                                                           | ID/kind/recipient/subject/status/attempts/error/createdAt/sentAt                                                                    |

Some route-specific types are defined inline in modules: public profile `{name,handle,badges,certificates}`, session list `{items:{current,createdAt,expiresAt,lastSeenAt,userAgent}[]}`, orders, admin project submissions, and admin feedback. See the relevant route below.

## Health

| Method/path    | Access | Response                                                                             |
| -------------- | ------ | ------------------------------------------------------------------------------------ |
| `GET /healthz` | Public | `{status:"ok",version}`; process liveness                                            |
| `GET /readyz`  | Public | `{status:"ready",database:true,mail}` or 503 `{status:"unavailable",database:false}` |

These paths are outside `/api/v1`. Readiness checks PostgreSQL, not mail-provider delivery.

## Auth and account management

| Method/path                             | Access                            | Input → response                                                                                           |
| --------------------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `POST /api/v1/auth/register`            | Public                            | `registerSchema` → 201 `AuthResultDto`; creates unverified account and session; honeypot returns user:null |
| `POST /api/v1/auth/login`               | Public                            | `loginSchema` → `AuthResultDto`; 423 when locked                                                           |
| `GET /api/v1/auth/session`              | Public                            | → `SessionDto`                                                                                             |
| `POST /api/v1/auth/logout`              | Public; cookie mutation protected | → 204; destroys current session                                                                            |
| `POST /api/v1/auth/verify-email`        | Public; cookie mutation protected | `tokenSchema` → `{ok,user:UserDto}`                                                                        |
| `POST /api/v1/auth/resend-verification` | Auth                              | → 202 `{ok:true}`, or 204 if already verified                                                              |
| `POST /api/v1/auth/forgot-password`     | Public                            | Email → 202 `{ok:true}` regardless of account existence                                                    |
| `POST /api/v1/auth/reset-password`      | Public; cookie mutation protected | `resetPasswordSchema` → `{ok:true}`; clears cookie, revokes other sessions                                 |
| `POST /api/v1/auth/change-password`     | Auth                              | `changePasswordSchema` → `{ok:true}`; retains current session                                              |
| `POST /api/v1/auth/accept-invite`       | Public; cookie mutation protected | `acceptInviteSchema` → `AuthResultDto`; marks verified                                                     |

Registration may be closed with `ENABLE_REGISTRATIONS=false` (403 `registrations_closed`).

| Method/path                              | Access | Input → response                                                                                                                             |
| ---------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/me`                         | Auth   | → `UserDto`                                                                                                                                  |
| `PATCH /api/v1/me`                       | Auth   | `updateMeSchema` → `UserDto`; public profile requires a handle                                                                               |
| `DELETE /api/v1/me`                      | Auth   | Password → 204; anonymises account and private records                                                                                       |
| `GET /api/v1/me/export`                  | Auth   | → JSON attachment: user, consents, enrollments, lessonProgress, quizAttempts, badges, certificates, xAPI statements, internship applications |
| `GET /api/v1/me/sessions`                | Auth   | → `{items:{current,createdAt,expiresAt,lastSeenAt,userAgent}[]}`                                                                             |
| `POST /api/v1/me/sessions/revoke-others` | Auth   | → `{ok:true}`; preserves current session if present                                                                                          |

## Catalog, credentials, and public profiles

| Method/path                                      | Access       | Input → response                                                                                 |
| ------------------------------------------------ | ------------ | ------------------------------------------------------------------------------------------------ |
| `GET /api/v1/meta`                               | Public       | → `MetaDto`                                                                                      |
| `GET /api/v1/programs`                           | Public       | Query `category`, `q`, `level` → `{items:ProgramSummaryDto[]}`; published only                   |
| `GET /api/v1/programs/:slug`                     | Public/Staff | → `ProgramDetailDto`; unpublished only staff can read                                            |
| `GET /api/v1/programs/:slug/lessons/:lessonSlug` | Public/Staff | → `LessonDetailDto`; locked content/video/resources omitted for anonymous/non-enrolled users     |
| `GET /api/v1/internships`                        | Public       | → `{items:InternshipRoleDto[]}`; open roles only                                                 |
| `GET /api/v1/credentials/issuer`                 | Public       | → `IssuerDto`                                                                                    |
| `GET /api/v1/verify/:serial`                     | Public       | → `VerificationDto`; unknown serial is 200 with `not_found`                                      |
| `GET /api/v1/verify/:serial/pdf`                 | Public       | → `application/pdf` with inline disposition; 404 unknown, 410 revoked                            |
| `GET /api/v1/verify/:serial/vc`                  | Public       | → JSON-LD/VC plus `proof:{type:"JWS",jws,created,verificationMethod}`; 404 unknown               |
| `GET /api/v1/u/:handle`                          | Public       | → `{name,handle,badges:BadgeDto[],certificates:CertificateDto[]}`; opted-in active profiles only |

Catalog list is not a paginated `PageDto`. The `level` filter is applied to loaded results; `category` and escaped text search use SQL. `/vc` returns proof even if the registry says expired/revoked; use `/verify/:serial` for current status.

## Learning, projects, and assessments

Learner mutations require email verification and active enrolment; staff have preview access but still need enrolment for normal assessments.

| Method/path                                | Access           | Input → response                                                                                                                |
| ------------------------------------------ | ---------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/v1/programs/:slug/enroll`       | Verified         | → 201 `{enrollment:EnrollmentSummaryDto}`; existing access returns 200; paid program requires checkout                          |
| `POST /api/v1/lessons/:id/complete`        | Verified         | `completeLessonSchema` → `{completedAt,badges:BadgeDto[],progress:{completedLessons,totalLessons,percent},enrollmentCompleted}` |
| `POST /api/v1/lessons/:id/project`         | Verified learner | `submitProjectSchema` → 201 `{project:ProjectSubmissionDto}`; project/assessment lessons only                                   |
| `POST /api/v1/programs/:slug/certificates` | Verified learner | `{kind:"level",levelId?}` or `{kind:"program"}` → 201 `{certificate:CertificateDto}`; eligibility enforced                      |
| `POST /api/v1/programs/:slug/feedback`     | Verified learner | `feedbackSchema` → 201 `{ok:true}`; upserts one rating per program                                                              |
| `GET /api/v1/me/learning`                  | Auth             | → `LearningDto`; staff can see their own enrolled courses too                                                                   |
| `GET /api/v1/quizzes/:id`                  | Verified learner | → `QuizDto`; active enrolment required; correct answers/explanations withheld                                                   |
| `POST /api/v1/quizzes/:id/attempts`        | Verified learner | `quizAttemptSchema` → 201 `AttemptResultDto`; attempt limit enforced                                                            |

Project URLs are linked, not fetched by the server. Unknown question/option IDs are ignored by grading. There is no server-side authoritative timer/start-attempt endpoint: `timeLimitMin` is returned and the SPA displays/enforces its countdown, but submission itself has no elapsed-time validation. Multiple-choice questions earn points only when the complete selection is correct. Certificate eligibility does not require an approved project submission.

## Internship applications

| Method/path                            | Access | Input → response                                                                                         |
| -------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------- |
| `POST /api/v1/internships/:slug/apply` | Public | `applySchema` → 201 `{id,submittedAt}`; open role required; honeypot accepts `{id:"ok"}` without storage |

An optional current session links the application to its user. Applicant and staff notification emails are enqueued separately. The public list is under Catalog above. Role CRUD and application-status notifications are not implemented endpoints.

## Payments and orders

| Method/path                            | Access           | Input → response                                                                                   |
| -------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------- |
| `POST /api/v1/checkout`                | Verified learner | `checkoutSchema` → `{url}`; published paid program, no existing access, configured Stripe required |
| `GET /api/v1/me/orders`                | Verified         | → `{items:{id,programSlug,programTitle,amountCents,currency,status,createdAt,paidAt}[]}`           |
| `POST /api/v1/webhooks/stripe/webhook` | Public, signed   | Raw JSON + `stripe-signature` → `{received:true}` or `{received:true,duplicate:true}`              |

Webhook errors use simple `{error:string}` bodies: missing configuration 503, missing/invalid signature 400, handler failure 500. Register this exact URL in Stripe. Program checkout uses numeric program price/currency in Stripe `price_data`; Pro uses `STRIPE_PRICE_PRO_MONTHLY` / `STRIPE_PRICE_PRO_ANNUAL`. Handlers are dispatched by checkout metadata `kind` (`program`, `pro`, `cohort`, `expert_certificate`). Staff refunds go through Admin -> Billing (`POST /api/v1/admin/orders/:id/refund`).

## Monetization, credentials and USDT

| Method/path                                                                                                      | Access   | Input -> response                                                                                                            |
| ---------------------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/billing/status`                                                                                     | Public   | -> `{stripeEnabled, proPlans[], ...}`; shows whether payments are configured                                                 |
| `GET /api/v1/me/entitlements`                                                                                    | Auth     | -> `EntitlementsDto` (plan, limits, features)                                                                                |
| `GET /api/v1/me/billing`                                                                                         | Auth     | -> `BillingOverviewDto` (plan, subscription, invoices, expert certificates)                                                  |
| `POST /api/v1/me/billing/portal`                                                                                 | Auth     | -> `{url}` Stripe Customer Portal                                                                                            |
| `GET /api/v1/cohorts` / `GET /api/v1/cohorts/:slug`                                                              | Public   | -> cohort list / `CohortDto` (seats, price, mentor)                                                                          |
| `POST /api/v1/cohorts/:slug/checkout`                                                                            | Verified | -> `{url}`; scholarship seats free                                                                                           |
| `GET /api/v1/me/cohorts`                                                                                         | Auth     | -> `MyCohortDto[]`                                                                                                           |
| `GET /api/v1/payments/usdt/config`                                                                               | Verified | -> `{enabled, network, walletAddress, rateNgn, amounts}`                                                                     |
| `POST /api/v1/payments/usdt/orders`                                                                              | Verified | `{kind:'expert_certificate',programSlug}` or `{kind:'internship_pack',serial}` -> `{id,amountCents,walletAddress,expiresAt}` |
| `GET /api/v1/me/usdt-payments`                                                                                   | Verified | -> `UsdtPaymentDto[]`                                                                                                        |
| `POST /api/v1/me/usdt-payments/:id/submit`                                                                       | Verified | `{txHash:64-hex}` -> 200                                                                                                     |
| `GET /api/v1/verify/:serial/recommendation`                                                                      | Public   | PDF; 402 until the internship pack is paid                                                                                   |
| `POST /api/v1/auth/mfa`                                                                                          | Public   | `{challengeToken,code,remember?}` -> login (or `MfaChallengeResultDto` from `/auth/login`)                                   |
| `GET/POST /api/v1/me/mfa/status`, `/me/mfa/setup`, `/me/mfa/verify`, `/me/mfa/disable`, `/me/mfa/recovery-codes` | Auth     | TOTP enrolment and recovery codes                                                                                            |
| `POST /api/v1/coach/messages`                                                                                    | Verified | `{message,programSlug?,lessonSlug?}` -> `{reply,remainingToday}`                                                             |
| `GET /api/v1/me/internship-offers`, `POST /api/v1/me/internship-offers/:id/respond`                              | Verified | Employer offers; `{accept:boolean}`                                                                                          |

Staff routes (admin/owner, MFA-gated when `REQUIRE_STAFF_MFA=true`): `GET /api/v1/admin/revenue`, `/admin/orders`, `/admin/refunds`, `/admin/stripe/events`, `POST /admin/stripe/reconcile`, `GET /admin/analytics/funnel`, `/admin/usdt-payments` (list/get/confirm/reject), `/admin/organizations` (+`/invoices`, `/api-keys`), `/admin/internship-roles`, `/admin/placements` (create, `/complete`, `/terminate`), `/admin/cohorts` (create/patch/enroll). Employer workspace: `/api/v1/employer/organizations/*` (detail, members, roles, applications, API keys) and `GET /api/v1/me/organizations`. Organisation API keys authenticate employer API calls; the raw key is shown once. All admin routes are defined in `src/server/modules/{billing,employers,cohorts,usdt}.ts`.

## Selar store

| Method/path                              | Access   | Input -> response                                                                           |
| ---------------------------------------- | -------- | ------------------------------------------------------------------------------------------- |
| `GET /api/v1/selar/store`                | Public   | -> `{items: SelarProductDto[]}` active products only                                        |
| `GET /api/v1/selar/products/:slug`       | Public   | -> `SelarProductDetailDto` (course includes the program detail with `selar` info)           |
| `GET /api/v1/me/selar`                   | Auth     | -> unlocked products for the signed-in account                                              |
| `POST /api/v1/selar/unlock`              | Verified | `selarUnlockSchema` (`email` or `code`) -> `SelarUnlockResultDto`; rate limited per account |
| `GET /api/v1/selar/download/:slug`       | Verified | Unlocked learners only: streams the private course-guide PDF (attachment, `no-store`)       |
| `GET /api/v1/admin/selar/overview`       | Admin    | -> counts (products, buyers, redemptions, codes)                                            |
| `GET /api/v1/admin/selar/products`       | Admin    | -> `AdminSelarProductDto[]` (includes `downloadUrl`)                                        |
| `POST /api/v1/admin/selar/products`      | Admin    | `selarProductCreateSchema` (course from program, or download) -> product                    |
| `PATCH /api/v1/admin/selar/products/:id` | Admin    | `selarProductUpdateSchema`; activation requires a Selar URL and price > 0                   |
| `GET /api/v1/admin/selar/buyers`         | Admin    | Query product, page -> `PageDto<AdminSelarBuyerDto>`                                        |
| `POST /api/v1/admin/selar/buyers/import` | Admin    | `selarBuyerImportSchema` (CSV or pasted e-mails) -> imported/skipped counts                 |
| `POST /api/v1/admin/selar/buyers`        | Admin    | `selarBuyerAddSchema` -> one buyer                                                          |
| `DELETE /api/v1/admin/selar/buyers/:id`  | Admin    | revokes a buyer                                                                             |
| `GET /api/v1/admin/selar/codes`          | Admin    | -> `AdminSelarCodeDto[]` (codes are never shown again)                                      |
| `POST /api/v1/admin/selar/codes`         | Admin    | `selarCodeCreateSchema` -> `{codes: string[]}` shown once                                   |
| `DELETE /api/v1/admin/selar/codes/:id`   | Admin    | revokes a code                                                                              |

Active course products are removed from `GET /api/v1/programs`; free self-enrolment returns `403 selar_required`. See [Selar store](SELAR.md).

## Staff content routes

All `/api/v1/admin/*` content routes require instructor or above. Full response contracts are the Admin DTOs above. Program slug cannot be changed through PATCH; level key, module slug and lesson slug are likewise immutable through their PATCH routes.

| Method/path                                | Input → response                                                                                                                     |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/v1/admin/programs`               | → `{items:{id,slug,title,status,category,priceCents,updatedAt,counts:{levels,modules,lessons}}[]}`                                   |
| `GET /api/v1/admin/programs/:id`           | → `AdminProgramDto`                                                                                                                  |
| `POST /api/v1/admin/programs`              | Program upsert → 201 `AdminProgramDto`                                                                                               |
| `PATCH /api/v1/admin/programs/:id`         | Partial upsert without slug → `AdminProgramDto`                                                                                      |
| `DELETE /api/v1/admin/programs/:id`        | → 204; archives rather than deletes                                                                                                  |
| `GET /api/v1/admin/programs/:id/export`    | → YAML-shaped `ContentProgram` JSON                                                                                                  |
| `POST /api/v1/admin/content/import`        | `{content:ContentProgram,status?,reviewed?}` → `{programId,slug,counts:{levels,modules,lessons,resources,quizzes,questions,badges}}` |
| `POST /api/v1/admin/levels`                | Level upsert + `programId` → 201 `{id}`                                                                                              |
| `PATCH /api/v1/admin/levels/:id`           | Partial level upsert → `{ok:true}`                                                                                                   |
| `DELETE /api/v1/admin/levels/:id`          | → 204; cascading content deletion                                                                                                    |
| `POST /api/v1/admin/modules`               | Module upsert + `levelId` → 201 `{id}`                                                                                               |
| `PATCH /api/v1/admin/modules/:id`          | Partial upsert without slug → `{ok:true}`                                                                                            |
| `DELETE /api/v1/admin/modules/:id`         | → 204; cascading deletion                                                                                                            |
| `POST /api/v1/admin/lessons`               | Lesson upsert + `moduleId` → 201 `{id}`                                                                                              |
| `PATCH /api/v1/admin/lessons/:id`          | Partial upsert without slug → `{ok:true}`                                                                                            |
| `DELETE /api/v1/admin/lessons/:id`         | → 204; may fail with existing progress references                                                                                    |
| `POST /api/v1/admin/lessons/:id/resources` | Resource upsert → 201 `{id}`                                                                                                         |
| `DELETE /api/v1/admin/resources/:id`       | → 204                                                                                                                                |
| `POST /api/v1/admin/modules/:id/quiz`      | Quiz upsert → 201 `{id}`; replaces question set                                                                                      |
| `POST /api/v1/admin/levels/:id/quiz`       | Quiz upsert → 201 `{id}`; replaces question set                                                                                      |
| `POST /api/v1/admin/programs/:id/quiz`     | Quiz upsert → 201 `{id}`; professional/program assessment supported by API                                                           |
| `DELETE /api/v1/admin/quizzes/:id`         | → 204                                                                                                                                |
| `POST /api/v1/admin/levels/reorder`        | `reorderSchema` → `{ok:true}`                                                                                                        |
| `POST /api/v1/admin/modules/reorder`       | `reorderSchema` → `{ok:true}`                                                                                                        |
| `POST /api/v1/admin/lessons/reorder`       | `reorderSchema` → `{ok:true}`                                                                                                        |
| `POST /api/v1/admin/resources/reorder`     | `reorderSchema` → `{ok:true}`                                                                                                        |
| `POST /api/v1/admin/questions/reorder`     | `reorderSchema` → `{ok:true}`                                                                                                        |     | `reorderSchema` → `{ok:true}` |

The import endpoint accepts parsed JSON, not a raw YAML text body. The SPA parses pasted/uploaded YAML/JSON before calling it. Export returns JSON in YAML field names. The admin program DTO exposes module/level exams; the SPA does not currently expose a program-assessment editing entry point. Export omits lesson review state/objectives and does not include a professional exam or authored badges. See [Content](CONTENT.md).

## Admin operations

| Method/path                                           | Input → response                                                                                                  |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/admin/stats`                             | → `AdminStatsDto`                                                                                                 |
| `GET /api/v1/admin/applications`                      | Query page/pageSize, archived, status, q → `PageDto<AdminApplicationDto>`                                         |
| `GET /api/v1/admin/applications/export.csv`           | → unarchived applications CSV attachment                                                                          |
| `GET /api/v1/admin/applications/:id`                  | UUID path → `AdminApplicationDto`                                                                                 |
| `PATCH /api/v1/admin/applications/:id`                | Application update → `{ok:true}`                                                                                  |
| `GET /api/v1/admin/users`                             | Query page/pageSize, role, q → `PageDto<AdminUserDto>`                                                            |
| `PATCH /api/v1/admin/users/:id`                       | User role/status update → `{ok:true}`; owner/self guards apply                                                    |
| `POST /api/v1/admin/users/invite`                     | Invite input → 201 `UserDto`                                                                                      |
| `GET /api/v1/admin/badges`                            | → `{items:(BadgeDto & {status,awards})[]}`                                                                        |
| `POST /api/v1/admin/badges`                           | Badge upsert → 201 `{id}`                                                                                         |
| `PATCH /api/v1/admin/badges/:id`                      | Partial badge upsert without slug → `{ok:true}`                                                                   |
| `DELETE /api/v1/admin/badges/:id`                     | → 204; archives                                                                                                   |
| `POST /api/v1/admin/badges/:id/award`                 | `{userId}` → `{ok:true}`; manual award does not require rule satisfaction                                         |
| `POST /api/v1/admin/users/:id/badges/:badgeId/revoke` | → `{ok:true}`; API only, no wired badge-revoke UI                                                                 |
| `GET /api/v1/admin/project-submissions`               | Query `status` (default submitted) → latest 100 with ID/URL/notes/status/submittedAt/lessonTitle/user{name,email} |
| `PATCH /api/v1/admin/project-submissions/:id`         | Project review → `{ok:true}`; approval triggers badge evaluation                                                  |
| `GET /api/v1/admin/outbox`                            | Query page/pageSize/status → `PageDto<OutboxEntryDto>`                                                            |
| `POST /api/v1/admin/outbox/:id/retry`                 | → `{ok:true}`; resets non-sent message                                                                            |
| `GET /api/v1/admin/audit`                             | Query page/pageSize → `PageDto<AuditEntryDto>`                                                                    |
| `GET /api/v1/admin/certificates`                      | Query page/pageSize → paginated `{serial,kind,title,recipient,email,issuedAt,expiresAt,revokedAt}`                |
| `POST /api/v1/admin/certificates/:serial/revoke`      | Reason → `{ok:true}`; anonymous revocation record retained                                                        |
| `GET /api/v1/admin/feedback`                          | → latest 200 `{items:{id,rating,comments,createdAt,programTitle,userName}[]}`                                     |
| `GET /api/v1/admin/xapi/export`                       | Query `format=csv` or `json` → latest 5,000 statements attachment                                                 |

The standard admin pagination defaults are page 1, pageSize 20, maximum 100. There are no audit-filter, user-delete, certificate-renewal, bulk-xAPI-ingest, or dedicated internship-role endpoints.

## Non-production test hooks

Registered only when `TEST_HOOKS_TOKEN` is set and `NODE_ENV` is not production. Every route requires header `x-test-token` matching that value. They are not general authentication bypasses. Mail-reading routes require `MAIL_DRIVER=memory`; production configuration validation forbids these hooks.

| Method/path                         | Input → response                                           |
| ----------------------------------- | ---------------------------------------------------------- |
| `GET /api/v1/test/mails?to=...`     | Optional recipient → `{items:{to,subject,text,html}[]}`    |
| `GET /api/v1/test/last-mail?to=...` | Required recipient → `{to,subject,text,html}`; 404 if none |
| `POST /api/v1/test/flush-outbox`    | → `{processed:number}`                                     |

Related documentation: [Operations](OPERATIONS.md), [Testing](TESTING.md), [Content](CONTENT.md).
