import type { AppContext } from '../types';
import type {
  CredentialProgressDto,
  CredentialTrackDto,
  CourseCredentialProgressDto,
} from '../../shared/api';
import { isoRequired } from '../mappers';
import { loadProgramTree, type ProgramTree } from './catalog';
import { completionStatus, type CompletionStatus } from './completion';

/**
 * Builds the "credential catalogue" shown on the credentials page: every credential every published
 * program can award (module badges, beginner/associate/expert-level certificates, the certificate of
 * completion and the Expert Certificate). For a signed-in learner each track carries their progress,
 * earned state and serial; for visitors everything is shown as a locked preview with zero progress, so
 * students can see exactly what each badge and certificate looks like before earning it.
 * Certificates are only ever issued through the gated issue* functions; this module is read-only.
 */
export async function credentialProgress(
  ctx: AppContext,
  userId: string | null,
  options: { onlyEnrolled?: boolean } = {},
): Promise<CredentialProgressDto> {
  const enrollments = userId
    ? await ctx.db.many<{ program_id: string }>(
        'SELECT program_id FROM enrollments WHERE user_id = $1 ORDER BY created_at DESC',
        [userId],
      )
    : [];
  const enrolledIds = new Set(enrollments.map((row) => row.program_id));
  const programs = await ctx.db.many<{ id: string }>(
    options.onlyEnrolled && userId
      ? `SELECT p.id FROM programs p WHERE p.status = 'published' AND p.id = ANY($1::uuid[])
         ORDER BY p.sort_order, p.title`
      : `SELECT p.id FROM programs p WHERE p.status = 'published' ORDER BY p.sort_order, p.title`,
    options.onlyEnrolled && userId ? [[...enrolledIds]] : [],
  );
  // Enrolled programs first, then the rest of the catalogue.
  programs.sort((a, b) => Number(enrolledIds.has(b.id)) - Number(enrolledIds.has(a.id)));

  const [awards, certs] = userId
    ? await Promise.all([
        ctx.db.many<{ slug: string; awarded_at: Date }>(
          'SELECT b.slug, a.awarded_at FROM badge_awards a JOIN badges b ON b.id = a.badge_id WHERE a.user_id = $1 AND a.revoked_at IS NULL',
          [userId],
        ),
        ctx.db.many<{
          serial: string;
          kind: string;
          program_id: string | null;
          level_id: string | null;
          issued_at: Date;
        }>(
          'SELECT serial, kind, program_id, level_id, issued_at FROM certificates WHERE user_id = $1 AND revoked_at IS NULL',
          [userId],
        ),
      ])
    : [[], []];
  const badgeEarned = new Map<string, Date>(awards.map((row) => [row.slug, row.awarded_at]));

  const status = async (
    tree: ProgramTree,
    scope: { moduleId?: string; levelId?: string; programId?: string },
  ): Promise<CompletionStatus> => (userId ? completionStatus(ctx, userId, scope) : zeroStatus(tree, scope));

  const courses: CourseCredentialProgressDto[] = [];
  for (const { id } of programs) {
    const tree = await loadProgramTree(ctx.db, { id });
    if (!tree) continue;
    const slug = tree.program.slug;
    const tracks: CredentialTrackDto[] = [];
    const certFor = (predicate: (row: (typeof certs)[number]) => boolean) => certs.find(predicate);
    const levelCertKind = (level: string) => (level === 'intermediate' ? 'associate' : 'level');

    for (const level of tree.levels) {
      const levelModules = tree.modules.filter((module) => module.level_id === level.id);
      for (const module of levelModules) {
        const moduleStatus = await status(tree, { moduleId: module.id });
        // Level-qualified slug is canonical; the legacy (program-module) slug is still honoured.
        const badgeSlug = `${slug}-${level.level}-${module.slug}`.slice(0, 80);
        const legacySlug = `${slug}-${module.slug}`.slice(0, 80);
        const earnedAt = badgeEarned.get(badgeSlug) ?? badgeEarned.get(legacySlug) ?? null;
        tracks.push({
          key: `badge:${module.id}`,
          kind: 'badge',
          label: 'Certified badge',
          title: `${module.title} badge`,
          scope: 'module',
          level: level.level,
          earned: Boolean(earnedAt),
          earnedAt: earnedAt ? isoRequired(earnedAt) : null,
          serial: null,
          percent: moduleStatus.percent,
          lessons: moduleStatus.lessons,
          quizzes: moduleStatus.quizzes,
          exams: moduleStatus.exams,
          remaining: moduleStatus.remaining,
          actionable: false,
        });
      }
      const levelStatus = await status(tree, { levelId: level.id });
      const kind = levelCertKind(level.level);
      const levelCert = certFor((row) => row.level_id === level.id && row.kind === kind);
      const label =
        kind === 'associate'
          ? 'Associate certificate'
          : level.level === 'expert'
            ? 'Expert level certificate'
            : 'Beginner certificate';
      tracks.push({
        key: `cert:${level.id}`,
        kind: kind === 'associate' ? 'associate' : level.level === 'expert' ? 'expert-level' : 'level',
        label,
        title: level.title,
        scope: 'level',
        level: level.level,
        earned: Boolean(levelCert),
        earnedAt: levelCert ? isoRequired(levelCert.issued_at) : null,
        serial: levelCert?.serial ?? null,
        percent: levelStatus.percent,
        lessons: levelStatus.lessons,
        quizzes: levelStatus.quizzes,
        exams: levelStatus.exams,
        remaining: levelStatus.remaining,
        actionable: levelStatus.complete && !levelCert,
      });
    }
    const programStatus = await status(tree, { programId: tree.program.id });
    const completionCert = certFor((row) => row.program_id === tree.program.id && row.kind === 'program');
    tracks.push({
      key: `cert:program`,
      kind: 'completion',
      label: 'Certificate of completion',
      title: `${tree.program.title}`,
      scope: 'program',
      level: null,
      earned: Boolean(completionCert),
      earnedAt: completionCert ? isoRequired(completionCert.issued_at) : null,
      serial: completionCert?.serial ?? null,
      percent: programStatus.percent,
      lessons: programStatus.lessons,
      quizzes: programStatus.quizzes,
      exams: programStatus.exams,
      remaining: programStatus.remaining,
      actionable: programStatus.complete && !completionCert,
    });
    const expertCert = certFor((row) => row.program_id === tree.program.id && row.kind === 'expert');
    tracks.push({
      key: `cert:expert`,
      kind: 'expert',
      label: 'Expert certificate',
      title: `${tree.program.title}`,
      scope: 'program',
      level: null,
      earned: Boolean(expertCert),
      earnedAt: expertCert ? isoRequired(expertCert.issued_at) : null,
      serial: expertCert?.serial ?? null,
      percent: completionCert ? 100 : programStatus.percent,
      lessons: programStatus.lessons,
      quizzes: programStatus.quizzes,
      exams: programStatus.exams,
      remaining: completionCert ? [] : ['Certificate of completion'],
      actionable: Boolean(completionCert) && !expertCert,
    });
    courses.push({
      program: {
        slug,
        title: tree.program.title,
        enrolled: enrolledIds.has(tree.program.id),
      },
      percent: programStatus.percent,
      credentials: tracks,
      earnedCount: tracks.filter((track) => track.earned).length,
      totalCount: tracks.length,
    });
  }
  return { courses };
}

/**
 * Totals-only completion for visitors: counts lessons and assessments from the program tree with
 * nothing completed, so every credential shows its full requirement as a locked preview.
 */
function zeroStatus(
  tree: ProgramTree,
  scope: { moduleId?: string; levelId?: string; programId?: string },
): CompletionStatus {
  const levelIds = new Set(
    tree.levels
      .filter((level) => (scope.levelId ? level.id === scope.levelId : true))
      .map((level) => level.id),
  );
  const modules = tree.modules.filter((module) =>
    scope.moduleId ? module.id === scope.moduleId : levelIds.has(module.level_id),
  );
  const moduleIds = new Set(modules.map((module) => module.id));
  const lessonsTotal = tree.lessons.filter((lesson) => moduleIds.has(lesson.module_id)).length;
  const quizzes = tree.quizzes.filter((quiz) => {
    if (quiz.kind !== 'quiz') return false;
    if (scope.moduleId) return quiz.module_id === scope.moduleId;
    if (quiz.module_id && moduleIds.has(quiz.module_id)) return true;
    // Program-scope quizzes attached directly to the program or one of its levels.
    return Boolean(scope.programId) && !quiz.module_id;
  });
  const exams = tree.quizzes.filter((quiz) => {
    if (quiz.kind !== 'exam') return false;
    if (scope.moduleId) return false;
    return Boolean(scope.programId) && (!quiz.level_id || levelIds.has(quiz.level_id));
  });
  const remaining: string[] = [];
  if (lessonsTotal) remaining.push(`${lessonsTotal} lesson${lessonsTotal === 1 ? '' : 's'} to complete`);
  if (quizzes.length)
    remaining.push(quizzes.length === 1 ? '1 quiz to pass' : `${quizzes.length} quizzes to pass`);
  if (exams.length) remaining.push(`${exams.length} exam${exams.length === 1 ? '' : 's'} to pass`);
  return {
    lessons: { completed: 0, total: lessonsTotal },
    quizzes: { passed: 0, total: quizzes.length },
    exams: { passed: 0, total: exams.length },
    percent: 0,
    complete: false,
    remaining,
  };
}
