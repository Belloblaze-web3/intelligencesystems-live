import type { Database } from '../db/pool';
import { contentProgramSchema, validateProgramContent, type ContentProgram, type ContentQuiz } from '../../shared/content';
import type { ProgramStatus } from '../../shared/constants';

export interface ImportOptions {
  /** Override the status of the program after import (draft / review / published / archived). */
  status?: ProgramStatus;
  /** Mark imported lessons as reviewed (default keeps them as drafts for expert review). */
  reviewed?: boolean;
  /** Keep the review_status already stored for existing lessons (used by boot-time content sync). */
  preserveReview?: boolean;
  createdBy?: string | null;
}

export interface ImportResult {
  programId: string;
  slug: string;
  counts: { levels: number; modules: number; lessons: number; resources: number; quizzes: number; questions: number; badges: number };
}

/** Upserts one complete program (levels, modules, lessons, resources, quizzes and badges) in a single transaction. */
export async function importProgram(db: Database, rawContent: unknown, options: ImportOptions = {}): Promise<ImportResult> {
  const content: ContentProgram = contentProgramSchema.parse(rawContent);
  const problems = validateProgramContent(content);
  if (problems.length) throw new Error(`Invalid program content: ${problems.join(' ')}`);
  const status: ProgramStatus = options.status ?? content.status;
  const reviewStatus = options.reviewed ? 'reviewed' : 'draft';
  const counts = { levels: 0, modules: 0, lessons: 0, resources: 0, quizzes: 0, questions: 0, badges: 0 };

  return db.withTx(async (client) => {
    const existing = await client.query<{ id: string }>('SELECT id FROM programs WHERE slug = $1 FOR UPDATE', [content.slug]);
    let programId: string;
    if (existing.rows[0]) {
      programId = existing.rows[0].id;
      await client.query(
        `UPDATE programs SET title=$2, tagline=$3, summary=$4, description_md=$5, category=$6, accent=$7, icon=$8, prerequisites=$9, standards=$10, estimated_hours=$11, status=$12, credential_tier=$13,
          published_at = CASE WHEN $12 = 'published' AND published_at IS NULL THEN now() ELSE published_at END
         WHERE id=$1`,
        [programId, content.title, content.tagline, content.summary, content.description_md, content.category, content.accent, content.icon, content.prerequisites, JSON.stringify(content.standards), content.estimated_hours ?? null, status, content.credential_tier],
      );
    } else {
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO programs (slug, title, tagline, summary, description_md, category, accent, icon, prerequisites, standards, estimated_hours, status, published_at, created_by, credential_tier)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
        [content.slug, content.title, content.tagline, content.summary, content.description_md, content.category, content.accent, content.icon, content.prerequisites, JSON.stringify(content.standards), content.estimated_hours ?? null, status, status === 'published' ? new Date() : null, options.createdBy ?? null, content.credential_tier],
      );
      programId = inserted.rows[0]!.id;
    }

    const moduleIdsBySlug = new Map<string, string>();
    const levelIdsByKey = new Map<string, string>();
    const lessonIdsBySlug = new Map<string, string>();

    for (const [levelIndex, level] of content.levels.entries()) {
      const levelRow = await client.query<{ id: string }>(
        `INSERT INTO levels (program_id, level, title, summary, outcomes, sort_order) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (program_id, level) DO UPDATE SET title=EXCLUDED.title, summary=EXCLUDED.summary, outcomes=EXCLUDED.outcomes, sort_order=EXCLUDED.sort_order RETURNING id`,
        [programId, level.level, level.title, level.summary, JSON.stringify(level.outcomes), levelIndex],
      );
      const levelId = levelRow.rows[0]!.id;
      levelIdsByKey.set(level.level, levelId);
      counts.levels += 1;

      for (const [moduleIndex, module] of level.modules.entries()) {
        const moduleRow = await client.query<{ id: string }>(
          `INSERT INTO modules (level_id, slug, title, summary, objectives, estimated_minutes, standards, sort_order) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
           ON CONFLICT (level_id, slug) DO UPDATE SET title=EXCLUDED.title, summary=EXCLUDED.summary, objectives=EXCLUDED.objectives, estimated_minutes=EXCLUDED.estimated_minutes, standards=EXCLUDED.standards, sort_order=EXCLUDED.sort_order RETURNING id`,
          [levelId, module.slug, module.title, module.summary, JSON.stringify(module.objectives.map((text) => ({ text, bloom: 'apply' }))), module.estimated_minutes, JSON.stringify(module.standards), moduleIndex],
        );
        const moduleId = moduleRow.rows[0]!.id;
        moduleIdsBySlug.set(module.slug, moduleId);
        counts.modules += 1;

        for (const [lessonIndex, lesson] of module.lessons.entries()) {
          const lessonRow = await client.query<{ id: string }>(
            `INSERT INTO lessons (module_id, slug, title, kind, summary, content_md, video_url, duration_min, is_preview, sort_order, review_status)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
             ON CONFLICT (module_id, slug) DO UPDATE SET title=EXCLUDED.title, kind=EXCLUDED.kind, summary=EXCLUDED.summary, content_md=EXCLUDED.content_md, video_url=EXCLUDED.video_url, duration_min=EXCLUDED.duration_min, is_preview=EXCLUDED.is_preview, sort_order=EXCLUDED.sort_order, review_status = CASE WHEN $12::boolean THEN lessons.review_status ELSE EXCLUDED.review_status END
             RETURNING id`,
            [moduleId, lesson.slug, lesson.title, lesson.kind, lesson.summary, lesson.content_md, lesson.video_url ?? null, lesson.duration_min, lesson.is_preview ?? false, lessonIndex, reviewStatus, options.preserveReview ?? false],
          );
          const lessonId = lessonRow.rows[0]!.id;
          lessonIdsBySlug.set(lesson.slug, lessonId);
          counts.lessons += 1;
          await client.query('DELETE FROM lesson_resources WHERE lesson_id = $1', [lessonId]);
          for (const [resourceIndex, resource] of lesson.resources.entries()) {
            await client.query('INSERT INTO lesson_resources (lesson_id, label, url, kind, sort_order) VALUES ($1,$2,$3,$4,$5)', [lessonId, resource.label, resource.url, resource.kind, resourceIndex]);
            counts.resources += 1;
          }
        }

        if (module.quiz) {
          await upsertQuiz(client, { scopeColumn: 'module_id', scopeId: moduleId }, module.quiz);
          counts.quizzes += 1;
          counts.questions += module.quiz.questions.length;
        }
      }

      if (level.exam) {
        await upsertQuiz(client, { scopeColumn: 'level_id', scopeId: levelId }, level.exam);
        counts.quizzes += 1;
        counts.questions += level.exam.questions.length;
      }
    }

    // Program-level badges: module mastery, level certificate badge, professional certificate badge, plus authored badges.
    const badgeSpecs: { slug: string; name: string; description_md: string; criteria_md: string; kind: 'module' | 'level' | 'program' | 'skill' | 'special'; rule: Record<string, unknown> }[] = [];
    for (const level of content.levels) {
      for (const module of level.modules) {
        badgeSpecs.push({
          slug: `${content.slug}-${level.level}-${module.slug}`.slice(0, 80),
          name: `${module.title} — module badge`,
          description_md: `Mastered every lesson, quiz and test in ${module.title} (${level.title} level).`,
          criteria_md: `Reach 100% in the module ${module.title}: complete all ${module.lessons.length} lessons and pass every quiz and test.`,
          kind: 'module',
          rule: { type: 'module_complete', moduleId: moduleIdsBySlug.get(module.slug) },
        });
      }
      badgeSpecs.push({
        slug: `${content.slug}-${level.level}`.slice(0, 80),
        name: `${content.title} — ${level.title} level`,
        description_md: `Completed 100% of the ${level.title} level of ${content.title}.`,
        criteria_md: `Complete every lesson and pass every quiz, test and exam in the ${level.title} level.`,
        kind: 'level',
        rule: { type: 'level_complete', levelId: levelIdsByKey.get(level.level) },
      });
    }
    badgeSpecs.push({
      slug: `${content.slug}-professional`,
      name: `${content.title} — Professional`,
      description_md: `Completed 100% of the full ${content.title} program (beginner to expert).`,
      criteria_md: 'Complete every lesson and pass every quiz, test and exam, then request the professional certificate.',
      kind: 'program',
      rule: { type: 'program_complete', programId },
    });
    for (const badge of content.badges) {
      const rule: Record<string, unknown> = { type: badge.rule.type };
      if (badge.rule.lesson_slug) rule.lessonId = lessonIdsBySlug.get(badge.rule.lesson_slug);
      if (badge.rule.module_slug) rule.moduleId = moduleIdsBySlug.get(badge.rule.module_slug);
      if (badge.rule.level) rule.levelId = levelIdsByKey.get(badge.rule.level);
      badgeSpecs.push({ slug: badge.slug, name: badge.name, description_md: badge.description_md, criteria_md: badge.criteria_md, kind: badge.kind, rule });
    }
    for (const spec of badgeSpecs) {
      if (!spec.rule || (spec.rule.type !== 'manual' && !Object.keys(spec.rule).some((key) => key !== 'type'))) continue;
      await client.query(
        `INSERT INTO badges (slug, name, description_md, criteria_md, image_url, kind, rule) VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (slug) DO UPDATE SET name=EXCLUDED.name, description_md=EXCLUDED.description_md, criteria_md=EXCLUDED.criteria_md, image_url=COALESCE(NULLIF(badges.image_url,''), EXCLUDED.image_url), kind=EXCLUDED.kind, rule=EXCLUDED.rule`,
        [spec.slug, spec.name, spec.description_md, spec.criteria_md, `/badges/${spec.slug}.svg`, spec.kind, JSON.stringify(spec.rule)],
      );
      counts.badges += 1;
    }

    return { programId, slug: content.slug, counts };
  });
}

async function upsertQuiz(
  client: { query: (text: string, params?: unknown[]) => Promise<{ rows: any[] }> },
  scope: { scopeColumn: 'module_id' | 'level_id'; scopeId: string },
  quiz: ContentQuiz,
): Promise<void> {
  const existing = await client.query(`SELECT id FROM quizzes WHERE ${scope.scopeColumn} = $1 ORDER BY sort_order LIMIT 1`, [scope.scopeId]);
  let quizId: string;
  if (existing.rows[0]) {
    quizId = existing.rows[0].id;
    await client.query('UPDATE quizzes SET title=$2, kind=$3, pass_percent=$4, max_attempts=$5, time_limit_min=$6 WHERE id=$1', [quizId, quiz.title, quiz.kind, quiz.pass_percent, quiz.max_attempts, quiz.time_limit_min ?? null]);
    await client.query('DELETE FROM questions WHERE quiz_id = $1', [quizId]);
  } else {
    const inserted = await client.query(`INSERT INTO quizzes (${scope.scopeColumn}, title, kind, pass_percent, max_attempts, time_limit_min) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [scope.scopeId, quiz.title, quiz.kind, quiz.pass_percent, quiz.max_attempts, quiz.time_limit_min ?? null]);
    quizId = inserted.rows[0].id;
  }
  for (const [index, question] of quiz.questions.entries()) {
    const insertedQuestion = await client.query('INSERT INTO questions (quiz_id, kind, prompt_md, explanation_md, points, bloom, difficulty, sort_order) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id', [quizId, question.kind, question.prompt_md, question.explanation_md, question.points, question.bloom ?? null, question.difficulty ?? null, index]);
    const questionId = insertedQuestion.rows[0].id;
    for (const [optionIndex, option] of question.options.entries()) {
      await client.query('INSERT INTO question_options (question_id, label, is_correct, sort_order) VALUES ($1,$2,$3,$4)', [questionId, option.label, option.correct, optionIndex]);
    }
  }
}
