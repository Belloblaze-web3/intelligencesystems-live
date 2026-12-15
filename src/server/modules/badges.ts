import type { AppContext, UserRow, BadgeRule } from '../types';
import type { BadgeDto } from '../../shared/api';
import { sendBadgeEmail } from '../notify';
import { isoRequired } from '../mappers';

interface BadgeRow {
  id: string;
  slug: string;
  name: string;
  description_md: string;
  criteria_md: string;
  image_url: string;
  kind: BadgeDto['kind'];
  rule: BadgeRule;
}

interface Structure {
  lessonsByModule: Map<string, Set<string>>;
  modulesByLevel: Map<string, Set<string>>;
  levelsByProgram: Map<string, Set<string>>;
  allLessonIds: Set<string>;
}

async function loadStructure(ctx: AppContext): Promise<Structure> {
  const lessons = await ctx.db.many<{ id: string; module_id: string }>('SELECT id, module_id FROM lessons');
  const modules = await ctx.db.many<{ id: string; level_id: string }>('SELECT id, level_id FROM modules');
  const levels = await ctx.db.many<{ id: string; program_id: string }>('SELECT id, program_id FROM levels');
  const lessonsByModule = new Map<string, Set<string>>();
  for (const lesson of lessons) {
    if (!lessonsByModule.has(lesson.module_id)) lessonsByModule.set(lesson.module_id, new Set());
    lessonsByModule.get(lesson.module_id)!.add(lesson.id);
  }
  const modulesByLevel = new Map<string, Set<string>>();
  for (const module of modules) {
    if (!modulesByLevel.has(module.level_id)) modulesByLevel.set(module.level_id, new Set());
    modulesByLevel.get(module.level_id)!.add(module.id);
  }
  const levelsByProgram = new Map<string, Set<string>>();
  for (const level of levels) {
    if (!levelsByProgram.has(level.program_id)) levelsByProgram.set(level.program_id, new Set());
    levelsByProgram.get(level.program_id)!.add(level.id);
  }
  return {
    lessonsByModule,
    modulesByLevel,
    levelsByProgram,
    allLessonIds: new Set(lessons.map((lesson) => lesson.id)),
  };
}

function lessonIdsForLevel(structure: Structure, levelId: string): string[] {
  const out: string[] = [];
  for (const moduleId of structure.modulesByLevel.get(levelId) ?? [])
    for (const lessonId of structure.lessonsByModule.get(moduleId) ?? []) out.push(lessonId);
  return out;
}

function lessonIdsForProgram(structure: Structure, programId: string): string[] {
  return [...(structure.levelsByProgram.get(programId) ?? [])].flatMap((levelId) =>
    lessonIdsForLevel(structure, levelId),
  );
}

interface UserLearning {
  completed: Set<string>;
  passedQuizzes: Set<string>;
  approvedProjects: Set<string>;
}

async function loadLearning(ctx: AppContext, userId: string): Promise<UserLearning> {
  const [progress, quizzes, projects] = await Promise.all([
    ctx.db.many<{ lesson_id: string }>('SELECT lesson_id FROM lesson_progress WHERE user_id = $1', [userId]),
    ctx.db.many<{ quiz_id: string }>(
      'SELECT DISTINCT quiz_id FROM quiz_attempts WHERE user_id = $1 AND passed = true',
      [userId],
    ),
    ctx.db.many<{ lesson_id: string }>(
      "SELECT DISTINCT lesson_id FROM project_submissions WHERE user_id = $1 AND status = 'approved'",
      [userId],
    ),
  ]);
  return {
    completed: new Set(progress.map((row) => row.lesson_id)),
    passedQuizzes: new Set(quizzes.map((row) => row.quiz_id)),
    approvedProjects: new Set(projects.map((row) => row.lesson_id)),
  };
}

function ruleSatisfied(rule: BadgeRule, structure: Structure, learning: UserLearning): boolean {
  switch (rule.type) {
    case 'lesson_complete':
      return Boolean(rule.lessonId && learning.completed.has(rule.lessonId));
    case 'module_complete': {
      const ids = [...(structure.lessonsByModule.get(rule.moduleId ?? '') ?? [])];
      return ids.length > 0 && ids.every((id) => learning.completed.has(id));
    }
    case 'quiz_pass':
      return Boolean(rule.quizId && learning.passedQuizzes.has(rule.quizId));
    case 'project_approved':
      return Boolean(rule.lessonId && learning.approvedProjects.has(rule.lessonId));
    case 'level_complete': {
      const ids = rule.levelId ? lessonIdsForLevel(structure, rule.levelId) : [];
      return ids.length > 0 && ids.every((id) => learning.completed.has(id));
    }
    case 'program_complete': {
      const ids = rule.programId ? lessonIdsForProgram(structure, rule.programId) : [];
      return ids.length > 0 && ids.every((id) => learning.completed.has(id));
    }
    default:
      return false; // manual awards are made by staff
  }
}

/** Evaluates all published badge rules for a user and awards any newly satisfied badges. Idempotent. */
export async function evaluateBadges(
  ctx: AppContext,
  user: Pick<UserRow, 'id' | 'name' | 'email'>,
): Promise<BadgeDto[]> {
  const badges = await ctx.db.many<BadgeRow>(
    "SELECT id, slug, name, description_md, criteria_md, image_url, kind, rule FROM badges WHERE status = 'published'",
  );
  if (!badges.length) return [];
  const awarded = new Set(
    (
      await ctx.db.many<{ badge_id: string }>(
        'SELECT badge_id FROM badge_awards WHERE user_id = $1 AND revoked_at IS NULL',
        [user.id],
      )
    ).map((row) => row.badge_id),
  );
  const candidates = badges.filter((badge) => !awarded.has(badge.id));
  if (!candidates.length) return [];
  const [structure, learning] = await Promise.all([loadStructure(ctx), loadLearning(ctx, user.id)]);
  const earned: BadgeDto[] = [];
  for (const badge of candidates) {
    if (!ruleSatisfied(badge.rule, structure, learning)) continue;
    const inserted = await ctx.db.query(
      'INSERT INTO badge_awards (badge_id, user_id) VALUES ($1,$2) ON CONFLICT (user_id, badge_id) WHERE revoked_at IS NULL DO NOTHING RETURNING awarded_at',
      [badge.id, user.id],
    );
    const awardedAt = inserted.rows[0]?.awarded_at as Date | undefined;
    if (!awardedAt) continue;
    earned.push(toBadgeDto(badge, awardedAt));
    void sendBadgeEmail(ctx, user, badge.name, badge.description_md.slice(0, 300)).catch((error) =>
      ctx.log.error({ err: error }, 'badge email enqueue failed'),
    );
  }
  return earned;
}

export function toBadgeDto(badge: BadgeRow, earnedAt: Date | null): BadgeDto {
  return {
    id: badge.id,
    slug: badge.slug,
    name: badge.name,
    descriptionMd: badge.description_md,
    criteriaMd: badge.criteria_md,
    imageUrl: badge.image_url,
    kind: badge.kind,
    earnedAt: earnedAt ? isoRequired(earnedAt) : null,
  };
}

export async function listBadgesForUser(ctx: AppContext, userId: string): Promise<BadgeDto[]> {
  const rows = await ctx.db.many<BadgeRow & { earned_at: Date | null }>(
    `SELECT b.id, b.slug, b.name, b.description_md, b.criteria_md, b.image_url, b.kind, b.rule, a.awarded_at AS earned_at
     FROM badges b LEFT JOIN badge_awards a ON a.badge_id = b.id AND a.user_id = $1 AND a.revoked_at IS NULL
     WHERE b.status = 'published' ORDER BY (a.awarded_at IS NULL), a.awarded_at DESC, b.name`,
    [userId],
  );
  return rows.map((row) => toBadgeDto(row, row.earned_at));
}
