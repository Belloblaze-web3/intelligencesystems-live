# Selar store

The academy sells premium courses and digital guides through [Selar](https://selar.com). Selar handles payment (card, bank transfer, USD). The academy site handles delivery, so buyers get the real learning experience: lessons, quizzes, projects, progress and certificates.

## How it works

1. A product is created in Admin → Selar store. Course products are built from a published program. Digital downloads use either a private PDF in `private/selar` (served after unlock) or an external public HTTPS link.
2. An admin pastes the Selar product link (for example `https://selar.co/your-product`) and switches the product on. A product can only be switched on when it has a Selar link and a price above zero.
3. Active course products disappear from the free curriculum (`/programs`) and appear in the **Academy store** (`/store`). Free self-enrolment on those programs is refused with `selar_required`.
4. Buyers pay on Selar. After payment Selar shows its thank-you page; set the product's **redirect (thank-you) link** in Selar to `https://<your-domain>/unlock` so buyers land on the unlock page.
5. The buyer signs in (or registers with the same e-mail they used on Selar) and unlocks the product either with their **order e-mail** or with an **access code** the academy sent them.
   - Courses: unlock grants a normal enrollment (`source = 'selar'`), so the dashboard, progress and certificate work as usual.
   - Downloads: unlock returns the download link to that signed-in account only.
6. Refunds and chargebacks: an admin revokes the buyer or code. Revoking a buyer blocks future unlocks; revoking a code blocks all its future redemptions.

Buyer e-mails are matched only when they equal the signed-in, verified account's e-mail. Nobody can claim a purchase with someone else's address, and a buyer can unlock each product only once per account.

## Setup checklist

1. Deploy the migration `008_selar.sql` (and `009_selar_starter_kit_content.sql`). Every published program gets an **inactive** draft course product, and the **AI Productivity Starter Kit** download (₦2,500) is seeded inactive.
2. In Selar, create the product for each course (or guide) you want to sell, upload the file/preview for downloads, and copy the Selar product link.
3. Open **Admin → Selar store → Products**, paste the link, set the price, switch it on. Prices in the academy are display-only; the real charge is Selar's.
4. In each Selar product, set the post-purchase redirect to `https://<your-domain>/unlock`.
5. Buyers: either import the buyer list (Selar order export CSV or pasted e-mails) under **Buyers**, or generate **access codes** for a product (each code is shown once, limit the redemptions and set an expiry). Buyers not on the list can still use codes.
6. Test: buy with a low price test product, then unlock with the same e-mail.

## Products

| Kind       | Created from                           | Unlock gives                                                     |
| ---------- | -------------------------------------- | ---------------------------------------------------------------- |
| `course`   | A published program (one per program)  | Enrollment with `source = 'selar'`, full curriculum, certificate |
| `download` | Title, tagline, description, file link | The download URL in the buyer's account only                     |

## Files

| Area       | File                                                                                                |
| ---------- | --------------------------------------------------------------------------------------------------- |
| Schema     | `migrations/008_selar.sql`, `009_selar_starter_kit_content.sql`, `010_selar_course_guides.sql`      |
| Guides     | `scripts/selar/` (catalog, Typst converter, builder, migration generator); PDFs in `private/selar/` |
| Helpers    | `src/shared/selar.ts` (Naira formatting, CSV parsing, code normalisation)                           |
| API        | `src/server/modules/selar.ts`, DTOs and Zod schemas in `src/shared/api.ts`                          |
| Storefront | `web/src/pages/Selar.tsx` (`/store`, `/store/:slug`, `/unlock`), `web/src/selar.css`                |
| Admin      | `web/src/pages/AdminSelar.tsx` (`/admin/selar`)                                                     |
| Tests      | `tests/selar.test.ts`                                                                               |

## Course guides

Ten course-guide PDFs (₦2,500–₦12,500) are generated from the program content with `npx tsx scripts/selar/build-guides.ts --all`. They live in `private/selar/<program-slug>.pdf`, which the Docker image ships but never serves statically. A buyer who unlocks the product gets `downloadUrl` = `/api/v1/selar/download/<program-slug>-selar`; the route needs a signed-in, e-mail-verified learner with a redemption for that product (staff can preview). Prices and copy live in `scripts/selar/catalog.ts`; regenerate the migration with `npx tsx scripts/selar/gen-catalog-migration.ts > migrations/010_selar_course_guides.sql`.

Access codes are stored as SHA-256 hashes. The raw codes are returned only once, at creation.
