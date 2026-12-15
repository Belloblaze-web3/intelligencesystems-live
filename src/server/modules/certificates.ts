import type { AppContext } from '../types';
import type { CertificateDto, StandardDto } from '../../shared/api';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { randomId } from '../lib/crypto';
import { isoRequired } from '../mappers';
import { sendCertificateEmail } from '../notify';
import { defaultExpiry } from './credentials';
import { toCertificateDto, type CertificateRow } from './catalog';
import { evaluateBadges } from './badges';
import { recordStatement } from '../audit';
import type { LevelKey } from '../../shared/constants';

interface LevelInfo {
  id: string;
  program_id: string;
  level: LevelKey;
  title: string;
}
interface ProgramInfo {
  id: string;
  slug: string;
  title: string;
  summary: string;
  standards: StandardDto[];
}

export async function userCertificateRows(ctx: AppContext, userId: string) {
  return ctx.db.many<CertificateRow & { program_slug: string; level: LevelKey | null }>(
    `SELECT c.*, p.slug AS program_slug, l.level FROM certificates c JOIN programs p ON p.id = c.program_id LEFT JOIN levels l ON l.id = c.level_id WHERE c.user_id = $1 ORDER BY c.issued_at DESC`,
    [userId],
  );
}

export function toCertificateDtos(
  ctx: AppContext,
  rows: (CertificateRow & { program_slug: string; level: LevelKey | null })[],
): CertificateDto[] {
  return rows.map((row) => toCertificateDto(row, row.program_slug, row.level, ctx.config.appOrigin));
}

async function bestExamPercent(ctx: AppContext, userId: string, quizIds: string[]): Promise<number | null> {
  if (!quizIds.length) return null;
  const row = await ctx.db.one<{ best: string | null }>(
    `SELECT max(CASE WHEN max_score > 0 THEN round(score::numeric / max_score * 100) END)::text AS best FROM quiz_attempts WHERE user_id = $1 AND submitted_at IS NOT NULL AND quiz_id = ANY($2::uuid[]) AND passed = true`,
    [userId, quizIds],
  );
  return row?.best ? Number(row.best) : null;
}

async function examQuiz(ctx: AppContext, where: { levelId?: string; programId?: string }) {
  return ctx.db.one<{ id: string; pass_percent: number }>(
    where.levelId
      ? 'SELECT id, pass_percent FROM quizzes WHERE level_id = $1 ORDER BY sort_order LIMIT 1'
      : 'SELECT id, pass_percent FROM quizzes WHERE program_id = $1 ORDER BY sort_order LIMIT 1',
    [where.levelId ?? where.programId],
  );
}

function serial(kind: 'level' | 'program'): string {
  const year = new Date().getUTCFullYear();
  return `ISA-${kind === 'level' ? 'L' : 'P'}-${year}-${randomId(5).slice(0, 10)}`;
}

function alignmentsFor(program: ProgramInfo) {
  return (program.standards ?? []).map((item) => ({ targetName: item.name, targetUrl: item.url }));
}

export async function issueLevelCertificate(
  ctx: AppContext,
  userId: string,
  levelId: string,
): Promise<CertificateDto> {
  const level = await ctx.db.one<LevelInfo>('SELECT id, program_id, level, title FROM levels WHERE id = $1', [
    levelId,
  ]);
  if (!level) throw notFound('Level not found.');
  const program = await ctx.db.one<ProgramInfo>(
    'SELECT id, slug, title, summary, standards FROM programs WHERE id = $1',
    [level.program_id],
  );
  if (!program) throw notFound('Program not found.');
  const enrollment = await ctx.db.one(
    "SELECT 1 FROM enrollments WHERE user_id = $1 AND program_id = $2 AND status <> 'revoked'",
    [userId, program.id],
  );
  if (!enrollment) throw forbidden('Enrol in this program before requesting a certificate.');

  const missing = await ctx.db.count(
    `SELECT count(*) FROM lessons l JOIN modules m ON m.id = l.module_id
     LEFT JOIN lesson_progress p ON p.lesson_id = l.id AND p.user_id = $1
     WHERE m.level_id = $2 AND p.lesson_id IS NULL`,
    [userId, level.id],
  );
  if (missing > 0)
    throw badRequest(
      `Complete all ${missing === 1 ? 'lesson' : `${missing} lessons`} in this level before requesting the certificate.`,
    );

  const exam = await examQuiz(ctx, { levelId: level.id });
  if (exam) {
    const passed = await ctx.db.one(
      'SELECT 1 FROM quiz_attempts WHERE user_id = $1 AND quiz_id = $2 AND passed = true LIMIT 1',
      [userId, exam.id],
    );
    if (!passed)
      throw badRequest(
        `Pass the level exam (${exam.pass_percent}% or higher) before requesting the certificate.`,
      );
  }
  const existing = await ctx.db.one<CertificateRow & { program_slug: string; level: LevelKey | null }>(
    `SELECT c.*, p.slug AS program_slug, l.level FROM certificates c JOIN programs p ON p.id = c.program_id LEFT JOIN levels l ON l.id = c.level_id
     WHERE c.user_id = $1 AND c.level_id = $2 AND c.kind = 'level' AND c.revoked_at IS NULL`,
    [userId, level.id],
  );
  if (existing) return toCertificateDtos(ctx, [existing])[0]!;

  const user = (await ctx.db.one<{ id: string; name: string; email: string }>(
    'SELECT id, name, email FROM users WHERE id = $1',
    [userId],
  ))!;
  const issuedAt = new Date();
  const expiresAt = defaultExpiry(issuedAt);
  const score = exam ? await bestExamPercent(ctx, userId, [exam.id]) : null;
  const title = `${program.title}: ${level.title} Certificate`;
  const narrative = `Learner completed every lesson in the ${level.title} level of ${program.title}${exam ? ` and passed the level exam` : ''}.`;
  const { payload, jws } = await ctx.credentials.issue({
    serial: '',
    kind: 'level',
    title,
    description: `${level.title} level certificate in ${program.title}.`,
    recipientName: user.name,
    issuedAt,
    expiresAt,
    criteriaNarrative: narrative,
    alignments: alignmentsFor(program),
    score,
  });
  return insertCertificate(ctx, {
    userId,
    program,
    levelId: level.id,
    kind: 'level',
    title,
    payload,
    jws,
    issuedAt,
    expiresAt,
    user,
  });
}

export async function issueProgramCertificate(
  ctx: AppContext,
  userId: string,
  programId: string,
): Promise<CertificateDto> {
  const program = await ctx.db.one<ProgramInfo>(
    'SELECT id, slug, title, summary, standards FROM programs WHERE id = $1',
    [programId],
  );
  if (!program) throw notFound('Program not found.');
  const enrollment = await ctx.db.one(
    "SELECT 1 FROM enrollments WHERE user_id = $1 AND program_id = $2 AND status <> 'revoked'",
    [userId, programId],
  );
  if (!enrollment) throw forbidden('Enrol in this program before requesting a certificate.');

  const missing = await ctx.db.count(
    `SELECT count(*) FROM lessons l JOIN modules m ON m.id = l.module_id JOIN levels lv ON lv.id = m.level_id
     LEFT JOIN lesson_progress p ON p.lesson_id = l.id AND p.user_id = $1 WHERE lv.program_id = $2 AND p.lesson_id IS NULL`,
    [userId, programId],
  );
  if (missing > 0)
    throw badRequest(
      `Complete all lessons in the program (${missing} remaining) before requesting the professional certificate.`,
    );
  const levelExams = await ctx.db.many<{ id: string; pass_percent: number }>(
    'SELECT id, pass_percent FROM quizzes WHERE level_id IN (SELECT id FROM levels WHERE program_id = $1)',
    [programId],
  );
  for (const exam of levelExams) {
    const passed = await ctx.db.one(
      'SELECT 1 FROM quiz_attempts WHERE user_id = $1 AND quiz_id = $2 AND passed = true LIMIT 1',
      [userId, exam.id],
    );
    if (!passed) throw badRequest('Pass every level exam before requesting the professional certificate.');
  }
  const programExam = await examQuiz(ctx, { programId });
  if (programExam) {
    const passed = await ctx.db.one(
      'SELECT 1 FROM quiz_attempts WHERE user_id = $1 AND quiz_id = $2 AND passed = true LIMIT 1',
      [userId, programExam.id],
    );
    if (!passed)
      throw badRequest(
        `Pass the professional exam (${programExam.pass_percent}% or higher) before requesting the certificate.`,
      );
  }
  const existing = await ctx.db.one<CertificateRow & { program_slug: string; level: LevelKey | null }>(
    `SELECT c.*, p.slug AS program_slug, l.level FROM certificates c JOIN programs p ON p.id = c.program_id LEFT JOIN levels l ON l.id = c.level_id WHERE c.user_id = $1 AND c.program_id = $2 AND c.kind = 'program' AND c.revoked_at IS NULL`,
    [userId, programId],
  );
  if (existing) return toCertificateDtos(ctx, [existing])[0]!;

  const user = (await ctx.db.one<{ id: string; name: string; email: string }>(
    'SELECT id, name, email FROM users WHERE id = $1',
    [userId],
  ))!;
  const issuedAt = new Date();
  const expiresAt = defaultExpiry(issuedAt);
  const title = `${program.title} Professional Certificate`;
  const { payload, jws } = await ctx.credentials.issue({
    serial: '',
    kind: 'program',
    title,
    description: `Professional certificate for completing the full ${program.title} program: beginner, intermediate and expert levels.`,
    recipientName: user.name,
    issuedAt,
    expiresAt,
    criteriaNarrative: 'Completed every lesson, passed every level exam and passed the professional exam.',
    alignments: alignmentsFor(program),
    score: null,
  });
  const cert = await insertCertificate(ctx, {
    userId,
    program,
    levelId: null,
    kind: 'program',
    title,
    payload,
    jws,
    issuedAt,
    expiresAt,
    user,
  });
  void recordStatement(ctx.db, {
    userId,
    verb: 'achieved',
    objectId: `urn:isa:program:${program.slug}`,
    objectName: program.title,
    result: { completion: true, success: true },
  });
  return cert;
}

async function insertCertificate(
  ctx: AppContext,
  input: {
    userId: string;
    program: ProgramInfo;
    levelId: string | null;
    kind: 'level' | 'program';
    title: string;
    payload: Record<string, unknown>;
    jws: string;
    issuedAt: Date;
    expiresAt: Date;
    user: { id: string; name: string; email: string };
  },
): Promise<CertificateDto> {
  let code = serial(input.kind);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const finalPayload = { ...input.payload, id: `${ctx.config.appOrigin}/api/v1/verify/${code}` };
    const jws = await ctx.credentials.sign(finalPayload);
    try {
      const row = await ctx.db.one<CertificateRow>(
        `INSERT INTO certificates (serial, kind, user_id, program_id, level_id, payload, jws, issued_at, expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
        [
          code,
          input.kind,
          input.userId,
          input.program.id,
          input.levelId,
          JSON.stringify(finalPayload),
          jws,
          input.issuedAt,
          input.expiresAt,
        ],
      );
      if (!row) throw conflict('Could not register the certificate. Try again.');
      const level = input.levelId
        ? ((await ctx.db.one<{ level: LevelKey }>('SELECT level FROM levels WHERE id = $1', [input.levelId]))
            ?.level ?? null)
        : null;
      const dto = toCertificateDto(row, input.program.slug, level, ctx.config.appOrigin);
      void sendCertificateEmail(ctx, input.user, input.title, dto.verifyUrl).catch(() => undefined);
      void evaluateBadges(ctx, input.user).catch(() => undefined);
      return dto;
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        code = serial(input.kind);
        continue;
      }
      throw error;
    }
  }
  throw conflict('Could not generate a unique credential serial. Try again.');
}

export function expiresSoon(date: Date): boolean {
  return date.getTime() - Date.now() < 30 * 24 * 60 * 60 * 1000;
}

export function issuedAtOf(row: CertificateRow): string {
  return isoRequired(row.issued_at);
}
