import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  cohortEnrollSchema,
  cohortUpsertSchema,
  type AdminCohortDto,
  type CohortDto,
  type MyCohortDto,
} from '../../shared/api';
import { auditFromRequest } from '../audit';
import { badRequest, conflict, notFound } from '../lib/errors';
import { EVENTS, recordEvent } from '../lib/analytics';
import { isoRequired } from '../mappers';
import { requireAdmin, requireVerified } from '../security/sessions';
import { getUserByEmail } from './users';
import { sendCohortEnrolledEmail } from '../notify';
import { grantCohortEnrollment, startCohortCheckout } from './commerce';
import type { AppContext } from '../types';

const slugify = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70) || 'cohort';

interface CohortRow {
  id: string;
  slug: string;
  program_id: string;
  title: string;
  description_md: string;
  mentor_name: string;
  start_date: Date;
  end_date: Date;
  seats: number;
  scholarship_seats: number;
  price_cents: number;
  currency: string;
  status: CohortDto['status'];
  enrollment_close_at: Date | null;
  created_at: Date;
  updated_at: Date;
  program_slug: string;
  program_title: string;
  program_accent: string;
  seats_taken: string;
  scholarship_taken: string;
  my_enrollment: string | null;
}

const COHORT_SELECT = `SELECT c.*, p.slug AS program_slug, p.title AS program_title, p.accent AS program_accent,
  (SELECT count(*) FROM cohort_enrollments ce WHERE ce.cohort_id = c.id AND ce.status <> 'withdrawn')::text AS seats_taken,
  (SELECT count(*) FROM cohort_enrollments ce WHERE ce.cohort_id = c.id AND ce.source = 'scholarship' AND ce.status <> 'withdrawn')::text AS scholarship_taken
  FROM cohorts c JOIN programs p ON p.id = c.program_id`;

function cohortDto(row: CohortRow): CohortDto {
  const seatsTaken = Number(row.seats_taken);
  const scholarshipsTaken = Number(row.scholarship_taken);
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    descriptionMd: row.description_md,
    mentorName: row.mentor_name,
    startDate: row.start_date.toISOString().slice(0, 10),
    endDate: row.end_date.toISOString().slice(0, 10),
    seats: row.seats,
    seatsTaken,
    scholarshipSeats: row.scholarship_seats,
    scholarshipSeatsLeft: Math.max(0, row.scholarship_seats - scholarshipsTaken),
    priceCents: row.price_cents,
    currency: row.currency,
    status: row.status,
    program: { slug: row.program_slug, title: row.program_title, accent: row.program_accent },
    myEnrollment: (row.my_enrollment as CohortDto['myEnrollment'] | null) ?? 'none',
  };
}

async function loadCohort(ctx: AppContext, where: string, params: unknown[]): Promise<CohortRow | null> {
  return ctx.db.one<CohortRow>(`${COHORT_SELECT} WHERE ${where}`, params);
}

async function uniqueCohortSlug(ctx: AppContext, base: string): Promise<string> {
  const clean = slugify(base);
  for (let suffix = 0; suffix < 50; suffix += 1) {
    const candidate = suffix === 0 ? clean : `${clean.slice(0, 60)}-${suffix + 1}`;
    if (!(await ctx.db.one('SELECT 1 FROM cohorts WHERE slug = $1', [candidate]))) return candidate;
  }
  throw conflict('Could not generate a unique cohort address.');
}

export async function cohortRoutes(app: FastifyInstance): Promise<void> {
  const { db } = app.ctx;

  app.get('/cohorts', async (): Promise<{ items: CohortDto[] }> => {
    const rows = await db.many<CohortRow>(
      `${COHORT_SELECT} WHERE c.status IN ('enrolling','running','completed') ORDER BY c.start_date, c.title LIMIT 50`,
    );
    return { items: rows.map(cohortDto) };
  });

  app.get('/cohorts/:slug', async (req): Promise<CohortDto> => {
    const { slug } = req.params as { slug: string };
    const row = await loadCohort(app.ctx, "c.slug = $1 AND c.status <> 'draft'", [slug]);
    if (!row) throw notFound('Cohort not found.');
    if (req.user) {
      const mine = await db.one<{ status: string }>(
        'SELECT status FROM cohort_enrollments WHERE cohort_id = $1 AND user_id = $2',
        [row.id, req.user.id],
      );
      row.my_enrollment = mine?.status ?? null;
    }
    return cohortDto(row);
  });

  app.post(
    '/cohorts/:slug/checkout',
    { config: { rateLimit: { max: 20, timeWindow: 60_000 } } },
    async (req) => {
      const user = await requireVerified(req);
      const { slug } = req.params as { slug: string };
      const body = z.object({ coupon: z.string().trim().max(60).optional() }).parse(req.body ?? {});
      return startCohortCheckout(app.ctx, user, slug, body.coupon);
    },
  );

  app.get('/me/cohorts', async (req): Promise<MyCohortDto[]> => {
    const user = await requireVerified(req);
    const rows = await db.many<
      CohortRow & { enrollment_source: string; enrollment_status: string; enrollment_created: Date }
    >(
      `${COHORT_SELECT}, me.source AS enrollment_source, me.status AS enrollment_status, me.created_at AS enrollment_created
       FROM cohorts c JOIN programs p ON p.id = c.program_id JOIN cohort_enrollments me ON me.cohort_id = c.id AND me.user_id = $1
       ORDER BY c.start_date DESC`,
      [user.id],
    );
    return rows.map((row) => ({
      cohort: cohortDto(row),
      enrollment: {
        source: row.enrollment_source,
        status: row.enrollment_status,
        createdAt: isoRequired(row.enrollment_created),
      },
    }));
  });
}

/* ------------------------------------------------------------------ admin */

export async function adminCohortRoutes(app: FastifyInstance): Promise<void> {
  const { db } = app.ctx;

  app.get('/cohorts', async (req): Promise<AdminCohortDto[]> => {
    await requireAdmin(req);
    const rows = await db.many<CohortRow>(`${COHORT_SELECT} ORDER BY c.start_date DESC LIMIT 100`);
    const ids = rows.map((row) => row.id);
    const enrollments = ids.length
      ? await db.many<{
          cohort_id: string;
          user_id: string;
          name: string;
          email: string;
          source: string;
          status: string;
          created_at: Date;
        }>(
          'SELECT ce.cohort_id, ce.user_id, u.name, u.email, ce.source, ce.status, ce.created_at FROM cohort_enrollments ce JOIN users u ON u.id = ce.user_id WHERE ce.cohort_id = ANY($1::uuid[]) ORDER BY ce.created_at',
          [ids],
        )
      : [];
    return rows.map((row) => ({
      ...cohortDto(row),
      enrollments: enrollments
        .filter((entry) => entry.cohort_id === row.id)
        .map((entry) => ({
          userId: entry.user_id,
          name: entry.name,
          email: entry.email,
          source: entry.source,
          status: entry.status,
          createdAt: isoRequired(entry.created_at),
        })),
    }));
  });

  app.post('/cohorts', async (req, reply) => {
    await requireAdmin(req);
    const input = cohortUpsertSchema.parse(req.body ?? {});
    const program = await db.one<{ id: string; status: string }>(
      'SELECT id, status FROM programs WHERE slug = $1',
      [input.programSlug],
    );
    if (!program) throw notFound('Program not found.');
    if (program.status !== 'published') throw badRequest('Publish the program before creating a cohort.');
    if (new Date(input.endDate) <= new Date(input.startDate))
      throw badRequest('The end date must be after the start date.');
    if (input.scholarshipSeats > input.seats)
      throw badRequest('Scholarship seats cannot exceed total seats.');
    const slug = await uniqueCohortSlug(app.ctx, input.slug ?? `${input.programSlug}-${input.startDate}`);
    const row = await db.one<{ id: string; slug: string }>(
      `INSERT INTO cohorts (slug, program_id, title, description_md, mentor_name, start_date, end_date, seats, scholarship_seats, price_cents, status, enrollment_close_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id, slug`,
      [
        slug,
        program.id,
        input.title,
        input.descriptionMd,
        input.mentorName,
        input.startDate,
        input.endDate,
        input.seats,
        input.scholarshipSeats,
        input.priceCents,
        input.status,
        input.enrollmentCloseAt ?? null,
      ],
    );
    await auditFromRequest(db, req, 'admin.cohort_created', 'cohort', row!.id, { slug: row!.slug });
    reply.code(201);
    return { id: row!.id, slug: row!.slug };
  });

  app.patch('/cohorts/:id', async (req) => {
    await requireAdmin(req);
    const { id } = req.params as { id: string };
    const current = await db.one<CohortRow & { program_id: string }>(`${COHORT_SELECT} WHERE c.id = $1`, [
      id,
    ]);
    if (!current) throw notFound('Cohort not found.');
    const input = cohortUpsertSchema.partial().parse(req.body ?? {});
    const program = input.programSlug
      ? await db.one<{ id: string }>("SELECT id FROM programs WHERE slug = $1 AND status = 'published'", [
          input.programSlug,
        ])
      : null;
    const seats = input.seats ?? current.seats;
    const scholarshipSeats = input.scholarshipSeats ?? current.scholarship_seats;
    if (scholarshipSeats > seats) throw badRequest('Scholarship seats cannot exceed total seats.');
    const startDate = input.startDate ?? current.start_date.toISOString().slice(0, 10);
    const endDate = input.endDate ?? current.end_date.toISOString().slice(0, 10);
    if (new Date(endDate) <= new Date(startDate))
      throw badRequest('The end date must be after the start date.');
    await db.query(
      `UPDATE cohorts SET title = COALESCE($2, title), description_md = COALESCE($3, description_md), mentor_name = COALESCE($4, mentor_name),
         start_date = COALESCE($5::date, start_date), end_date = COALESCE($6::date, end_date), seats = $7, scholarship_seats = $8,
         price_cents = COALESCE($9, price_cents), status = COALESCE($10, status), program_id = COALESCE($11, program_id),
         enrollment_close_at = COALESCE($12, enrollment_close_at), updated_at = now() WHERE id = $1`,
      [
        id,
        input.title ?? null,
        input.descriptionMd ?? null,
        input.mentorName ?? null,
        input.startDate ?? null,
        input.endDate ?? null,
        seats,
        scholarshipSeats,
        input.priceCents ?? null,
        input.status ?? null,
        program?.id ?? null,
        input.enrollmentCloseAt ?? null,
      ],
    );
    await auditFromRequest(db, req, 'admin.cohort_updated', 'cohort', id, { status: input.status });
    return { ok: true };
  });

  app.post('/cohorts/:id/enroll', async (req, reply) => {
    await requireAdmin(req);
    const { id } = req.params as { id: string };
    const input = cohortEnrollSchema.parse(req.body ?? {});
    if (!input.email) throw badRequest('Enter the learner’s email address.');
    const cohort = await loadCohort(app.ctx, 'c.id = $1', [id]);
    if (!cohort) throw notFound('Cohort not found.');
    const user = await getUserByEmail(db, input.email);
    if (!user)
      throw badRequest('That person does not have an academy account yet. Ask them to register first.');
    if (user.status !== 'active') throw badRequest('That account is not active.');
    const existing = await db.one('SELECT 1 FROM cohort_enrollments WHERE cohort_id = $1 AND user_id = $2', [
      id,
      user.id,
    ]);
    if (existing) throw conflict('That learner is already enrolled in this cohort.');
    const taken = Number(cohort.seats_taken);
    if (taken >= cohort.seats) throw badRequest('This cohort is full.');
    if (input.source === 'scholarship') {
      if (Number(cohort.scholarship_taken) >= cohort.scholarship_seats)
        throw badRequest('No scholarship seats are left in this cohort.');
    }
    await grantCohortEnrollment(db, {
      cohortId: id,
      userId: user.id,
      programId: cohort.program_id,
      source: input.source,
    });
    await sendCohortEnrolledEmail(
      app.ctx,
      user,
      cohort.title,
      cohort.start_date.toISOString().slice(0, 10),
      cohort.slug,
    );
    recordEvent(db, EVENTS.cohortEnrolled, {
      userId: user.id,
      metadata: { cohortSlug: cohort.slug, kind: input.source },
    });
    await auditFromRequest(db, req, 'admin.cohort_enrolled', 'cohort', id, {
      userId: user.id,
      source: input.source,
    });
    reply.code(201);
    return { ok: true };
  });

  app.delete('/cohorts/:id/enrollments/:userId', async (req) => {
    await requireAdmin(req);
    const { id, userId } = req.params as { id: string; userId: string };
    await db.query(
      "UPDATE cohort_enrollments SET status = 'withdrawn' WHERE cohort_id = $1 AND user_id = $2",
      [id, userId],
    );
    await auditFromRequest(db, req, 'admin.cohort_withdrawn', 'cohort', id, { userId });
    return { ok: true };
  });
}
