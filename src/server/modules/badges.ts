import type { AppContext, UserRow, BadgeRule } from '../types';
import type { BadgeDto } from '../../shared/api';
import { sendBadgeEmail } from '../notify';
import { isoRequired } from '../mappers';
import { completionStatus, type CompletionStatus } from './completion';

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

interface UserLearning {
  userId: string;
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
    userId,
    completed: new Set(progress.map((row) => row.lesson_id)),
    passedQuizzes: new Set(quizzes.map((row) => row.quiz_id)),
    approvedProjects: new Set(projects.map((row) => row.lesson_id)),
  };
}

type RuleEvaluator = (rule: BadgeRule) => Promise<boolean>;

/**
 * Module, level and program badges are "certified" badges: they require 100% completion of the
 * scope, meaning every lesson completed and every quiz, test and exam passed.
 */
function scopeKey(rule: BadgeRule): string {
  return `${rule.type}:${rule.moduleId ?? rule.levelId ?? rule.programId ?? rule.lessonId ?? ''}`;
}

function makeEvaluator(ctx: AppContext, learning: UserLearning): RuleEvaluator {
  const cache = new Map<string, Promise<CompletionStatus>>();
  const status = (rule: BadgeRule) => {
    const key = scopeKey(rule);
    if (!cache.has(key)) {
      const scope =
        rule.type === 'module_complete'
          ? { moduleId: rule.moduleId }
          : rule.type === 'level_complete'
            ? { levelId: rule.levelId }
            : { programId: rule.programId };
      cache.set(key, completionStatus(ctx, learning.userId, scope));
    }
    return cache.get(key)!;
  };
  return async (rule) => {
    switch (rule.type) {
      case 'lesson_complete':
        return Boolean(rule.lessonId && learning.completed.has(rule.lessonId));
      case 'module_complete':
      case 'level_complete':
      case 'program_complete':
        return (await status(rule)).complete;
      case 'quiz_pass':
        return Boolean(rule.quizId && learning.passedQuizzes.has(rule.quizId));
      case 'project_approved':
        return Boolean(rule.lessonId && learning.approvedProjects.has(rule.lessonId));
      default:
        return false; // manual awards are made by staff
    }
  };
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
  const learning = await loadLearning(ctx, user.id);
  const satisfied = makeEvaluator(ctx, learning);
  const earned: BadgeDto[] = [];
  for (const badge of candidates) {
    if (!(await satisfied(badge.rule))) continue;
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
