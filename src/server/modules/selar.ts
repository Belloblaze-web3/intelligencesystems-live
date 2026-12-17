import { randomInt } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  selarBuyerAddSchema,
  selarBuyerImportSchema,
  selarCodeCreateSchema,
  selarProductCreateSchema,
  selarProductUpdateSchema,
  selarUnlockSchema,
  type AdminSelarBuyerDto,
  type AdminSelarCodeDto,
  type AdminSelarOverviewDto,
  type AdminSelarProductDto,
  type SelarProductDetailDto,
  type SelarProductDto,
  type SelarUnlockResultDto,
} from '../../shared/api';
import {
  CODE_ALPHABET,
  isSelarUrl,
  normalizeAccessCode,
  normalizeEmail,
  parseBuyerCsv,
} from '../../shared/selar';
import { EVENTS, recordEvent } from '../lib/analytics';
import { sha256Hex } from '../lib/crypto';
import { badRequest, conflict, forbidden, HttpError, notFound } from '../lib/errors';
import { iso, isoRequired } from '../mappers';
import { auditFromRequest } from '../audit';
import { requireAdmin, requireAuth, requireVerified } from '../security/sessions';
import type { Database } from '../db/pool';
import type { UserRow } from '../types';
import { buildProgramDetail, loadProgramTree, orderedLessons } from './catalog';

interface ProductRow {
  id: string;
  slug: string;
  kind: 'course' | 'download';
  program_id: string | null;
  title: string;
  tagline: string;
  description_md: string;
  selar_url: string;
  price_kobo: number;
  download_url: string | null;
  download_file: string | null;
  is_active: boolean;
  sort_order: number;
  created_at: Date;
  updated_at: Date;
  program_slug: string | null;
  program_title: string | null;
  program_accent: string | null;
  program_icon: string | null;
  program_category: string | null;
  estimated_hours: string | number | null;
  level_count: string;
  module_count: string;
  lesson_count: string;
  buyer_count: string;
}

const PRODUCT_COLUMNS = `sp.*, p.slug AS program_slug, p.title AS program_title, p.accent AS program_accent,
    p.icon AS program_icon, p.category AS program_category, p.estimated_hours,
    COALESCE(lc.level_count, 0)::text AS level_count,
    COALESCE(mc.module_count, 0)::text AS module_count,
    COALESCE(lc.lesson_count, 0)::text AS lesson_count,
    COALESCE(bc.buyer_count, 0)::text AS buyer_count`;

const PRODUCT_SELECT = `SELECT ${PRODUCT_COLUMNS}
  FROM selar_products sp
  LEFT JOIN programs p ON p.id = sp.program_id
  LEFT JOIN LATERAL (
    SELECT count(DISTINCT lv.id) AS level_count, count(l.id) AS lesson_count
    FROM levels lv LEFT JOIN modules m ON m.level_id = lv.id LEFT JOIN lessons l ON l.module_id = m.id
    WHERE lv.program_id = sp.program_id
  ) lc ON true
  LEFT JOIN LATERAL (
    SELECT count(*) AS module_count FROM modules m JOIN levels lv ON lv.id = m.level_id
    WHERE lv.program_id = sp.program_id
  ) mc ON true
  LEFT JOIN LATERAL (
    SELECT count(*) AS buyer_count FROM selar_buyers b
    WHERE b.product_id = sp.id AND b.revoked_at IS NULL
  ) bc ON true`;

function toProductDto(row: ProductRow, unlocked: boolean, showBuyers = false): SelarProductDto {
  return {
    id: row.id,
    slug: row.slug,
    kind: row.kind,
    title: row.title,
    tagline: row.tagline,
    descriptionMd: row.description_md,
    selarUrl: row.selar_url,
    priceKobo: row.price_kobo,
    downloadUrl: unlocked ? downloadLink(row) : null,
    isActive: row.is_active,
    sortOrder: row.sort_order,
    program: row.program_slug
      ? {
          slug: row.program_slug,
          title: row.program_title ?? '',
          accent: row.program_accent ?? '#8e7dff',
          icon: row.program_icon ?? 'IS',
          category: row.program_category ?? '',
        }
      : null,
    estimatedHours: row.estimated_hours === null ? null : Number(row.estimated_hours),
    totals: {
      levels: Number(row.level_count),
      modules: Number(row.module_count),
      lessons: Number(row.lesson_count),
    },
    unlocked,
    buyerCount: showBuyers ? Number(row.buyer_count) : 0,
  };
}

/** Private PDF (served after unlock) takes precedence over an external link. */
export function downloadLink(row: {
  slug: string;
  kind: 'course' | 'download';
  download_file: string | null;
  download_url: string | null;
}): string | null {
  if (row.download_file) return `/api/v1/selar/download/${row.slug}`;
  return row.kind === 'download' ? row.download_url : null;
}

async function unlockedProductIds(db: Database, userId: string | undefined): Promise<Set<string>> {
  if (!userId) return new Set();
  const rows = await db.many<{ product_id: string }>(
    'SELECT product_id FROM selar_redemptions WHERE user_id = $1',
    [userId],
  );
  return new Set(rows.map((row) => row.product_id));
}

export async function loadProducts(
  db: Database,
  options: { activeOnly: boolean; ids?: string[]; slug?: string },
  userId?: string,
): Promise<{ rows: ProductRow[]; unlocked: Set<string> }> {
  const params: unknown[] = [];
  const where: string[] = [];
  if (options.activeOnly) where.push('sp.is_active = true');
  if (options.slug) {
    params.push(options.slug);
    where.push(`sp.slug = $${params.length}`);
  }
  if (options.ids) {
    params.push(options.ids);
    where.push(`sp.id = ANY($${params.length}::uuid[])`);
  }
  const rows = await db.many<ProductRow>(
    `${PRODUCT_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY sp.sort_order, sp.title`,
    params,
  );
  return { rows, unlocked: await unlockedProductIds(db, userId) };
}

/** The active Selar course product for a program, if the program is sold through the store. */
export async function activeSelarProductForProgram(
  db: Database,
  programId: string,
): Promise<{ id: string; slug: string; price_kobo: number; selar_url: string } | null> {
  return db.one<{ id: string; slug: string; price_kobo: number; selar_url: string }>(
    "SELECT id, slug, price_kobo, selar_url FROM selar_products WHERE program_id = $1 AND kind = 'course' AND is_active = true LIMIT 1",
    [programId],
  );
}

/** Links course products to their programs by slug (run after a content sync adds new programs). Idempotent. */
export async function linkCourseProducts(db: Database): Promise<number> {
  const result = await db.query(
    `UPDATE selar_products sp SET program_id = p.id, title = p.title
       FROM programs p
      WHERE sp.kind = 'course' AND sp.slug = p.slug || '-selar' AND (sp.program_id IS DISTINCT FROM p.id)`,
  );
  return result.rowCount ?? 0;
}

export async function userHasSelarAccess(
  db: Database,
  userId: string | undefined,
  productId: string,
): Promise<boolean> {
  if (!userId) return false;
  return Boolean(
    await db.one('SELECT 1 FROM selar_redemptions WHERE user_id = $1 AND product_id = $2', [
      userId,
      productId,
    ]),
  );
}

async function firstLessonPath(db: Database, programId: string): Promise<string | null> {
  const tree = await loadProgramTree(db, { id: programId });
  if (!tree) return null;
  const first = orderedLessons(tree)[0];
  return first ? `/programs/${tree.program.slug}/lessons/${first.lesson.slug}` : null;
}

async function productBySlug(db: Database, slug: string): Promise<ProductRow | null> {
  const { rows } = await loadProducts(db, { activeOnly: false, slug });
  return rows[0] ?? null;
}

function generateCode(): string {
  const group = () =>
    Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
  return `${group()}-${group()}-${group()}`;
}

/* ============================================================================
 * Public storefront
 * ========================================================================== */

export async function selarRoutes(app: FastifyInstance): Promise<void> {
  const { db } = app.ctx;

  app.get('/selar/store', async (req) => {
    const { rows, unlocked } = await loadProducts(db, { activeOnly: true }, req.user?.id);
    return { items: rows.map((row) => toProductDto(row, unlocked.has(row.id))) };
  });

  app.get('/selar/products/:slug', async (req): Promise<SelarProductDetailDto> => {
    const { slug } = req.params as { slug: string };
    const row = await productBySlug(db, slug);
    if (!row || !row.is_active) throw notFound('Product not found.');
    const unlocked = await userHasSelarAccess(db, req.user?.id, row.id);
    const programDetail = row.program_id ? await programDetailFor(db, app, row.program_id, req.user) : null;
    return { ...toProductDto(row, unlocked), programDetail };
  });

  /**
   * Private course-guide PDF. Only signed-in, e-mail-verified learners who unlocked the product (or staff)
   * can download it; files live in private/selar and are never served by the static handler.
   */
  app.get(
    '/selar/download/:slug',
    { config: { rateLimit: { max: 30, timeWindow: 60_000 } } },
    async (req, reply) => {
      const user = await requireVerified(req);
      const { slug } = req.params as { slug: string };
      const row = await productBySlug(db, slug);
      if (!row || (!row.is_active && user.role !== 'admin' && user.role !== 'owner') || !row.download_file)
        throw notFound('File not found.');
      const isStaff = user.role === 'admin' || user.role === 'owner';
      if (!isStaff && !(await userHasSelarAccess(db, user.id, row.id)))
        throw forbidden('Unlock this purchase first to download the file.');
      const filePath = path.resolve('private/selar', row.download_file);
      const expected = path.resolve('private/selar');
      if (!filePath.startsWith(expected + path.sep)) throw notFound('File not found.');
      let data: Buffer;
      try {
        data = await readFile(filePath);
      } catch {
        throw notFound('File not found.');
      }
      reply.header('content-type', 'application/pdf');
      reply.header('content-disposition', `attachment; filename="${row.slug}.pdf"`);
      reply.header('cache-control', 'private, no-store');
      reply.header('x-content-type-options', 'nosniff');
      return reply.send(data);
    },
  );

  /** Products the signed-in learner has unlocked. */
  app.get('/me/selar', async (req): Promise<{ items: SelarProductDto[] }> => {
    const user = await requireAuth(req);
    const rows = await db.many<ProductRow>(
      `${PRODUCT_SELECT} WHERE sp.id IN (SELECT product_id FROM selar_redemptions WHERE user_id = $1) ORDER BY sp.sort_order, sp.title`,
      [user.id],
    );
    return { items: rows.map((row) => toProductDto(row, true)) };
  });

  /**
   * Unlocks a Selar purchase for the signed-in, e-mail-verified learner. Either the e-mail address used on
   * Selar (must match the account e-mail) or an access code issued by staff is accepted.
   */
  app.post(
    '/selar/unlock',
    { config: { rateLimit: { max: 10, timeWindow: 60_000 } } },
    async (req): Promise<SelarUnlockResultDto> => {
      const user = await requireVerified(req);
      const input = selarUnlockSchema.parse(req.body ?? {});
      const product = await productBySlug(db, input.productSlug);
      if (!product || !product.is_active) throw notFound('Product not found.');

      const existing = await db.one(
        'SELECT 1 FROM selar_redemptions WHERE user_id = $1 AND product_id = $2',
        [user.id, product.id],
      );
      const result = existing
        ? { alreadyUnlocked: true, programId: product.program_id }
        : await db.withTx(async (client) => {
            const locked = (
              await client.query<ProductRow>(`${PRODUCT_SELECT} WHERE sp.id = $1 FOR UPDATE OF sp`, [
                product.id,
              ])
            ).rows[0]!;
            if (input.code) {
              const hash = sha256Hex(normalizeAccessCode(input.code));
              const code = (
                await client.query<{
                  id: string;
                  max_redemptions: number;
                  redemptions: number;
                  expires_at: Date | null;
                  revoked_at: Date | null;
                }>(
                  'SELECT id, max_redemptions, redemptions, expires_at, revoked_at FROM selar_codes WHERE product_id = $1 AND code_hash = $2 FOR UPDATE',
                  [product.id, hash],
                )
              ).rows[0];
              if (!code) throw badRequest('That access code was not recognised. Check it and try again.');
              if (code.revoked_at) throw badRequest('This access code has been cancelled.');
              if (code.expires_at && code.expires_at.getTime() < Date.now())
                throw badRequest('This access code has expired.');
              if (code.redemptions >= code.max_redemptions)
                throw badRequest('This access code has already been used.');
              const redeemed = await client.query(
                "INSERT INTO selar_redemptions (product_id, user_id, method, code_id) VALUES ($1,$2,'code',$3) ON CONFLICT (user_id, product_id) DO NOTHING RETURNING id",
                [product.id, user.id, code.id],
              );
              if (!redeemed.rowCount)
                // Another request for this account won the race: roll back so the code is not spent twice.
                throw conflict('This product is already unlocked for your account.');
              await client.query('UPDATE selar_codes SET redemptions = redemptions + 1 WHERE id = $1', [
                code.id,
              ]);
            } else {
              const email = normalizeEmail(input.email!);
              if (email !== normalizeEmail(user.email ?? ''))
                throw forbidden(
                  'Use the same e-mail address you used to buy this product on Selar. Sign in with that address, or ask the academy to add it.',
                );
              const buyer = (
                await client.query<{ id: string; revoked_at: Date | null }>(
                  'SELECT id, revoked_at FROM selar_buyers WHERE product_id = $1 AND email = $2 FOR UPDATE',
                  [product.id, email],
                )
              ).rows[0];
              if (!buyer || buyer.revoked_at)
                throw new HttpError(
                  404,
                  'buyer_not_found',
                  'We could not find a Selar purchase for this e-mail. Purchases appear here after Selar confirms your order — check the address, or contact the academy.',
                );
              await client.query(
                'UPDATE selar_buyers SET redeemed_user_id = $2, redeemed_at = COALESCE(redeemed_at, now()) WHERE id = $1',
                [buyer.id, user.id],
              );
              const redeemed = await client.query(
                "INSERT INTO selar_redemptions (product_id, user_id, method, buyer_id) VALUES ($1,$2,'email',$3) ON CONFLICT (user_id, product_id) DO NOTHING RETURNING id",
                [product.id, user.id, buyer.id],
              );
              if (!redeemed.rowCount) throw conflict('This product is already unlocked for your account.');
            }
            if (locked.program_id) {
              await client.query(
                "INSERT INTO enrollments (user_id, program_id, source) VALUES ($1,$2,'selar') ON CONFLICT (user_id, program_id) DO NOTHING",
                [user.id, locked.program_id],
              );
            }
            return { alreadyUnlocked: false, programId: locked.program_id };
          });

      if (!result.alreadyUnlocked) {
        await auditFromRequest(db, req, 'selar.unlocked', 'selar_product', product.id, {
          method: input.code ? 'code' : 'email',
        });
        if (product.program_slug)
          recordEvent(db, EVENTS.enroll, {
            userId: user.id,
            metadata: { programSlug: product.program_slug },
          });
      }
      const refreshed = await productBySlug(db, product.slug);
      return {
        unlocked: true,
        alreadyUnlocked: result.alreadyUnlocked,
        product: toProductDto(refreshed!, true),
        downloadUrl: downloadLink(product),
        continueUrl: result.programId ? await firstLessonPath(db, result.programId) : null,
      };
    },
  );
}

async function programDetailFor(
  db: Database,
  app: FastifyInstance,
  programId: string,
  user: UserRow | null,
): Promise<SelarProductDetailDto['programDetail']> {
  const tree = await loadProgramTree(db, { id: programId });
  if (!tree) return null;
  if (tree.program.status !== 'published' && !(user && (user.role === 'admin' || user.role === 'owner')))
    return null;
  return buildProgramDetail(app, tree, user);
}

/* ============================================================================
 * Staff management
 * ========================================================================== */

export async function adminSelarRoutes(app: FastifyInstance): Promise<void> {
  const { db } = app.ctx;

  app.get('/selar/overview', async (req): Promise<AdminSelarOverviewDto> => {
    await requireAdmin(req);
    const row = await db.one<{
      products: string;
      active_products: string;
      buyers: string;
      redeemed: string;
      codes: string;
      revenue_kobo: string;
    }>(`SELECT
         (SELECT count(*) FROM selar_products)::text AS products,
         (SELECT count(*) FROM selar_products WHERE is_active)::text AS active_products,
         (SELECT count(*) FROM selar_buyers WHERE revoked_at IS NULL)::text AS buyers,
         (SELECT count(*) FROM selar_redemptions)::text AS redeemed,
         (SELECT count(*) FROM selar_codes WHERE revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now()) AND redemptions < max_redemptions)::text AS codes,
         (SELECT COALESCE(sum(sp.price_kobo), 0) FROM selar_buyers b JOIN selar_products sp ON sp.id = b.product_id WHERE b.revoked_at IS NULL)::text AS revenue_kobo`);
    return {
      products: Number(row?.products ?? 0),
      activeProducts: Number(row?.active_products ?? 0),
      buyers: Number(row?.buyers ?? 0),
      redeemed: Number(row?.redeemed ?? 0),
      accessCodes: Number(row?.codes ?? 0),
      revenueKobo: Number(row?.revenue_kobo ?? 0),
    };
  });

  app.get('/selar/products', async (req): Promise<{ items: AdminSelarProductDto[] }> => {
    await requireAdmin(req);
    const rows = await db.many<ProductRow & { redeemed_count: string; code_count: string }>(
      `SELECT ${PRODUCT_COLUMNS},
       (SELECT count(*) FROM selar_redemptions r WHERE r.product_id = sp.id)::text AS redeemed_count,
       (SELECT count(*) FROM selar_codes c WHERE c.product_id = sp.id AND c.revoked_at IS NULL
          AND (c.expires_at IS NULL OR c.expires_at > now()) AND c.redemptions < c.max_redemptions)::text AS code_count
       FROM selar_products sp
       LEFT JOIN programs p ON p.id = sp.program_id
       LEFT JOIN LATERAL (
         SELECT count(DISTINCT lv.id) AS level_count, count(l.id) AS lesson_count
         FROM levels lv LEFT JOIN modules m ON m.level_id = lv.id LEFT JOIN lessons l ON l.module_id = m.id
         WHERE lv.program_id = sp.program_id
       ) lc ON true
       LEFT JOIN LATERAL (
         SELECT count(*) AS module_count FROM modules m JOIN levels lv ON lv.id = m.level_id
         WHERE lv.program_id = sp.program_id
       ) mc ON true
       LEFT JOIN LATERAL (
         SELECT count(*) AS buyer_count FROM selar_buyers b
         WHERE b.product_id = sp.id AND b.revoked_at IS NULL
       ) bc ON true
       ORDER BY sp.sort_order, sp.title`,
    );
    return {
      items: rows.map((row) => ({
        ...toProductDto(row, false, true),
        downloadUrl: row.download_url,
        downloadFile: row.download_file,
        createdAt: isoRequired(row.created_at),
        updatedAt: isoRequired(row.updated_at),
        redeemedCount: Number(row.redeemed_count),
        activeCodeCount: Number(row.code_count),
      })),
    };
  });

  app.post(
    '/selar/products',
    { config: { rateLimit: { max: 30, timeWindow: 60_000 } } },
    async (req, reply) => {
      const admin = await requireAdmin(req);
      const input = selarProductCreateSchema.parse(req.body ?? {});
      assertSelarUrl(input.selarUrl);
      if (input.kind === 'course') {
        const program = await db.one<{
          id: string;
          slug: string;
          title: string;
          tagline: string;
          summary: string;
          sort_order: number;
        }>('SELECT id, slug, title, tagline, summary, sort_order FROM programs WHERE id = $1', [
          input.programId,
        ]);
        if (!program) throw notFound('Program not found.');
        const existing = await db.one('SELECT 1 FROM selar_products WHERE program_id = $1', [program.id]);
        if (existing) throw conflict('This program already has a Selar product.');
        const row = await db.one<{ id: string; slug: string }>(
          `INSERT INTO selar_products (slug, kind, program_id, title, tagline, description_md, selar_url, price_kobo, sort_order, created_by)
         VALUES ($1,'course',$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, slug`,
          [
            `${program.slug}-selar`,
            program.id,
            program.title,
            program.tagline,
            program.summary,
            input.selarUrl,
            input.priceKobo,
            program.sort_order,
            admin.id,
          ],
        );
        await auditFromRequest(db, req, 'selar.product_created', 'selar_product', row!.id);
        reply.code(201);
        return { id: row!.id, slug: row!.slug };
      }
      const row = await db
        .one<{ id: string; slug: string }>(
          `INSERT INTO selar_products (slug, kind, title, tagline, description_md, selar_url, price_kobo, download_url, sort_order, created_by)
       VALUES ($1,'download',$2,$3,$4,$5,$6,$7,1000,$8) RETURNING id, slug`,
          [
            input.slug,
            input.title,
            input.tagline,
            input.descriptionMd,
            input.selarUrl,
            input.priceKobo,
            input.downloadUrl || null,
            admin.id,
          ],
        )
        .catch((error: unknown) => {
          if ((error as { code?: string }).code === '23505')
            throw conflict('A product with this slug already exists.');
          throw error;
        });
      await auditFromRequest(db, req, 'selar.product_created', 'selar_product', row!.id);
      reply.code(201);
      return { id: row!.id, slug: row!.slug };
    },
  );

  app.patch('/selar/products/:id', async (req) => {
    await requireAdmin(req);
    const { id } = req.params as { id: string };
    const input = selarProductUpdateSchema.parse(req.body ?? {});
    const current = await db.one<ProductRow>(`${PRODUCT_SELECT} WHERE sp.id = $1`, [id]);
    if (!current) throw notFound('Product not found.');
    if (input.selarUrl !== undefined) assertSelarUrl(input.selarUrl);
    const nextUrl = input.selarUrl ?? current.selar_url;
    if (input.isActive === true && current.is_active === false) {
      if (!nextUrl) throw badRequest('Add the Selar product link before switching this product on.');
      if (current.price_kobo <= 0 && (input.priceKobo ?? current.price_kobo) <= 0)
        throw badRequest('Set a price before switching this product on.');
    }
    const row = await db.one<ProductRow>(
      `UPDATE selar_products SET
         title = COALESCE($2, title), tagline = COALESCE($3, tagline), description_md = COALESCE($4, description_md),
         selar_url = COALESCE($5, selar_url), price_kobo = COALESCE($6, price_kobo),
         download_url = CASE WHEN $7::boolean THEN $8 ELSE download_url END,
         is_active = COALESCE($9, is_active), sort_order = COALESCE($10, sort_order)
       WHERE id = $1 RETURNING *, NULL AS program_slug, NULL AS program_title, NULL AS program_accent,
         NULL AS program_icon, NULL AS program_category, NULL AS estimated_hours, '0' AS level_count,
         '0' AS module_count, '0' AS lesson_count, '0' AS buyer_count`,
      [
        id,
        input.title ?? null,
        input.tagline ?? null,
        input.descriptionMd ?? null,
        input.selarUrl ?? null,
        input.priceKobo ?? null,
        input.downloadUrl !== undefined,
        input.downloadUrl || null,
        input.isActive ?? null,
        input.sortOrder ?? null,
      ],
    );
    await auditFromRequest(db, req, 'selar.product_updated', 'selar_product', id, {
      active: input.isActive,
    });
    return { ok: true, isActive: row!.is_active, selarUrl: row!.selar_url, priceKobo: row!.price_kobo };
  });

  /* ------------------------------------------------------------------ buyers */

  app.get('/selar/products/:id/buyers', async (req) => {
    await requireAdmin(req);
    const { id } = req.params as { id: string };
    const rows = await db.many<{
      id: string;
      email: string;
      order_reference: string | null;
      note: string;
      redeemed_at: Date | null;
      revoked_at: Date | null;
      created_at: Date;
      user_id: string | null;
      user_name: string | null;
      user_email: string | null;
    }>(
      `SELECT b.id, b.email, b.order_reference, b.note, b.redeemed_at, b.revoked_at, b.created_at,
         u.id AS user_id, u.name AS user_name, u.email AS user_email
       FROM selar_buyers b LEFT JOIN users u ON u.id = b.redeemed_user_id
       WHERE b.product_id = $1 ORDER BY b.created_at DESC LIMIT 1000`,
      [id],
    );
    const items: AdminSelarBuyerDto[] = rows.map((row) => ({
      id: row.id,
      email: row.email,
      orderReference: row.order_reference,
      note: row.note,
      redeemedAt: iso(row.redeemed_at),
      redeemedUser: row.user_id
        ? { id: row.user_id, name: row.user_name ?? '', email: row.user_email ?? '' }
        : null,
      revokedAt: iso(row.revoked_at),
      createdAt: isoRequired(row.created_at),
    }));
    return { items };
  });

  app.post('/selar/products/:id/buyers/import', async (req) => {
    const admin = await requireAdmin(req);
    const { id } = req.params as { id: string };
    const product = await db.one<{ id: string; kind: string }>(
      'SELECT id, kind FROM selar_products WHERE id = $1',
      [id],
    );
    if (!product) throw notFound('Product not found.');
    const input = selarBuyerImportSchema.parse(req.body ?? {});
    const parsed = parseBuyerCsv(input.csv);
    if (!parsed.buyers.length)
      throw badRequest(`No valid e-mail addresses found. ${parsed.skipped} row(s) were skipped.`);
    const inserted = await db.withTx(async (client) => {
      let count = 0;
      for (const buyer of parsed.buyers) {
        const result = await client.query(
          `INSERT INTO selar_buyers (product_id, email, order_reference, note, created_by) VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (product_id, email) DO UPDATE SET
             order_reference = COALESCE(EXCLUDED.order_reference, selar_buyers.order_reference),
             revoked_at = NULL
           WHERE selar_buyers.revoked_at IS NOT NULL`,
          [id, buyer.email, buyer.orderReference, input.note, admin.id],
        );
        count += result.rowCount ?? 0;
      }
      return count;
    });
    await auditFromRequest(db, req, 'selar.buyers_imported', 'selar_product', id, {
      rows: parsed.buyers.length,
    });
    return {
      received: parsed.buyers.length,
      skipped: parsed.skipped,
      duplicates: parsed.duplicates,
      changed: inserted,
    };
  });

  app.post('/selar/products/:id/buyers', async (req, reply) => {
    const admin = await requireAdmin(req);
    const { id } = req.params as { id: string };
    const input = selarBuyerAddSchema.parse(req.body ?? {});
    const product = await db.one('SELECT 1 FROM selar_products WHERE id = $1', [id]);
    if (!product) throw notFound('Product not found.');
    const row = await db.one<{ id: string }>(
      `INSERT INTO selar_buyers (product_id, email, order_reference, note, created_by) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (product_id, email) DO UPDATE SET revoked_at = NULL, order_reference = COALESCE(EXCLUDED.order_reference, selar_buyers.order_reference)
       RETURNING id`,
      [id, input.email, input.orderReference ?? null, input.note, admin.id],
    );
    await auditFromRequest(db, req, 'selar.buyer_added', 'selar_buyer', row!.id);
    reply.code(201);
    return { id: row!.id };
  });

  /** Revoking a buyer also revokes the Selar enrolments they unlocked. */
  app.post('/selar/buyers/:id/revoke', async (req) => {
    await requireAdmin(req);
    const { id } = req.params as { id: string };
    await db.withTx(async (client) => {
      const buyer = (
        await client.query<{ id: string; product_id: string; redeemed_user_id: string | null }>(
          'SELECT id, product_id, redeemed_user_id FROM selar_buyers WHERE id = $1 FOR UPDATE',
          [id],
        )
      ).rows[0];
      if (!buyer) throw notFound('Buyer not found.');
      await client.query('UPDATE selar_buyers SET revoked_at = now() WHERE id = $1', [id]);
      if (buyer.redeemed_user_id) {
        await client.query('DELETE FROM selar_redemptions WHERE buyer_id = $1', [id]);
        await client.query(
          `UPDATE enrollments SET status = 'revoked' WHERE user_id = $1 AND source = 'selar'
             AND program_id = (SELECT program_id FROM selar_products WHERE id = $2)`,
          [buyer.redeemed_user_id, buyer.product_id],
        );
      }
    });
    await auditFromRequest(db, req, 'selar.buyer_revoked', 'selar_buyer', id);
    return { ok: true };
  });

  /* ------------------------------------------------------------------ access codes */

  app.get('/selar/products/:id/codes', async (req) => {
    await requireAdmin(req);
    const { id } = req.params as { id: string };
    const rows = await db.many<{
      id: string;
      label: string;
      max_redemptions: number;
      redemptions: number;
      expires_at: Date | null;
      revoked_at: Date | null;
      created_at: Date;
    }>(
      'SELECT id, label, max_redemptions, redemptions, expires_at, revoked_at, created_at FROM selar_codes WHERE product_id = $1 ORDER BY created_at DESC LIMIT 500',
      [id],
    );
    const items: AdminSelarCodeDto[] = rows.map((row) => ({
      id: row.id,
      label: row.label,
      maxRedemptions: row.max_redemptions,
      redemptions: row.redemptions,
      expiresAt: iso(row.expires_at),
      revokedAt: iso(row.revoked_at),
      createdAt: isoRequired(row.created_at),
    }));
    return { items };
  });

  /** Creates codes. Raw codes are returned once and never stored (only their SHA-256 hash is kept). */
  app.post('/selar/products/:id/codes', async (req, reply) => {
    const admin = await requireAdmin(req);
    const { id } = req.params as { id: string };
    const input = selarCodeCreateSchema.parse(req.body ?? {});
    const product = await db.one('SELECT 1 FROM selar_products WHERE id = $1', [id]);
    if (!product) throw notFound('Product not found.');
    const codes: string[] = [];
    const seen = new Set<string>();
    while (codes.length < input.count) {
      const code = generateCode();
      if (seen.has(code)) continue;
      seen.add(code);
      codes.push(code);
    }
    await db.withTx(async (client) => {
      for (const code of codes) {
        await client.query(
          `INSERT INTO selar_codes (product_id, code_hash, label, max_redemptions, expires_at, created_by)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [
            id,
            sha256Hex(code),
            input.label,
            input.maxRedemptions,
            input.expiresAt ? new Date(input.expiresAt) : null,
            admin.id,
          ],
        );
      }
    });
    await auditFromRequest(db, req, 'selar.codes_created', 'selar_product', id, { count: codes.length });
    reply.code(201);
    return { codes };
  });

  app.post('/selar/codes/:id/revoke', async (req) => {
    await requireAdmin(req);
    const { id } = req.params as { id: string };
    const row = await db.one('UPDATE selar_codes SET revoked_at = now() WHERE id = $1 RETURNING id', [id]);
    if (!row) throw notFound('Access code not found.');
    await auditFromRequest(db, req, 'selar.code_revoked', 'selar_code', id);
    return { ok: true };
  });
}

function assertSelarUrl(value: string): void {
  if (value && !isSelarUrl(value)) throw badRequest('Use the product link from Selar (https://selar.co/…).');
}
