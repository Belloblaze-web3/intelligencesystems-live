import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  api,
  createStaff,
  lessonIds,
  programDetail,
  register,
  registerVerified,
  seedSampleProgram,
  setupHarness,
  teardownHarness,
  type Authed,
  type Harness,
} from './helpers';
import { linkCourseProducts } from '../src/server/modules/selar';
import type {
  AdminSelarOverviewDto,
  AdminSelarProductDto,
  LessonDetailDto,
  SelarProductDetailDto,
  SelarProductDto,
  SelarUnlockResultDto,
} from '../src/shared/api';
import {
  formatNaira,
  isSelarUrl,
  normalizeAccessCode,
  parseBuyerCsv,
  ACCESS_CODE_PATTERN,
} from '../src/shared/selar';

let h: Harness;
let admin: Authed;
let programId = '';
let courseProductId = '';
const COURSE = 'sample-program-selar';
const codesRef: string[] = [];

beforeAll(async () => {
  h = await setupHarness();
  const result = await seedSampleProgram(h);
  programId = result.programId;
  admin = await createStaff(h, 'admin');
});
afterAll(async () => teardownHarness(h));

async function unlock(auth: Authed | null, body: Record<string, unknown>) {
  return api(h, auth, 'POST', '/api/v1/selar/unlock', body);
}

describe('selar helpers', () => {
  it('formats naira and normalises access codes', () => {
    expect(formatNaira(250000)).toBe('₦2,500');
    expect(formatNaira(250050)).toBe('₦2,500.50');
    expect(normalizeAccessCode(' k7qm 3xpr 9vtb ')).toBe('K7QM-3XPR-9VTB');
    expect(normalizeAccessCode('O7QM-3XPR-9VTB')).toBe('07QM-3XPR-9VTB');
    expect(ACCESS_CODE_PATTERN.test('K7QM-3XPR-9VTB')).toBe(true);
    expect(ACCESS_CODE_PATTERN.test('K7QM3XPR9VTB')).toBe(false);
    expect(isSelarUrl('https://selar.co/abc123')).toBe(true);
    expect(isSelarUrl('http://selar.co/abc123')).toBe(false);
    expect(isSelarUrl('https://evil.example.com/selar.co')).toBe(false);
  });

  it('parses Selar order exports and plain lists', () => {
    const csv = parseBuyerCsv(
      'Buyer Name,Buyer Email,Order ID\nAda,Ada@Example.com,ORD-1\n,,bad\nBola,bola@example.com,ORD-2\nAda,ada@example.com,ORD-3\n',
    );
    expect(csv.buyers).toEqual([
      { email: 'ada@example.com', orderReference: 'ORD-1' },
      { email: 'bola@example.com', orderReference: 'ORD-2' },
    ]);
    expect(csv.skipped).toBe(1);
    expect(csv.duplicates).toBe(1);
    const plain = parseBuyerCsv('one@example.com\ntwo@example.com, INV-9\n');
    expect(plain.buyers.map((buyer) => buyer.email)).toEqual(['one@example.com', 'two@example.com']);
    expect(plain.buyers[1]!.orderReference).toBe('INV-9');
    const tsv = parseBuyerCsv('Email\tReference\na@example.com\tT-1');
    expect(tsv.buyers[0]).toEqual({ email: 'a@example.com', orderReference: 'T-1' });
  });
});

describe('selar store management', () => {
  it('is restricted to administrators', async () => {
    const learner = await registerVerified(h, 'peek@example.com');
    expect((await api(h, learner, 'GET', '/api/v1/admin/selar/products')).statusCode).toBe(403);
    expect((await api(h, learner, 'GET', '/api/v1/admin/selar/overview')).statusCode).toBe(403);
    expect((await api(h, null, 'GET', '/api/v1/admin/selar/products')).statusCode).toBe(401);
  });

  it('creates a course product, which starts inactive', async () => {
    const res = await api(h, admin, 'POST', '/api/v1/admin/selar/products', {
      kind: 'course',
      programId,
      selarUrl: 'https://selar.co/isa-sample',
      priceKobo: 1_500_000,
    });
    expect(res.statusCode, res.body).toBe(201);
    const body = res.json() as { id: string; slug: string };
    expect(body.slug).toBe(COURSE);
    courseProductId = body.id;
    const list = await api(h, admin, 'GET', '/api/v1/admin/selar/products');
    const items = (list.json() as { items: AdminSelarProductDto[] }).items;
    expect(items.find((item) => item.id === courseProductId)?.isActive).toBe(false);
    // Wave-3 vendor guides (migration 014) are already live, so only look at this test's product.
    const emptyStore = (await api(h, null, 'GET', '/api/v1/selar/store')).json() as {
      items: SelarProductDto[];
    };
    expect(emptyStore.items.filter((item) => item.slug === COURSE)).toEqual([]);
    // Inactive products are still free to enrol.
    const learner = await registerVerified(h, 'free@example.com');
    expect((await api(h, learner, 'POST', '/api/v1/programs/sample-program/enroll')).statusCode).toBe(201);
  });

  it('refuses to switch a product on without a Selar link or price', async () => {
    await api(h, admin, 'PATCH', `/api/v1/admin/selar/products/${courseProductId}`, { priceKobo: 0 });
    const res = await api(h, admin, 'PATCH', `/api/v1/admin/selar/products/${courseProductId}`, {
      isActive: true,
    });
    expect(res.statusCode).toBe(400);
    const bad = await api(h, admin, 'PATCH', `/api/v1/admin/selar/products/${courseProductId}`, {
      selarUrl: 'https://example.com/not-selar',
    });
    expect(bad.statusCode).toBe(400);
  });

  it('rejects a duplicate course product for the same program', async () => {
    const res = await api(h, admin, 'POST', '/api/v1/admin/selar/products', {
      kind: 'course',
      programId,
      selarUrl: '',
      priceKobo: 100,
    });
    expect(res.statusCode).toBe(409);
  });

  it('keeps an active Selar course in the catalog, marked as sold on Selar', async () => {
    const res = await api(h, admin, 'PATCH', `/api/v1/admin/selar/products/${courseProductId}`, {
      priceKobo: 1_500_000,
      isActive: true,
    });
    expect(res.statusCode, res.body).toBe(200);

    const catalog = (await api(h, null, 'GET', '/api/v1/programs')).json() as {
      items: { slug: string; selar: { productSlug: string; priceKobo: number } | null }[];
    };
    const listed = catalog.items.find((item) => item.slug === 'sample-program');
    expect(listed).toBeDefined();
    expect(listed!.selar).toMatchObject({ productSlug: COURSE, priceKobo: 1_500_000 });

    const store = (await api(h, null, 'GET', '/api/v1/selar/store')).json() as { items: SelarProductDto[] };
    const mine = store.items.filter((item) => item.slug === COURSE);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      slug: COURSE,
      kind: 'course',
      priceKobo: 1_500_000,
      selarUrl: 'https://selar.co/isa-sample',
      unlocked: false,
      totals: { levels: 3, lessons: 7 },
      program: { slug: 'sample-program' },
    });

    const detail = (
      await api(h, null, 'GET', `/api/v1/selar/products/${COURSE}`)
    ).json() as SelarProductDetailDto;
    expect(detail.programDetail?.levels).toHaveLength(3);

    const program = await programDetail(h, null);
    expect(program.selar).toMatchObject({ productSlug: COURSE, priceKobo: 1_500_000, unlocked: false });
  });

  it('blocks free enrolment of a Selar course', async () => {
    const learner = await registerVerified(h, 'blocked@example.com');
    const res = await api(h, learner, 'POST', '/api/v1/programs/sample-program/enroll');
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ error: { code: 'selar_required' } });
  });
});

describe('selar buyer unlock by e-mail', () => {
  it('imports buyers from a CSV and reports skipped rows', async () => {
    const res = await api(h, admin, 'POST', `/api/v1/admin/selar/products/${courseProductId}/buyers/import`, {
      csv: 'Buyer Email,Order ID\nada@example.com,ORD-100\nnot-an-email,ORD-101\n',
      note: 'Selar export 1 Dec',
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ received: 1, skipped: 1, changed: 1 });
    const list = await api(h, admin, 'GET', `/api/v1/admin/selar/products/${courseProductId}/buyers`);
    expect((list.json() as { items: { email: string }[] }).items.map((b) => b.email)).toEqual([
      'ada@example.com',
    ]);
  });

  it('rejects unlocking with an e-mail that is not the account e-mail', async () => {
    const someone = await registerVerified(h, 'someone@example.com');
    const res = await unlock(someone, { productSlug: COURSE, email: 'ada@example.com' });
    expect(res.statusCode).toBe(403);
  });

  it('rejects an account with no Selar purchase', async () => {
    const nobuyer = await registerVerified(h, 'nobuyer@example.com');
    const res = await unlock(nobuyer, { productSlug: COURSE, email: 'nobuyer@example.com' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: { code: 'buyer_not_found' } });
  });

  it('requires a verified account', async () => {
    const pending = await register(h, 'pending@example.com');
    const res = await unlock(pending, { productSlug: COURSE, email: 'pending@example.com' });
    expect(res.statusCode).toBe(403);
  });

  it('unlocks the course for the matching buyer and enrols them through Selar', async () => {
    const ada = await registerVerified(h, 'ada@example.com', 'Ada Buyer');
    const res = await unlock(ada, { productSlug: COURSE, email: 'Ada@Example.com ' });
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json() as SelarUnlockResultDto;
    expect(body).toMatchObject({ unlocked: true, alreadyUnlocked: false, downloadUrl: null });
    expect(body.continueUrl).toMatch(/^\/programs\/sample-program\/lessons\/.+/);

    const program = await programDetail(h, ada);
    expect(program.enrollment?.source).toBe('selar');
    expect(program.selar?.unlocked).toBe(true);

    const lessons = await lessonIds(h);
    const locked = lessons.find((lesson) => !lesson.slug.includes('preview'));
    const lockedDetail = await api(
      h,
      ada,
      'GET',
      `/api/v1/programs/sample-program/lessons/${lessons[0]!.slug}`,
    );
    expect((lockedDetail.json() as LessonDetailDto).locked).toBe(false);
    expect(locked).toBeDefined();

    const mine = (await api(h, ada, 'GET', '/api/v1/me/selar')).json() as { items: SelarProductDto[] };
    expect(mine.items.map((item) => item.slug)).toEqual([COURSE]);
    const store = (await api(h, ada, 'GET', '/api/v1/selar/store')).json() as { items: SelarProductDto[] };
    expect(store.items.find((item) => item.slug === COURSE)!.unlocked).toBe(true);

    // Unlocking again is idempotent.
    const again = await unlock(ada, { productSlug: COURSE, email: 'ada@example.com' });
    expect(again.statusCode).toBe(200);
    expect((again.json() as SelarUnlockResultDto).alreadyUnlocked).toBe(true);
  });

  it('revoking a buyer revokes their Selar enrolment', async () => {
    const list = await api(h, admin, 'GET', `/api/v1/admin/selar/products/${courseProductId}/buyers`);
    const buyer = (
      list.json() as { items: { id: string; email: string; redeemedUser: { name: string } | null }[] }
    ).items.find((item) => item.email === 'ada@example.com')!;
    expect(buyer.redeemedUser?.name).toBe('Ada Buyer');
    const res = await api(h, admin, 'POST', `/api/v1/admin/selar/buyers/${buyer.id}/revoke`);
    expect(res.statusCode).toBe(200);
    const row = await h.db.one<{ status: string }>(
      "SELECT status FROM enrollments WHERE source = 'selar' AND program_id = $1",
      [programId],
    );
    expect(row?.status).toBe('revoked');
    const lessons = await lessonIds(h);
    const ada = await api(h, null, 'GET', '/api/v1/selar/store');
    expect((ada.json() as { items: SelarProductDto[] }).items[0]!.unlocked).toBe(false);
    expect(lessons.length).toBeGreaterThan(0);
  });
});

describe('selar access codes', () => {
  it('creates one-time codes and lists them without exposing the raw value', async () => {
    const res = await api(h, admin, 'POST', `/api/v1/admin/selar/products/${courseProductId}/codes`, {
      count: 3,
      label: 'Gift batch',
    });
    expect(res.statusCode, res.body).toBe(201);
    const codes = (res.json() as { codes: string[] }).codes;
    expect(codes).toHaveLength(3);
    for (const code of codes) expect(code).toMatch(ACCESS_CODE_PATTERN);
    const list = await api(h, admin, 'GET', `/api/v1/admin/selar/products/${courseProductId}/codes`);
    const items = (list.json() as { items: { redemptions: number }[] }).items;
    expect(items).toHaveLength(3);
    expect(list.body).not.toContain(codes[0]!.replace(/-/g, ''));
    expect(items.every((item) => item.redemptions === 0)).toBe(true);
    codesRef.length = 0;
    codesRef.push(...codes);
  });

  it('unlocks with a code typed in any style, and refuses reuse and wrong codes', async () => {
    const learner = await registerVerified(h, 'coder@example.com', 'Coder');
    const wrong = await unlock(learner, { productSlug: COURSE, code: 'AAAA-BBBB-CCCC' });
    expect(wrong.statusCode).toBe(400);
    const ok = await unlock(learner, {
      productSlug: COURSE,
      code: codesRef[0]!.toLowerCase().replace(/-/g, ' '),
    });
    expect(ok.statusCode, ok.body).toBe(200);
    const other = await registerVerified(h, 'coder2@example.com');
    const reuse = await unlock(other, { productSlug: COURSE, code: codesRef[0]! });
    expect(reuse.statusCode).toBe(400);
    expect(reuse.json()).toMatchObject({ error: { code: 'bad_request' } });
    const second = await unlock(other, { productSlug: COURSE, code: codesRef[1]! });
    expect(second.statusCode).toBe(200);
  });

  it('honours expiry and revocation', async () => {
    const expired = await api(h, admin, 'POST', `/api/v1/admin/selar/products/${courseProductId}/codes`, {
      count: 1,
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    });
    const expiredCode = (expired.json() as { codes: string[] }).codes[0]!;
    const learner = await registerVerified(h, 'late@example.com');
    const res = await unlock(learner, { productSlug: COURSE, code: expiredCode });
    expect(res.statusCode).toBe(400);
    expect((res.json() as { error: { message: string } }).error.message).toMatch(/expired/);

    const live = await api(h, admin, 'POST', `/api/v1/admin/selar/products/${courseProductId}/codes`, {
      count: 1,
    });
    const liveCode = (live.json() as { codes: string[] }).codes[0]!;
    const codes = await api(h, admin, 'GET', `/api/v1/admin/selar/products/${courseProductId}/codes`);
    const target = (codes.json() as { items: { id: string; createdAt: string }[] }).items[0]!;
    expect((await api(h, admin, 'POST', `/api/v1/admin/selar/codes/${target.id}/revoke`)).statusCode).toBe(
      200,
    );
    const revoked = await unlock(learner, { productSlug: COURSE, code: liveCode });
    expect(revoked.statusCode).toBe(400);
    expect((revoked.json() as { error: { message: string } }).error.message).toMatch(/cancelled/);
  });
});

describe('selar download products', () => {
  it('creates, activates and unlocks a download product', async () => {
    const created = await api(h, admin, 'POST', '/api/v1/admin/selar/products', {
      kind: 'download',
      slug: 'starter-kit',
      title: 'AI Productivity Starter Kit',
      tagline: 'Use AI productively',
      selarUrl: 'https://selar.co/starter-kit',
      priceKobo: 250_000,
      downloadUrl: 'https://cdn.example.com/starter-kit.pdf',
    });
    expect(created.statusCode, created.body).toBe(201);
    const id = (created.json() as { id: string }).id;
    await api(h, admin, 'PATCH', `/api/v1/admin/selar/products/${id}`, { isActive: true });
    const store = (await api(h, null, 'GET', '/api/v1/selar/store')).json() as { items: SelarProductDto[] };
    const kit = store.items.find((item) => item.slug === 'starter-kit')!;
    expect(kit).toMatchObject({ kind: 'download', priceKobo: 250_000, program: null });

    const buyer = await registerVerified(h, 'kit@example.com');
    await api(h, admin, 'POST', `/api/v1/admin/selar/products/${id}/buyers`, { email: 'kit@example.com' });
    const res = await unlock(buyer, { productSlug: 'starter-kit', email: 'kit@example.com' });
    expect(res.statusCode, res.body).toBe(200);
    expect((res.json() as SelarUnlockResultDto).downloadUrl).toBe('https://cdn.example.com/starter-kit.pdf');
    expect((res.json() as SelarUnlockResultDto).continueUrl).toBeNull();
    const overview = (
      await api(h, admin, 'GET', '/api/v1/admin/selar/overview')
    ).json() as AdminSelarOverviewDto;
    // 15 seeded products, plus the 5 live wave-3 vendor guides (migration 014) once the content sync has run.
    expect(overview.products).toBeGreaterThanOrEqual(15);
    expect(overview.activeProducts).toBeGreaterThanOrEqual(7);
    expect(overview.buyers).toBeGreaterThanOrEqual(1);
    expect(overview.revenueKobo).toBe(250_000);
  });
});

describe('selar security regressions', () => {
  it('hides buyer counts from public store responses', async () => {
    const store = (await api(h, null, 'GET', '/api/v1/selar/store')).json() as { items: SelarProductDto[] };
    expect(store.items.length).toBeGreaterThan(0);
    for (const item of store.items) expect(item.buyerCount).toBe(0);
    const detail = (await api(h, null, 'GET', `/api/v1/selar/products/${COURSE}`)).json() as SelarProductDto;
    expect(detail.buyerCount).toBe(0);
    expect(detail.downloadUrl).toBeNull();
    const adminList = (await api(h, admin, 'GET', '/api/v1/admin/selar/products')).json() as {
      items: AdminSelarProductDto[];
    };
    expect(adminList.items.some((item) => item.buyerCount > 0)).toBe(true);
  });

  it('answers invalid identifiers with 400, not 500', async () => {
    const res = await api(h, admin, 'PATCH', '/api/v1/admin/selar/products/not-a-uuid', { title: 'x' });
    expect(res.statusCode).toBe(400);
    expect(res.body).not.toMatch(/stack|at Object/);
  });

  it('does not spend a code twice when the same account unlocks again', async () => {
    const created = await api(h, admin, 'POST', `/api/v1/admin/selar/products/${courseProductId}/codes`, {
      count: 1,
      maxRedemptions: 1,
    });
    const code = (created.json() as { codes: string[] }).codes[0]!;
    const learner = await registerVerified(h, 'twice@example.com');
    const first = await unlock(learner, { productSlug: COURSE, code });
    expect(first.statusCode, first.body).toBe(200);
    const again = await unlock(learner, { productSlug: COURSE, code });
    expect(again.statusCode, again.body).toBe(200);
    expect((again.json() as SelarUnlockResultDto).alreadyUnlocked).toBe(true);
    const codes = (
      await api(h, admin, 'GET', `/api/v1/admin/selar/products/${courseProductId}/codes`)
    ).json() as {
      items: { label: string; maxRedemptions: number; redemptions: number }[];
    };
    const used = codes.items.filter((item) => item.maxRedemptions === 1 && item.redemptions > 0);
    expect(used.every((item) => item.redemptions === 1)).toBe(true);
  });

  it('never reveals whether other people are buyers', async () => {
    const learner = await registerVerified(h, 'nosy@example.com');
    const other = await unlock(learner, { productSlug: COURSE, email: 'kit@example.com' });
    expect(other.statusCode).toBe(403);
  });

  it('serves a private course-guide PDF only to learners who unlocked the purchase', async () => {
    const fs = await import('node:fs/promises');
    const path = await import('node:path');
    const dir = path.resolve('private/selar');
    const file = path.join(dir, 'sample-program.pdf');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(file, '%PDF-1.4\n% test\n');
    try {
      await h.db.query("UPDATE selar_products SET download_file = 'sample-program.pdf' WHERE slug = $1", [
        COURSE,
      ]);
      const url = `/api/v1/selar/download/${COURSE}`;

      const anon = await api(h, null, 'GET', url);
      expect(anon.statusCode).toBe(401);

      await h.db.query("INSERT INTO selar_buyers (product_id, email) VALUES ($1, 'dl-buyer@example.com')", [
        courseProductId,
      ]);
      const buyer = await registerVerified(h, 'dl-buyer@example.com', 'Guide Buyer');
      const notYet = await api(h, buyer, 'GET', url);
      expect(notYet.statusCode).toBe(403);
      expect(notYet.body).not.toContain('%PDF');

      const unlocked = await unlock(buyer, { productSlug: COURSE, email: 'dl-buyer@example.com' });
      expect(unlocked.statusCode, unlocked.body).toBe(200);
      expect((unlocked.json() as SelarUnlockResultDto).downloadUrl).toBe(url);

      const ok = await api(h, buyer, 'GET', url);
      expect(ok.statusCode, ok.body).toBe(200);
      expect(ok.headers['content-type']).toMatch(/application\/pdf/);
      expect(ok.headers['cache-control']).toMatch(/no-store/);
      expect(ok.body.startsWith('%PDF')).toBe(true);

      const mine = (await api(h, buyer, 'GET', '/api/v1/me/selar')).json() as { items: SelarProductDto[] };
      expect(mine.items[0]!.downloadUrl).toBe(url);

      const missing = await api(h, buyer, 'GET', '/api/v1/selar/download/not-a-product');
      expect(missing.statusCode).toBe(404);
    } finally {
      await fs.rm(file, { force: true });
    }
  });
});

describe('linkCourseProducts', () => {
  it('links a course product created before its program was imported, idempotently', async () => {
    const id = await h.db.query(
      "UPDATE selar_products SET program_id = NULL, title = 'Old title' WHERE slug = 'sample-program-selar'",
    );
    expect(id.rowCount).toBe(1);
    expect(await linkCourseProducts(h.db)).toBe(1);
    const row = await h.db.one<{ program_id: string; title: string }>(
      "SELECT program_id, title FROM selar_products WHERE slug = 'sample-program-selar'",
    );
    expect(row?.program_id).toBe(programId);
    expect(row?.title).not.toBe('Old title');
    expect(await linkCourseProducts(h.db)).toBe(0);
  });
});
