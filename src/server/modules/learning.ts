import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  completeLessonSchema,
  feedbackSchema,
  submitProjectSchema,
  type LearningCourseDto,
  type CredentialProgressDto,
  type LearningDto,
  type ProjectSubmissionDto,
} from '../../shared/api';
import { EVENTS, recordEvent } from '../lib/analytics';
import { auditFromRequest, recordStatement } from '../audit';
import { badRequest, forbidden, HttpError, notFound } from '../lib/errors';
import { iso, isoRequired } from '../mappers';
import { requireVerified } from '../security/sessions';
import { evaluateBadges, listBadgesForUser } from './badges';
import { buildProgramDetail, loadProgramTree, type ProgramTree } from './catalog';
import { activeSelarProductForProgram } from './selar';
import {
  issueLevelCertificate,
  issueProgramCertificate,
  toCertificateDtos,
  userCertificateRows,
} from './certificates';
import { isStaff } from '../security/sessions';
import { credentialProgress } from './credential-progress';

interface LessonWithProgram {
  id: string;
  slug: string;
  title: string;
  kind: string;
  module_id: string;
  module_title: string;
  level_id: string;
  level: string;
  program_id: string;
  program_slug: string;
  program_title: string;
  program_status: string;
  program_accent: string;
}

export async function loadLessonWithProgram(
  app: FastifyInstance,
  lessonId: string,
): Promise<LessonWithProgram | null> {
  return app.ctx.db.one<LessonWithProgram>(
    `SELECT l.id, l.slug, l.title, l.kind, m.id AS module_id, m.title AS module_title, lv.id AS level_id, lv.level, p.id AS program_id, p.slug AS program_slug, p.title AS program_title, p.status AS program_status, p.accent AS program_accent
     FROM lessons l JOIN modules m ON m.id = l.module_id JOIN levels lv ON lv.id = m.level_id JOIN programs p ON p.id = lv.program_id WHERE l.id = $1`,
    [lessonId],
  );
}

export async function hasEnrollment(
  app: FastifyInstance,
  userId: string,
  programId: string,
): Promise<boolean> {
  const row = await app.ctx.db.one(
    "SELECT 1 FROM enrollments WHERE user_id = $1 AND program_id = $2 AND status <> 'revoked'",
    [userId, programId],
  );
  return Boolean(row);
}

async function programProgress(
  app: FastifyInstance,
  userId: string,
  programId: string,
): Promise<{ completedLessons: number; totalLessons: number; percent: number }> {
  const row = await app.ctx.db.one<{ total: string; completed: string }>(
    `SELECT count(l.id)::text AS total, count(p.lesson_id)::text AS completed FROM lessons l JOIN modules m ON m.id = l.module_id JOIN levels lv ON lv.id = m.level_id
     LEFT JOIN lesson_progress p ON p.lesson_id = l.id AND p.user_id = $1 WHERE lv.program_id = $2`,
    [userId, programId],
  );
  const total = Number(row?.total ?? 0);
  const completed = Number(row?.completed ?? 0);
  return {
    completedLessons: completed,
    totalLessons: total,
    percent: total ? Math.round((completed / total) * 100) : 0,
  };
}

export async function learningRoutes(app: FastifyInstance): Promise<void> {
  const { db, config } = app.ctx;

  app.post('/programs/:slug/enroll', async (req, reply) => {
    const user = await requireVerified(req);
    const { slug } = req.params as { slug: string };
    const tree = await loadProgramTree(db, { slug });
    if (!tree || (tree.program.status !== 'published' && !isStaff(user.role)))
      throw notFound('Program not found.');
    const existing = await db.one<{
      status: string;
      source: string;
      created_at: Date;
      completed_at: Date | null;
    }>(
      'SELECT status, source, created_at, completed_at FROM enrollments WHERE user_id = $1 AND program_id = $2',
      [user.id, tree.program.id],
    );
    if (existing) {
      reply.code(200);
      return {
        enrollment: {
          status: existing.status,
          source: existing.source,
          createdAt: isoRequired(existing.created_at),
          completedAt: iso(existing.completed_at),
        },
      };
    }
    const selarProduct = await activeSelarProductForProgram(db, tree.program.id);
    if (selarProduct)
      throw new HttpError(
        403,
        'selar_required',
        'This program is sold through the Selar store. Buy it on Selar, then unlock it with the e-mail you used.',
        { selarProduct: selarProduct.slug },
      );
    if (tree.program.price_cents > 0) {
      if (!config.stripe.enabled)
        throw new HttpError(403, 'payments_unavailable', 'This program is not open for enrolment yet.');
      throw new HttpError(
        402,
        'payment_required',
        'This program requires a purchase. Start checkout to continue.',
        { checkoutRequired: 'true' },
      );
    }
    const row = await db.one<{ status: string; source: string; created_at: Date; completed_at: Date | null }>(
      "INSERT INTO enrollments (user_id, program_id, source) VALUES ($1,$2,'free') ON CONFLICT (user_id, program_id) DO UPDATE SET status = CASE WHEN enrollments.status = 'revoked' THEN 'active' ELSE enrollments.status END RETURNING status, source, created_at, completed_at",
      [user.id, tree.program.id],
    );
    await auditFromRequest(db, req, 'learning.enrolled', 'program', tree.program.id);
    recordEvent(db, EVENTS.enroll, { userId: user.id, metadata: { programSlug: tree.program.slug } });
    reply.code(201);
    return {
      enrollment: {
        status: row!.status,
        source: row!.source,
        createdAt: isoRequired(row!.created_at),
        completedAt: iso(row!.completed_at),
      },
    };
  });

  app.post('/lessons/:id/complete', async (req) => {
    const user = await requireVerified(req);
    const input = completeLessonSchema.parse(req.body ?? {});
    const { id } = req.params as { id: string };
    const lesson = await loadLessonWithProgram(app, id);
    if (!lesson) throw notFound('Lesson not found.');
    if (lesson.program_status !== 'published' && !isStaff(user.role)) throw notFound('Lesson not found.');
    if (!isStaff(user.role) && !(await hasEnrollment(app, user.id, lesson.program_id)))
      throw forbidden('Enrol in this program to save progress.');
    await db.query(
      `INSERT INTO lesson_progress (user_id, lesson_id, seconds_spent) VALUES ($1,$2,$3)
       ON CONFLICT (user_id, lesson_id) DO UPDATE SET seconds_spent = GREATEST(lesson_progress.seconds_spent, EXCLUDED.seconds_spent)`,
      [user.id, lesson.id, input.secondsSpent ?? 0],
    );
    recordEvent(db, EVENTS.lessonComplete, {
      userId: user.id,
      metadata: { programSlug: lesson.program_slug },
    });
    void recordStatement(db, {
      userId: user.id,
      verb: 'completed',
      objectId: `urn:isa:lesson:${lesson.slug}`,
      objectName: lesson.title,
      context: {
        contextActivities: {
          parent: [{ id: `urn:isa:module:${lesson.module_title}` }],
          grouping: [{ id: `urn:isa:program:${lesson.program_slug}` }],
        },
      },
    });
    const badges = await evaluateBadges(app.ctx, user);
    const progress = await programProgress(app, user.id, lesson.program_id);
    let enrollmentCompleted = false;
    if (progress.completedLessons >= progress.totalLessons && progress.totalLessons > 0) {
      const updated = await db.query(
        "UPDATE enrollments SET status = 'completed', completed_at = COALESCE(completed_at, now()) WHERE user_id = $1 AND program_id = $2 AND status = 'active' RETURNING id",
        [user.id, lesson.program_id],
      );
      enrollmentCompleted = (updated.rowCount ?? 0) > 0;
    }
    return { completedAt: new Date().toISOString(), badges, progress, enrollmentCompleted };
  });

  app.post('/lessons/:id/project', async (req, reply) => {
    const user = await requireVerified(req);
    const input = submitProjectSchema.parse(req.body ?? {});
    const { id } = req.params as { id: string };
    const lesson = await loadLessonWithProgram(app, id);
    if (!lesson) throw notFound('Lesson not found.');
    if (lesson.kind !== 'project' && lesson.kind !== 'assessment')
      throw badRequest('This lesson does not accept project submissions.');
    if (!(await hasEnrollment(app, user.id, lesson.program_id)))
      throw forbidden('Enrol in this program to submit projects.');
    const row = await db.one<{
      id: string;
      url: string;
      notes: string;
      status: ProjectSubmissionDto['status'];
      review_notes: string;
      submitted_at: Date;
      reviewed_at: Date | null;
    }>(
      `INSERT INTO project_submissions (user_id, lesson_id, attempt_no, url, notes)
       SELECT $1,$2, COALESCE((SELECT max(attempt_no) FROM project_submissions WHERE user_id = $1 AND lesson_id = $2), 0) + 1, $3,$4
       RETURNING id, url, notes, status, review_notes, submitted_at, reviewed_at`,
      [user.id, lesson.id, input.url, input.notes],
    );
    reply.code(201);
    return {
      project: {
        id: row!.id,
        url: row!.url,
        notes: row!.notes,
        status: row!.status,
        reviewNotes: row!.review_notes,
        submittedAt: isoRequired(row!.submitted_at),
        reviewedAt: iso(row!.reviewed_at),
      } satisfies ProjectSubmissionDto,
    };
  });

  app.post('/programs/:slug/certificates', async (req, reply) => {
    const user = await requireVerified(req);
    const body = z
      .object({ kind: z.enum(['level', 'program']), levelId: z.string().uuid().optional() })
      .parse(req.body ?? {});
    const { slug } = req.params as { slug: string };
    const tree = await loadProgramTree(db, { slug });
    if (!tree) throw notFound('Program not found.');
    let certificate;
    if (body.kind === 'level') {
      if (!body.levelId) throw badRequest('Choose a level.');
      const level = tree.levels.find((item) => item.id === body.levelId);
      if (!level) throw notFound('Level not found.');
      certificate = await issueLevelCertificate(app.ctx, user.id, level.id);
    } else {
      certificate = await issueProgramCertificate(app.ctx, user.id, tree.program.id);
    }
    await auditFromRequest(db, req, 'learning.certificate_issued', 'certificate', certificate.serial);
    reply.code(201);
    return { certificate };
  });

  app.post('/programs/:slug/feedback', async (req, reply) => {
    const user = await requireVerified(req);
    const input = feedbackSchema.parse(req.body ?? {});
    const { slug } = req.params as { slug: string };
    const tree = await loadProgramTree(db, { slug });
    if (!tree) throw notFound('Program not found.');
    if (!(await hasEnrollment(app, user.id, tree.program.id)))
      throw forbidden('Enrol in this program to leave feedback.');
    await db.query(
      `INSERT INTO feedback (user_id, program_id, rating, comments) VALUES ($1,$2,$3,$4)
       ON CONFLICT (user_id, program_id) DO UPDATE SET rating = EXCLUDED.rating, comments = EXCLUDED.comments, updated_at = now()`,
      [user.id, tree.program.id, input.rating, input.comments],
    );
    reply.code(201);
    return { ok: true };
  });

  app.get('/me/credential-progress', async (req): Promise<CredentialProgressDto> => {
    const user = await requireVerified(req);
    return credentialProgress(app.ctx, user.id);
  });

  // Public credential catalogue: every badge and certificate every published program awards, as
  // locked previews. Signed-in visitors also see their own progress, earned state and serials.
  app.get('/credential-catalog', async (req): Promise<CredentialProgressDto> => {
    const user = req.user?.email_verified_at ? req.user : null;
    return credentialProgress(app.ctx, user?.id ?? null);
  });

  app.get('/me/learning', async (req): Promise<LearningDto> => {
    const user = req.user!;
    const enrollments = await db.many<{
      program_id: string;
      status: LearningCourseDto['enrollment']['status'];
      source: LearningCourseDto['enrollment']['source'];
      created_at: Date;
      completed_at: Date | null;
    }>(
      'SELECT program_id, status, source, created_at, completed_at FROM enrollments WHERE user_id = $1 ORDER BY created_at DESC',
      [user.id],
    );
    const certificates = await userCertificateRows(app.ctx, user.id);
    const paidPlacements = new Set(
      (
        await db.many<{ id: string }>(
          'SELECT id FROM internship_placements WHERE user_id = $1 AND credential_paid_at IS NOT NULL',
          [user.id],
        )
      ).map((row) => row.id),
    );
    const certificateDtos = toCertificateDtos(app.ctx, certificates).map((cert) => {
      if (cert.kind !== 'internship') return cert;
      const row = certificates.find((item) => item.serial === cert.serial);
      const paid = row?.reference_id ? paidPlacements.has(String(row.reference_id)) : false;
      return {
        ...cert,
        letterAvailable: paid,
        recommendationUrl: paid ? `/api/v1/verify/${encodeURIComponent(cert.serial)}/recommendation` : null,
      };
    });
    const courses: LearningCourseDto[] = [];
    for (const enrollment of enrollments) {
      const tree = await db.one<{ id: string }>('SELECT id FROM programs WHERE id = $1', [
        enrollment.program_id,
      ]);
      if (!tree) continue;
      const programTree = (await loadProgramTree(db, { id: enrollment.program_id })) as ProgramTree;
      const summary = await buildProgramDetail(app, programTree, user);
      const progress = await programProgress(app, user.id, enrollment.program_id);
      const programCert = certificates.find(
        (cert) => cert.program_id === enrollment.program_id && cert.kind === 'program' && !cert.revoked_at,
      );
      const expertCert = certificates.find(
        (cert) => cert.program_id === enrollment.program_id && cert.kind === 'expert' && !cert.revoked_at,
      );
      courses.push({
        program: summary,
        enrollment: {
          status: enrollment.status,
          source: enrollment.source,
          createdAt: isoRequired(enrollment.created_at),
          completedAt: iso(enrollment.completed_at),
        },
        progress,
        certificate: programCert ? toCertificateDtos(app.ctx, [programCert])[0]! : null,
        expertCertificate: expertCert ? toCertificateDtos(app.ctx, [expertCert])[0]! : null,
      });
    }
    return {
      courses,
      badges: await listBadgesForUser(app.ctx, user.id),
      certificates: certificateDtos,
    };
  });
}
