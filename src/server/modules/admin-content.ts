import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { contentProgramSchema } from '../../shared/content';
import {
  lessonUpsertSchema,
  levelUpsertSchema,
  moduleUpsertSchema,
  programUpsertSchema,
  questionUpsertSchema,
  quizUpsertSchema,
  reorderSchema,
  resourceUpsertSchema,
  type AdminLessonDto,
  type AdminLevelDto,
  type AdminModuleDto,
  type AdminProgramDto,
  type AdminQuestionDto,
  type AdminQuizDto,
} from '../../shared/api';
import { auditFromRequest } from '../audit';
import { exportProgramContent } from '../content/export';
import { importProgram } from '../content/import';
import { badRequest, conflict, notFound } from '../lib/errors';
import { requireStaff } from '../security/sessions';

const uuid = z.string().uuid();

const reorderTables: Record<string, string> = {
  levels: 'levels',
  modules: 'modules',
  lessons: 'lessons',
  resources: 'lesson_resources',
  questions: 'questions',
};

export async function adminContentRoutes(app: FastifyInstance): Promise<void> {
  const { db } = app.ctx;
  app.addHook('preHandler', async (req) => {
    await requireStaff(req);
  });

  /* ------------------------------------------------------------- programs */

  app.get('/programs', async () => {
    const rows = await db.many<{
      id: string;
      slug: string;
      title: string;
      status: string;
      category: string;
      price_cents: number;
      updated_at: Date;
      levels: string;
      modules: string;
      lessons: string;
    }>(
      `SELECT p.id, p.slug, p.title, p.status, p.category, p.price_cents, p.updated_at,
        (SELECT count(*) FROM levels l WHERE l.program_id = p.id)::text AS levels,
        (SELECT count(*) FROM modules m JOIN levels l ON l.id = m.level_id WHERE l.program_id = p.id)::text AS modules,
        (SELECT count(*) FROM lessons ls JOIN modules m ON m.id = ls.module_id JOIN levels l ON l.id = m.level_id WHERE l.program_id = p.id)::text AS lessons
       FROM programs p ORDER BY p.sort_order, p.title`,
    );
    return {
      items: rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        title: row.title,
        status: row.status,
        category: row.category,
        priceCents: row.price_cents,
        updatedAt: row.updated_at.toISOString(),
        counts: { levels: Number(row.levels), modules: Number(row.modules), lessons: Number(row.lessons) },
      })),
    };
  });

  app.get('/programs/:id', async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const dto = await loadAdminProgram(app, id);
    if (!dto) throw notFound('Program not found.');
    return dto;
  });

  app.post('/programs', async (req, reply) => {
    const input = programUpsertSchema.parse(req.body ?? {});
    try {
      const row = await db.one<{ id: string }>(
        `INSERT INTO programs (slug, title, tagline, summary, description_md, category, accent, icon, cover_path, status, price_cents, currency, sort_order, estimated_hours, prerequisites, standards, credential_tier, published_at, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING id`,
        [
          input.slug,
          input.title,
          input.tagline,
          input.summary,
          input.descriptionMd,
          input.category,
          input.accent,
          input.icon,
          input.coverPath ?? null,
          input.status,
          input.priceCents,
          input.currency,
          input.sortOrder,
          input.estimatedHours ?? null,
          input.prerequisites,
          JSON.stringify(input.standards),
          input.credentialTier ?? 'certificate',
          input.status === 'published' ? new Date() : null,
          req.user!.id,
        ],
      );
      await auditFromRequest(db, req, 'admin.program_created', 'program', row!.id, { slug: input.slug });
      reply.code(201);
      return loadAdminProgram(app, row!.id);
    } catch (error) {
      if ((error as { code?: string }).code === '23505')
        throw conflict('A program with that slug already exists.', { slug: 'Slug already in use.' });
      throw error;
    }
  });

  app.patch('/programs/:id', async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const input = programUpsertSchema
      .partial()
      .omit({ slug: true })
      .parse(req.body ?? {});
    const existing = await db.one<{ id: string; status: string; published_at: Date | null }>(
      'SELECT id, status, published_at FROM programs WHERE id = $1',
      [id],
    );
    if (!existing) throw notFound('Program not found.');
    const status = input.status ?? (existing.status as AdminProgramDto['status']);
    await db.query(
      `UPDATE programs SET title=COALESCE($2,title), tagline=COALESCE($3,tagline), summary=COALESCE($4,summary), description_md=COALESCE($5,description_md), category=COALESCE($6,category), accent=COALESCE($7,accent), icon=COALESCE($8,icon), cover_path=COALESCE($9,cover_path), status=$10, price_cents=COALESCE($11,price_cents), currency=COALESCE($12,currency), sort_order=COALESCE($13,sort_order), estimated_hours=COALESCE($14,estimated_hours), prerequisites=COALESCE($15,prerequisites), standards=COALESCE($16,standards),
        published_at = CASE WHEN $10 = 'published' AND published_at IS NULL THEN now() ELSE published_at END, credential_tier = COALESCE($17, credential_tier) WHERE id=$1`,
      [
        id,
        input.title ?? null,
        input.tagline ?? null,
        input.summary ?? null,
        input.descriptionMd ?? null,
        input.category ?? null,
        input.accent ?? null,
        input.icon ?? null,
        input.coverPath ?? null,
        status,
        input.priceCents ?? null,
        input.currency ?? null,
        input.sortOrder ?? null,
        input.estimatedHours ?? null,
        input.prerequisites ?? null,
        input.standards ? JSON.stringify(input.standards) : null,
        input.credentialTier ?? null,
      ],
    );
    await auditFromRequest(db, req, 'admin.program_updated', 'program', id, { status });
    return loadAdminProgram(app, id);
  });

  app.delete('/programs/:id', async (req, reply) => {
    const id = uuid.parse((req.params as { id: string }).id);
    const existing = await db.one('SELECT id FROM programs WHERE id = $1', [id]);
    if (!existing) throw notFound('Program not found.');
    await db.query("UPDATE programs SET status = 'archived' WHERE id = $1", [id]);
    await auditFromRequest(db, req, 'admin.program_archived', 'program', id);
    reply.code(204);
  });

  app.get('/programs/:id/export', async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    return exportProgramContent(db, id);
  });

  app.post('/content/import', async (req) => {
    const body = z
      .object({
        content: contentProgramSchema,
        status: z.enum(['draft', 'review', 'published', 'archived']).optional(),
        reviewed: z.boolean().optional(),
      })
      .parse(req.body ?? {});
    const result = await importProgram(db, body.content, {
      status: body.status,
      reviewed: body.reviewed,
      createdBy: req.user!.id,
    });
    await auditFromRequest(db, req, 'admin.content_imported', 'program', result.programId, {
      slug: result.slug,
      counts: result.counts,
    });
    return result;
  });

  /* ------------------------------------------------------------- levels */

  app.post('/levels', async (req, reply) => {
    const input = levelUpsertSchema.extend({ programId: uuid }).parse(req.body ?? {});
    const program = await db.one('SELECT id FROM programs WHERE id = $1', [input.programId]);
    if (!program) throw notFound('Program not found.');
    try {
      const row = await db.one<{ id: string }>(
        'INSERT INTO levels (program_id, level, title, summary, outcomes, sort_order) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
        [
          input.programId,
          input.level,
          input.title,
          input.summary,
          JSON.stringify(input.outcomes),
          input.sortOrder,
        ],
      );
      await auditFromRequest(db, req, 'admin.level_created', 'level', row!.id);
      reply.code(201);
      return { id: row!.id };
    } catch (error) {
      if ((error as { code?: string }).code === '23505')
        throw conflict('That level already exists in this program.');
      throw error;
    }
  });

  app.patch('/levels/:id', async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const input = levelUpsertSchema.partial().parse(req.body ?? {});
    const row = await db.query(
      'UPDATE levels SET title=COALESCE($2,title), summary=COALESCE($3,summary), outcomes=COALESCE($4,outcomes), sort_order=COALESCE($5,sort_order) WHERE id=$1',
      [
        id,
        input.title ?? null,
        input.summary ?? null,
        input.outcomes ? JSON.stringify(input.outcomes) : null,
        input.sortOrder ?? null,
      ],
    );
    if (!row.rowCount) throw notFound('Level not found.');
    return { ok: true };
  });

  app.delete('/levels/:id', async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const row = await db.query('DELETE FROM levels WHERE id = $1 RETURNING id', [id]);
    if (!row.rowCount) throw notFound('Level not found.');
    reply.code(204);
  });

  /* ------------------------------------------------------------- modules */

  app.post('/modules', async (req, reply) => {
    const input = moduleUpsertSchema.extend({ levelId: uuid }).parse(req.body ?? {});
    try {
      const row = await db.one<{ id: string }>(
        'INSERT INTO modules (level_id, slug, title, summary, objectives, estimated_minutes, standards, sort_order) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',
        [
          input.levelId,
          input.slug,
          input.title,
          input.summary,
          JSON.stringify(input.objectives),
          input.estimatedMinutes,
          JSON.stringify(input.standards),
          input.sortOrder,
        ],
      );
      await auditFromRequest(db, req, 'admin.module_created', 'module', row!.id);
      reply.code(201);
      return { id: row!.id };
    } catch (error) {
      if ((error as { code?: string }).code === '23505')
        throw conflict('A module with that slug already exists in this level.');
      throw error;
    }
  });

  app.patch('/modules/:id', async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const input = moduleUpsertSchema
      .partial()
      .omit({ slug: true })
      .parse(req.body ?? {});
    const row = await db.query(
      'UPDATE modules SET title=COALESCE($2,title), summary=COALESCE($3,summary), objectives=COALESCE($4,objectives), estimated_minutes=COALESCE($5,estimated_minutes), standards=COALESCE($6,standards), sort_order=COALESCE($7,sort_order) WHERE id=$1',
      [
        id,
        input.title ?? null,
        input.summary ?? null,
        input.objectives ? JSON.stringify(input.objectives) : null,
        input.estimatedMinutes ?? null,
        input.standards ? JSON.stringify(input.standards) : null,
        input.sortOrder ?? null,
      ],
    );
    if (!row.rowCount) throw notFound('Module not found.');
    return { ok: true };
  });

  app.delete('/modules/:id', async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const row = await db.query('DELETE FROM modules WHERE id = $1 RETURNING id', [id]);
    if (!row.rowCount) throw notFound('Module not found.');
    reply.code(204);
  });

  /* ------------------------------------------------------------- lessons */

  app.post('/lessons', async (req, reply) => {
    const input = lessonUpsertSchema.extend({ moduleId: uuid }).parse(req.body ?? {});
    try {
      const row = await db.one<{ id: string }>(
        'INSERT INTO lessons (module_id, slug, title, kind, summary, content_md, video_url, duration_min, is_preview, sort_order, review_status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id',
        [
          input.moduleId,
          input.slug,
          input.title,
          input.kind,
          input.summary,
          input.contentMd,
          input.videoUrl || null,
          input.durationMin,
          input.isPreview,
          input.sortOrder,
          input.reviewStatus,
        ],
      );
      await auditFromRequest(db, req, 'admin.lesson_created', 'lesson', row!.id);
      reply.code(201);
      return { id: row!.id };
    } catch (error) {
      if ((error as { code?: string }).code === '23505')
        throw conflict('A lesson with that slug already exists in this module.');
      throw error;
    }
  });

  app.patch('/lessons/:id', async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const input = lessonUpsertSchema
      .partial()
      .omit({ slug: true })
      .parse(req.body ?? {});
    const row = await db.query(
      'UPDATE lessons SET title=COALESCE($2,title), kind=COALESCE($3,kind), summary=COALESCE($4,summary), content_md=COALESCE($5,content_md), video_url=COALESCE($6,video_url), duration_min=COALESCE($7,duration_min), is_preview=COALESCE($8,is_preview), review_status=COALESCE($9,review_status), sort_order=COALESCE($10,sort_order) WHERE id=$1',
      [
        id,
        input.title ?? null,
        input.kind ?? null,
        input.summary ?? null,
        input.contentMd ?? null,
        input.videoUrl ?? null,
        input.durationMin ?? null,
        input.isPreview ?? null,
        input.reviewStatus ?? null,
        input.sortOrder ?? null,
      ],
    );
    if (!row.rowCount) throw notFound('Lesson not found.');
    return { ok: true };
  });

  app.delete('/lessons/:id', async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const row = await db.query('DELETE FROM lessons WHERE id = $1 RETURNING id', [id]);
    if (!row.rowCount) throw notFound('Lesson not found.');
    reply.code(204);
  });

  /* ------------------------------------------------------------- resources */

  app.post('/lessons/:id/resources', async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const input = resourceUpsertSchema.parse(req.body ?? {});
    const lesson = await db.one('SELECT id FROM lessons WHERE id = $1', [id]);
    if (!lesson) throw notFound('Lesson not found.');
    const row = await db.one<{ id: string }>(
      'INSERT INTO lesson_resources (lesson_id, label, url, kind, sort_order) VALUES ($1,$2,$3,$4,$5) RETURNING id',
      [id, input.label, input.url, input.kind, input.sortOrder],
    );
    reply.code(201);
    return { id: row!.id };
  });

  app.delete('/resources/:id', async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    await db.query('DELETE FROM lesson_resources WHERE id = $1', [id]);
    reply.code(204);
  });

  /* ------------------------------------------------------------- quizzes */

  app.post('/modules/:id/quiz', async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const input = quizUpsertSchema.parse(req.body ?? {});
    const exists = await db.one('SELECT id FROM modules WHERE id = $1', [id]);
    if (!exists) throw notFound('Module not found.');
    const quizId = await replaceQuiz(app, 'module_id', id, input);
    await auditFromRequest(db, req, 'admin.quiz_saved', 'quiz', quizId);
    reply.code(201);
    return { id: quizId };
  });

  app.post('/levels/:id/quiz', async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const input = quizUpsertSchema.parse(req.body ?? {});
    const exists = await db.one('SELECT id FROM levels WHERE id = $1', [id]);
    if (!exists) throw notFound('Level not found.');
    const quizId = await replaceQuiz(app, 'level_id', id, input);
    await auditFromRequest(db, req, 'admin.quiz_saved', 'quiz', quizId);
    reply.code(201);
    return { id: quizId };
  });

  app.post('/programs/:id/quiz', async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const input = quizUpsertSchema.parse(req.body ?? {});
    const exists = await db.one('SELECT id FROM programs WHERE id = $1', [id]);
    if (!exists) throw notFound('Program not found.');
    const quizId = await replaceQuiz(app, 'program_id', id, input);
    await auditFromRequest(db, req, 'admin.quiz_saved', 'quiz', quizId);
    reply.code(201);
    return { id: quizId };
  });

  app.delete('/quizzes/:id', async (req, reply) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    await db.query('DELETE FROM quizzes WHERE id = $1', [id]);
    reply.code(204);
  });

  /* ------------------------------------------------------------- reorder */

  app.post('/:entity(levels|modules|lessons|resources|questions)/reorder', async (req) => {
    const { entity } = req.params as { entity: string };
    const table = reorderTables[entity];
    if (!table) throw badRequest('Unknown entity.');
    const { ids } = reorderSchema.parse(req.body ?? {});
    await db.withTx(async (client) => {
      for (const [index, id] of ids.entries())
        await client.query(`UPDATE ${table} SET sort_order = $2 WHERE id = $1`, [id, index]);
    });
    return { ok: true };
  });
}

export async function replaceQuiz(
  app: FastifyInstance,
  scope: 'module_id' | 'level_id' | 'program_id',
  scopeId: string,
  input: z.infer<typeof quizUpsertSchema>,
): Promise<string> {
  const { db } = app.ctx;
  return db.withTx(async (client) => {
    const existing = await client.query<{ id: string }>(
      `SELECT id FROM quizzes WHERE ${scope} = $1 ORDER BY sort_order LIMIT 1 FOR UPDATE`,
      [scopeId],
    );
    let quizId: string;
    if (existing.rows[0]) {
      quizId = existing.rows[0].id;
      await client.query(
        'UPDATE quizzes SET title=$2, kind=$3, pass_percent=$4, max_attempts=$5, time_limit_min=$6, sort_order=$7 WHERE id=$1',
        [
          quizId,
          input.title,
          input.kind,
          input.passPercent,
          input.maxAttempts,
          input.timeLimitMin ?? null,
          input.sortOrder,
        ],
      );
      await client.query('DELETE FROM questions WHERE quiz_id = $1', [quizId]);
    } else {
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO quizzes (${scope}, title, kind, pass_percent, max_attempts, time_limit_min, sort_order) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [
          scopeId,
          input.title,
          input.kind,
          input.passPercent,
          input.maxAttempts,
          input.timeLimitMin ?? null,
          input.sortOrder,
        ],
      );
      quizId = inserted.rows[0]!.id;
    }
    for (const [index, question] of input.questions.entries()) {
      const parsed = questionUpsertSchema.omit({ sortOrder: true }).parse(question);
      const questionRow = await client.query<{ id: string }>(
        'INSERT INTO questions (quiz_id, kind, prompt_md, explanation_md, points, bloom, difficulty, sort_order) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',
        [
          quizId,
          parsed.kind,
          parsed.promptMd,
          parsed.explanationMd,
          parsed.points,
          parsed.bloom ?? null,
          parsed.difficulty ?? null,
          index,
        ],
      );
      const questionId = questionRow.rows[0]!.id;
      for (const [optionIndex, option] of parsed.options.entries())
        await client.query(
          'INSERT INTO question_options (question_id, label, is_correct, sort_order) VALUES ($1,$2,$3,$4)',
          [questionId, option.label, option.correct, optionIndex],
        );
    }
    return quizId;
  });
}

/* ------------------------------------------------------------- DTO loader */

export async function loadAdminProgram(
  app: FastifyInstance,
  programId: string,
): Promise<AdminProgramDto | null> {
  const { db } = app.ctx;
  const program = await db.one<
    AdminProgramDto & {
      description_md: string;
      price_cents: number;
      cover_path: string | null;
      sort_order: number;
      estimated_hours: string | number | null;
      created_at: Date;
      updated_at: Date;
    }
  >(
    `SELECT id, slug, title, tagline, summary, description_md, category, accent, icon, cover_path, status, price_cents, currency, sort_order, estimated_hours, prerequisites, standards, created_at, updated_at FROM programs WHERE id = $1`,
    [programId],
  );
  if (!program) return null;
  const levels = await db.many<{
    id: string;
    level: AdminLevelDto['level'];
    title: string;
    summary: string;
    outcomes: AdminLevelDto['outcomes'];
    sort_order: number;
  }>(
    'SELECT id, level, title, summary, outcomes, sort_order FROM levels WHERE program_id = $1 ORDER BY sort_order, level',
    [programId],
  );
  const modules = await db.many<{
    id: string;
    level_id: string;
    slug: string;
    title: string;
    summary: string;
    objectives: AdminModuleDto['objectives'];
    estimated_minutes: number;
    standards: AdminModuleDto['standards'];
    sort_order: number;
  }>(
    'SELECT id, level_id, slug, title, summary, objectives, estimated_minutes, standards, sort_order FROM modules WHERE level_id = ANY($1::uuid[]) ORDER BY sort_order, title',
    [levels.map((level) => level.id)],
  );
  const lessons = await db.many<{
    id: string;
    module_id: string;
    slug: string;
    title: string;
    kind: AdminLessonDto['kind'];
    summary: string;
    content_md: string;
    video_url: string | null;
    duration_min: number;
    is_preview: boolean;
    review_status: AdminLessonDto['reviewStatus'];
    sort_order: number;
  }>(
    'SELECT id, module_id, slug, title, kind, summary, content_md, video_url, duration_min, is_preview, review_status, sort_order FROM lessons WHERE module_id = ANY($1::uuid[]) ORDER BY sort_order, title',
    [modules.map((module) => module.id)],
  );
  const resources = await db.many<{
    id: string;
    lesson_id: string;
    label: string;
    url: string;
    kind: AdminLessonDto['resources'][number]['kind'];
  }>(
    'SELECT id, lesson_id, label, url, kind FROM lesson_resources WHERE lesson_id = ANY($1::uuid[]) ORDER BY sort_order',
    [lessons.map((lesson) => lesson.id)],
  );
  const quizzes = await db.many<{
    id: string;
    module_id: string | null;
    level_id: string | null;
    program_id: string | null;
    title: string;
    kind: 'quiz' | 'exam';
    pass_percent: number;
    max_attempts: number;
    time_limit_min: number | null;
    sort_order: number;
  }>(
    'SELECT id, module_id, level_id, program_id, title, kind, pass_percent, max_attempts, time_limit_min, sort_order FROM quizzes WHERE program_id = $1 OR level_id = ANY($2::uuid[]) OR module_id = ANY($3::uuid[])',
    [programId, levels.map((level) => level.id), modules.map((module) => module.id)],
  );
  const questionRows = quizzes.length
    ? await db.many<{
        id: string;
        quiz_id: string;
        kind: AdminQuestionDto['kind'];
        prompt_md: string;
        explanation_md: string;
        points: number;
        bloom: AdminQuestionDto['bloom'];
        difficulty: AdminQuestionDto['difficulty'];
        sort_order: number;
      }>(
        'SELECT id, quiz_id, kind, prompt_md, explanation_md, points, bloom, difficulty, sort_order FROM questions WHERE quiz_id = ANY($1::uuid[]) ORDER BY sort_order',
        [quizzes.map((quiz) => quiz.id)],
      )
    : [];
  const optionRows = questionRows.length
    ? await db.many<{ id: string; question_id: string; label: string; is_correct: boolean }>(
        'SELECT id, question_id, label, is_correct FROM question_options WHERE question_id = ANY($1::uuid[]) ORDER BY sort_order',
        [questionRows.map((question) => question.id)],
      )
    : [];
  const quizDto = (quiz: (typeof quizzes)[number] | undefined): AdminQuizDto | null =>
    quiz
      ? {
          id: quiz.id,
          title: quiz.title,
          kind: quiz.kind,
          passPercent: quiz.pass_percent,
          maxAttempts: quiz.max_attempts,
          timeLimitMin: quiz.time_limit_min,
          sortOrder: quiz.sort_order,
          questions: questionRows
            .filter((question) => question.quiz_id === quiz.id)
            .map((question) => ({
              id: question.id,
              kind: question.kind,
              promptMd: question.prompt_md,
              explanationMd: question.explanation_md,
              points: question.points,
              bloom: question.bloom,
              difficulty: question.difficulty,
              sortOrder: question.sort_order,
              options: optionRows
                .filter((option) => option.question_id === question.id)
                .map((option) => ({ id: option.id, label: option.label, correct: option.is_correct })),
            })),
        }
      : null;
  return {
    id: program.id,
    slug: program.slug,
    title: program.title,
    tagline: program.tagline,
    summary: program.summary,
    descriptionMd: program.description_md,
    category: program.category,
    accent: program.accent,
    icon: program.icon,
    coverPath: program.cover_path,
    status: program.status,
    priceCents: program.price_cents,
    currency: program.currency,
    sortOrder: program.sort_order,
    estimatedHours: program.estimated_hours === null ? null : Number(program.estimated_hours),
    prerequisites: program.prerequisites,
    standards: program.standards,
    createdAt: program.created_at.toISOString(),
    updatedAt: program.updated_at.toISOString(),
    levels: levels.map((level) => ({
      id: level.id,
      level: level.level,
      title: level.title,
      summary: level.summary,
      outcomes: level.outcomes,
      sortOrder: level.sort_order,
      modules: modules
        .filter((module) => module.level_id === level.id)
        .map((module) => ({
          id: module.id,
          slug: module.slug,
          title: module.title,
          summary: module.summary,
          objectives: module.objectives,
          estimatedMinutes: module.estimated_minutes,
          standards: module.standards,
          sortOrder: module.sort_order,
          lessons: lessons
            .filter((lesson) => lesson.module_id === module.id)
            .map((lesson) => ({
              id: lesson.id,
              slug: lesson.slug,
              title: lesson.title,
              kind: lesson.kind,
              summary: lesson.summary,
              contentMd: lesson.content_md,
              videoUrl: lesson.video_url,
              durationMin: lesson.duration_min,
              isPreview: lesson.is_preview,
              reviewStatus: lesson.review_status,
              sortOrder: lesson.sort_order,
              resources: resources
                .filter((resource) => resource.lesson_id === lesson.id)
                .map(({ id, label, url, kind }) => ({ id, label, url, kind })),
            })),
          quiz: quizDto(quizzes.find((quiz) => quiz.module_id === module.id)),
        })),
      ...(quizDto(quizzes.find((quiz) => quiz.level_id === level.id))
        ? { exam: quizDto(quizzes.find((quiz) => quiz.level_id === level.id)) }
        : {}),
    })),
  } as AdminProgramDto;
}
