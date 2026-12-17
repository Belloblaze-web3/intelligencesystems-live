import type { AppContext } from '../types';
import type { CredentialProgressDto, CredentialTrackDto } from '../../shared/api';
import { isoRequired } from '../mappers';
import { loadProgramTree } from './catalog';
import { completionStatus } from './completion';

/**
 * Builds the "credential tracker" shown on the credentials page: every credential a course can
 * award (module badges, level/associate certificates, the certificate of completion and the
 * Expert Certificate), whether it has been earned, and what is still missing. Certificates are only
 * ever issued through the gated issue* functions; this endpoint is read-only.
 */
export async function credentialProgress(ctx: AppContext, userId: string): Promise<CredentialProgressDto> {
  const enrollments = await ctx.db.many<{ program_id: string }>(
    'SELECT program_id FROM enrollments WHERE user_id = $1 ORDER BY created_at DESC',
    [userId],
  );
  const [awards, certs] = await Promise.all([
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
  ]);
  const badgeEarned = new Map<string, Date>(awards.map((row) => [row.slug, row.awarded_at]));
  const courses: CredentialProgressDto['courses'] = [];
  for (const enrollment of enrollments) {
    const tree = await loadProgramTree(ctx.db, { id: enrollment.program_id });
    if (!tree) continue;
    const slug = tree.program.slug;
    const tracks: CredentialTrackDto[] = [];
    const certFor = (predicate: (row: (typeof certs)[number]) => boolean) => certs.find(predicate);
    const levelCertKind = (level: string) => (level === 'intermediate' ? 'associate' : 'level');

    for (const level of tree.levels) {
      const levelModules = tree.modules.filter((module) => module.level_id === level.id);
      for (const module of levelModules) {
        const status = await completionStatus(ctx, userId, { moduleId: module.id });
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
          percent: status.percent,
          lessons: status.lessons,
          quizzes: status.quizzes,
          exams: status.exams,
          remaining: status.remaining,
          actionable: false,
        });
      }
      const levelStatus = await completionStatus(ctx, userId, { levelId: level.id });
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
    const programStatus = await completionStatus(ctx, userId, { programId: tree.program.id });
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
      program: { slug, title: tree.program.title },
      percent: programStatus.percent,
      credentials: tracks,
      earnedCount: tracks.filter((track) => track.earned).length,
      totalCount: tracks.length,
    });
  }
  return { courses };
}
