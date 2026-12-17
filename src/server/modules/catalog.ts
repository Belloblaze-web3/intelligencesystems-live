import type { FastifyInstance } from 'fastify';
import type {
  CertificateDto,
  LevelDto,
  LessonDetailDto,
  LessonNavDto,
  LessonResourceDto,
  LessonSummaryDto,
  ModuleDto,
  OutcomeDto,
  ProgramDetailDto,
  ProgramSummaryDto,
  QuizInfoDto,
  StandardDto,
  InternshipRoleDto,
  MetaDto,
  VerificationDto,
  BadgeDto,
  SelarProgramAccessDto,
} from '../../shared/api';
import { activeSelarProductForProgram, userHasSelarAccess } from './selar';
import {
  API_PREFIX,
  APP_NAME,
  APP_VERSION,
  CERTIFICATE_VALIDITY_YEARS,
  ISSUER_NAME,
  STANDARDS_FRAMEWORKS,
  type CertificateKind,
  type LevelKey,
  type LessonKind,
} from '../../shared/constants';
import { isStaff } from '../security/sessions';
import { iso, isoRequired } from '../mappers';
import { HttpError, notFound } from '../lib/errors';
import { defaultExpiry } from './credentials';
import type { UserRow } from '../types';

interface ProgramRow {
  id: string;
  slug: string;
  title: string;
  tagline: string;
  summary: string;
  description_md: string;
  category: string;
  credential_tier: string;
  accent: string;
  icon: string;
  cover_path: string | null;
  status: string;
  price_cents: number;
  currency: string;
  estimated_hours: string | number | null;
  standards: StandardDto[];
  prerequisites: string[];
  published_at: Date | null;
}
interface LevelRow {
  id: string;
  program_id: string;
  level: LevelKey;
  title: string;
  summary: string;
  outcomes: OutcomeDto[];
  sort_order: number;
}
interface ModuleRow {
  id: string;
  level_id: string;
  slug: string;
  title: string;
  summary: string;
  objectives: OutcomeDto[];
  estimated_minutes: number;
  standards: StandardDto[];
  sort_order: number;
}
interface LessonRow {
  id: string;
  module_id: string;
  slug: string;
  title: string;
  kind: LessonKind;
  summary: string;
  content_md: string;
  video_url: string | null;
  duration_min: number;
  is_preview: boolean;
  sort_order: number;
  review_status: 'draft' | 'reviewed';
}
interface QuizRow {
  id: string;
  module_id: string | null;
  level_id: string | null;
  program_id: string | null;
  title: string;
  kind: 'quiz' | 'exam';
  pass_percent: number;
  max_attempts: number;
  time_limit_min: number | null;
}

export interface ProgramTree {
  program: ProgramRow;
  levels: LevelRow[];
  modules: ModuleRow[];
  lessons: LessonRow[];
  quizzes: QuizRow[];
}

export async function loadProgramTree(
  db: FastifyInstance['ctx']['db'],
  where: { slug?: string; id?: string },
): Promise<ProgramTree | null> {
  const program = await db.one<ProgramRow>(
    where.slug ? 'SELECT * FROM programs WHERE slug = $1' : 'SELECT * FROM programs WHERE id = $1',
    [where.slug ?? where.id],
  );
  if (!program) return null;
  const levels = await db.many<LevelRow>(
    'SELECT * FROM levels WHERE program_id = $1 ORDER BY sort_order, level',
    [program.id],
  );
  const levelIds = levels.map((level) => level.id);
  const modules = levelIds.length
    ? await db.many<ModuleRow>(
        'SELECT * FROM modules WHERE level_id = ANY($1::uuid[]) ORDER BY sort_order, title',
        [levelIds],
      )
    : [];
  const moduleIds = modules.map((module) => module.id);
  const lessons = moduleIds.length
    ? await db.many<LessonRow>(
        'SELECT * FROM lessons WHERE module_id = ANY($1::uuid[]) ORDER BY sort_order, title',
        [moduleIds],
      )
    : [];
  const quizzes = await db.many<QuizRow>(
    'SELECT id, module_id, level_id, program_id, title, kind, pass_percent, max_attempts, time_limit_min FROM quizzes WHERE program_id = $1 OR level_id = ANY($2::uuid[]) OR module_id = ANY($3::uuid[])',
    [program.id, levelIds, moduleIds],
  );
  return { program, levels, modules, lessons, quizzes };
}

export interface QuizStats {
  attempts: number;
  bestPercent: number | null;
  passed: boolean;
}

export async function quizStatsForUser(
  db: FastifyInstance['ctx']['db'],
  userId: string | undefined,
  quizIds: string[],
): Promise<Map<string, QuizStats>> {
  const out = new Map<string, QuizStats>();
  if (!userId || !quizIds.length) return out;
  const rows = await db.many<{ quiz_id: string; attempts: string; best: string | null; passed: boolean }>(
    `SELECT quiz_id, count(*)::text AS attempts, max(CASE WHEN max_score > 0 THEN round(score::numeric / max_score * 100) END)::text AS best, bool_or(passed) AS passed
     FROM quiz_attempts WHERE user_id = $1 AND submitted_at IS NOT NULL AND quiz_id = ANY($2::uuid[]) GROUP BY quiz_id`,
    [userId, quizIds],
  );
  for (const row of rows)
    out.set(row.quiz_id, {
      attempts: Number(row.attempts),
      bestPercent: row.best === null ? null : Number(row.best),
      passed: row.passed,
    });
  return out;
}

function toQuizInfo(quiz: QuizRow, stats: QuizStats | undefined, questionCount: number): QuizInfoDto {
  return {
    id: quiz.id,
    title: quiz.title,
    kind: quiz.kind,
    passPercent: quiz.pass_percent,
    maxAttempts: quiz.max_attempts,
    timeLimitMin: quiz.time_limit_min,
    questionCount,
    attemptsUsed: stats?.attempts ?? 0,
    bestScorePercent: stats?.bestPercent ?? null,
    passed: stats?.passed ?? false,
  };
}

export function toLessonSummary(lesson: LessonRow): LessonSummaryDto {
  return {
    id: lesson.id,
    slug: lesson.slug,
    title: lesson.title,
    kind: lesson.kind,
    summary: lesson.summary,
    durationMin: lesson.duration_min,
    isPreview: lesson.is_preview,
    hasVideo: Boolean(lesson.video_url),
    reviewStatus: lesson.review_status,
  };
}

export function summarizeLevels(
  levels: LevelRow[],
  modules: ModuleRow[],
  lessons: LessonRow[],
): ProgramSummaryDto['levels'] {
  return levels.map((level) => {
    const levelModules = modules.filter((module) => module.level_id === level.id);
    const levelLessons = lessons.filter((lesson) =>
      levelModules.some((module) => module.id === lesson.module_id),
    );
    return {
      id: level.id,
      level: level.level,
      title: level.title,
      moduleCount: levelModules.length,
      lessonCount: levelLessons.length,
    };
  });
}

export function toProgramSummary(tree: ProgramTree): ProgramSummaryDto {
  const { program, levels, modules, lessons } = tree;
  return {
    id: program.id,
    slug: program.slug,
    title: program.title,
    tagline: program.tagline,
    summary: program.summary,
    category: program.category,
    credentialTier: program.credential_tier as ProgramSummaryDto['credentialTier'],
    accent: program.accent,
    icon: program.icon,
    coverPath: program.cover_path,
    status: program.status as ProgramSummaryDto['status'],
    priceCents: program.price_cents,
    currency: program.currency,
    estimatedHours: program.estimated_hours === null ? null : Number(program.estimated_hours),
    levels: summarizeLevels(levels, modules, lessons),
    totals: {
      modules: modules.length,
      lessons: lessons.length,
      minutes: lessons.reduce((sum, lesson) => sum + lesson.duration_min, 0),
    },
  };
}

export interface CertificateRow {
  id: string;
  serial: string;
  kind: CertificateKind;
  user_id: string;
  program_id: string | null;
  level_id: string | null;
  reference_id?: string | null;
  issued_at: Date;
  expires_at: Date | null;
  revoked_at: Date | null;
  payload: Record<string, unknown>;
}

export function toCertificateDto(
  cert: CertificateRow,
  programSlug: string | null,
  level: LevelKey | null,
  appOrigin: string,
): CertificateDto {
  return {
    id: cert.id,
    serial: cert.serial,
    kind: cert.kind,
    title: String(cert.payload.title ?? ''),
    programSlug,
    level,
    issuedAt: isoRequired(cert.issued_at),
    expiresAt: iso(cert.expires_at),
    revokedAt: iso(cert.revoked_at),
    verifyUrl: `${appOrigin}/verify/${cert.serial}`,
    pdfUrl: `${appOrigin}${API_PREFIX}/verify/${cert.serial}/pdf`,
  };
}

/** Loads a program tree, its per-user quiz stats and enrollment for the program detail page. */
export async function buildProgramDetail(
  app: FastifyInstance,
  tree: ProgramTree,
  user: UserRow | null,
): Promise<ProgramDetailDto> {
  const { db } = app.ctx;
  const [questionCounts, stats, enrollment, selarProduct] = await Promise.all([
    db.many<{ quiz_id: string; count: string }>(
      'SELECT quiz_id, count(*)::text AS count FROM questions WHERE quiz_id = ANY($1::uuid[]) GROUP BY quiz_id',
      [tree.quizzes.map((quiz) => quiz.id).concat('00000000-0000-0000-0000-000000000000')],
    ),
    quizStatsForUser(
      db,
      user?.id,
      tree.quizzes.map((quiz) => quiz.id),
    ),
    user
      ? db.one<{
          status: 'active' | 'completed' | 'revoked';
          source: 'free' | 'purchase' | 'grant' | 'admin';
          created_at: Date;
          completed_at: Date | null;
        }>(
          'SELECT status, source, created_at, completed_at FROM enrollments WHERE user_id = $1 AND program_id = $2',
          [user.id, tree.program.id],
        )
      : Promise.resolve(null),
    activeSelarProductForProgram(db, tree.program.id),
  ]);
  const selar: SelarProgramAccessDto | null = selarProduct
    ? {
        productSlug: selarProduct.slug,
        priceKobo: selarProduct.price_kobo,
        selarUrl: selarProduct.selar_url,
        unlocked: await userHasSelarAccess(db, user?.id, selarProduct.id),
      }
    : null;
  const countMap = new Map(questionCounts.map((row) => [row.quiz_id, Number(row.count)]));
  const levels: LevelDto[] = tree.levels.map((level) => ({
    id: level.id,
    level: level.level,
    title: level.title,
    summary: level.summary,
    outcomes: level.outcomes ?? [],
    modules: tree.modules
      .filter((module) => module.level_id === level.id)
      .map<ModuleDto>((module) => {
        const quiz = tree.quizzes.find((item) => item.module_id === module.id);
        return {
          id: module.id,
          slug: module.slug,
          title: module.title,
          summary: module.summary,
          objectives: module.objectives ?? [],
          estimatedMinutes: module.estimated_minutes,
          standards: module.standards ?? [],
          lessons: tree.lessons.filter((lesson) => lesson.module_id === module.id).map(toLessonSummary),
          quiz: quiz ? toQuizInfo(quiz, stats.get(quiz.id), countMap.get(quiz.id) ?? 0) : null,
        };
      }),
    exam: (() => {
      const exam = tree.quizzes.find((item) => item.level_id === level.id);
      return exam ? toQuizInfo(exam, stats.get(exam.id), countMap.get(exam.id) ?? 0) : null;
    })(),
  }));
  const programExam = tree.quizzes.find((item) => item.program_id === tree.program.id);
  const levelExams = tree.quizzes.filter((item) => item.level_id !== null);
  const summary = toProgramSummary(tree);
  return {
    ...summary,
    descriptionMd: tree.program.description_md,
    prerequisites: tree.program.prerequisites ?? [],
    standards: tree.program.standards ?? [],
    levels,
    certificatePolicy: {
      levelExamRequired: levelExams.length > 0,
      programExamRequired: Boolean(programExam),
      capstoneRequired: false,
      validityYears: CERTIFICATE_VALIDITY_YEARS,
      passPercent: programExam?.pass_percent ?? levelExams[0]?.pass_percent ?? 70,
    },
    enrollment: enrollment
      ? {
          status: enrollment.status,
          source: enrollment.source,
          createdAt: isoRequired(enrollment.created_at),
          completedAt: iso(enrollment.completed_at),
        }
      : null,
    publishedAt: iso(tree.program.published_at),
    selar,
  };
}

/** True when the user may read full lesson content. Previews, enrolled learners and staff are allowed. */
export function canReadLesson(
  lesson: Pick<LessonRow, 'is_preview'>,
  enrolled: boolean,
  user: UserRow | null,
): boolean {
  return lesson.is_preview || enrolled || (user !== null && isStaff(user.role));
}

export async function catalogRoutes(app: FastifyInstance): Promise<void> {
  const { db, config } = app.ctx;

  app.get('/meta', async (): Promise<MetaDto> => ({
    name: APP_NAME,
    version: APP_VERSION,
    issuer: ISSUER_NAME,
    paymentsEnabled: config.stripe.enabled,
    mailEnabled: config.mail.driver !== 'console',
    standards: [...STANDARDS_FRAMEWORKS],
    contentBeta: config.contentBetaBanner,
    selarStoreEnabled: true,
  }));

  app.get('/programs', async (req) => {
    const query = (req.query ?? {}) as { category?: string; q?: string; level?: string };
    const params: unknown[] = [];
    // Every published program is listed. Programs sold through the Selar store stay visible so learners can
    // browse the curriculum, but their lessons unlock only after a Selar purchase (see program detail).
    let where = "p.status = 'published'";
    if (query.category) {
      params.push(query.category);
      where += ` AND p.category = $${params.length}`;
    }
    if (query.q) {
      params.push(`%${String(query.q).replace(/[\\%_]/g, '\\$&')}%`);
      where += ` AND (p.title ILIKE $${params.length} OR p.summary ILIKE $${params.length})`;
    }
    const programs = await db.many<ProgramRow>(
      `SELECT p.* FROM programs p WHERE ${where} ORDER BY p.sort_order, p.title`,
      params,
    );
    if (!programs.length) return { items: [] as ProgramSummaryDto[] };
    const ids = programs.map((program) => program.id);
    const levels = await db.many<LevelRow>(
      'SELECT * FROM levels WHERE program_id = ANY($1::uuid[]) ORDER BY sort_order, level',
      [ids],
    );
    const levelIds = levels.map((level) => level.id);
    const modules = levelIds.length
      ? await db.many<ModuleRow>(
          'SELECT * FROM modules WHERE level_id = ANY($1::uuid[]) ORDER BY sort_order, title',
          [levelIds],
        )
      : [];
    const moduleIds = modules.map((module) => module.id);
    const lessons = moduleIds.length
      ? await db.many<LessonRow>(
          'SELECT * FROM lessons WHERE module_id = ANY($1::uuid[]) ORDER BY sort_order, title',
          [moduleIds],
        )
      : [];
    const selarProducts = await db.many<{
      program_id: string;
      slug: string;
      price_kobo: number;
      selar_url: string | null;
    }>(
      "SELECT DISTINCT ON (program_id) program_id, slug, price_kobo, selar_url FROM selar_products WHERE kind = 'course' AND is_active = true AND program_id = ANY($1::uuid[]) ORDER BY program_id",
      [ids],
    );
    const items = programs.map((program) => {
      const programLevels = levels.filter((level) => level.program_id === program.id);
      const programLevelIds = new Set(programLevels.map((level) => level.id));
      const programModules = modules.filter((module) => programLevelIds.has(module.level_id));
      const programModuleIds = new Set(programModules.map((module) => module.id));
      const selar = selarProducts.find((product) => product.program_id === program.id);
      return {
        ...toProgramSummary({
          program,
          levels: programLevels,
          modules: programModules,
          lessons: lessons.filter((lesson) => programModuleIds.has(lesson.module_id)),
          quizzes: [],
        }),
        selar: selar
          ? { productSlug: selar.slug, priceKobo: selar.price_kobo, selarUrl: selar.selar_url }
          : null,
      };
    });
    const filtered = query.level
      ? items.filter((item) => item.levels.some((level) => level.level === query.level))
      : items;
    return { items: filtered };
  });

  app.get('/programs/:slug', async (req) => {
    const { slug } = req.params as { slug: string };
    const tree = await loadProgramTree(db, { slug });
    if (!tree) throw notFound('Program not found.');
    if (tree.program.status !== 'published' && !(req.user && isStaff(req.user.role)))
      throw notFound('Program not found.');
    return buildProgramDetail(app, tree, req.user);
  });

  app.get('/programs/:slug/lessons/:lessonSlug', async (req): Promise<LessonDetailDto> => {
    const { slug, lessonSlug } = req.params as { slug: string; lessonSlug: string };
    const tree = await loadProgramTree(db, { slug });
    if (!tree) throw notFound('Program not found.');
    const staff = req.user !== null && isStaff(req.user.role);
    if (tree.program.status !== 'published' && !staff) throw notFound('Program not found.');
    const ordered = orderedLessons(tree);
    const index = ordered.findIndex((item) => item.lesson.slug === lessonSlug);
    if (index < 0) throw notFound('Lesson not found.');
    const { lesson, module, level } = ordered[index]!;
    const enrollment = req.user
      ? await db.one('SELECT 1 FROM enrollments WHERE user_id = $1 AND program_id = $2', [
          req.user.id,
          tree.program.id,
        ])
      : null;
    const unlocked = canReadLesson(lesson, Boolean(enrollment), req.user);
    const progress = req.user
      ? await db.one<{ completed_at: Date }>(
          'SELECT completed_at FROM lesson_progress WHERE user_id = $1 AND lesson_id = $2',
          [req.user.id, lesson.id],
        )
      : null;
    const resources = (
      await db.many<LessonResourceDto & { sort_order: number }>(
        'SELECT id, label, url, kind, sort_order FROM lesson_resources WHERE lesson_id = $1 ORDER BY sort_order',
        [lesson.id],
      )
    ).map(({ sort_order: _s, ...rest }) => rest);
    const quizRow = tree.quizzes.find((quiz) => quiz.module_id === module.id);
    const quizStats = quizRow ? await quizStatsForUser(db, req.user?.id, [quizRow.id]) : null;
    const questionCount = quizRow
      ? await db.count('SELECT count(*) FROM questions WHERE quiz_id = $1', [quizRow.id])
      : 0;
    const project = req.user
      ? await db.one<{
          id: string;
          url: string;
          notes: string;
          status: 'submitted' | 'approved' | 'revision_requested';
          review_notes: string;
          submitted_at: Date;
          reviewed_at: Date | null;
        }>(
          'SELECT id, url, notes, status, review_notes, submitted_at, reviewed_at FROM project_submissions WHERE user_id = $1 AND lesson_id = $2 ORDER BY attempt_no DESC LIMIT 1',
          [req.user.id, lesson.id],
        )
      : null;
    const nav = (item: { lesson: LessonRow } | undefined): LessonNavDto | null =>
      item ? { slug: item.lesson.slug, title: item.lesson.title, kind: item.lesson.kind } : null;
    return {
      id: lesson.id,
      slug: lesson.slug,
      title: lesson.title,
      kind: lesson.kind,
      summary: lesson.summary,
      contentMd: unlocked ? lesson.content_md : null,
      locked: !unlocked,
      videoUrl: unlocked ? lesson.video_url : null,
      durationMin: lesson.duration_min,
      reviewStatus: lesson.review_status,
      resources: unlocked ? resources : [],
      completed: Boolean(progress),
      completedAt: iso(progress?.completed_at),
      module: { slug: module.slug, title: module.title, level: level.level },
      program: { slug: tree.program.slug, title: tree.program.title, accent: tree.program.accent },
      quiz: quizRow ? toQuizInfo(quizRow, quizStats?.get(quizRow.id), questionCount) : null,
      project: project
        ? {
            id: project.id,
            url: project.url,
            notes: project.notes,
            status: project.status,
            reviewNotes: project.review_notes,
            submittedAt: isoRequired(project.submitted_at),
            reviewedAt: iso(project.reviewed_at),
          }
        : null,
      previous: nav(ordered[index - 1]),
      next: nav(ordered[index + 1]),
    };
  });

  app.get('/internships', async (): Promise<{ items: InternshipRoleDto[] }> => {
    const rows = await db.many<{
      id: string;
      slug: string;
      title: string;
      team: string;
      location: string;
      work_type: 'remote' | 'hybrid' | 'onsite';
      duration: string;
      stipend: string;
      stipend_cents: number;
      stipend_currency: string;
      funding_type: 'sponsored' | 'employer' | 'unpaid';
      positions: number;
      mentor_name: string;
      description_md: string;
      requirements_md: string;
      status: 'draft' | 'open' | 'closed';
      program_slug: string | null;
      program_title: string | null;
      org_slug: string | null;
      org_name: string | null;
    }>(
      `SELECT r.*, p.slug AS program_slug, p.title AS program_title, o.slug AS org_slug, o.name AS org_name FROM internship_roles r
       LEFT JOIN programs p ON p.id = r.program_id LEFT JOIN organizations o ON o.id = r.organization_id AND o.status = 'approved'
       WHERE r.status = 'open' ORDER BY r.sort_order, r.title`,
    );
    return {
      items: rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        title: row.title,
        team: row.team,
        location: row.location,
        workType: row.work_type,
        duration: row.duration,
        stipend: row.stipend,
        stipendCents: row.stipend_cents,
        stipendCurrency: row.stipend_currency,
        fundingType: row.funding_type,
        positions: row.positions,
        mentorName: row.mentor_name,
        organization: row.org_slug ? { slug: row.org_slug, name: row.org_name ?? '' } : null,
        descriptionMd: row.description_md,
        requirementsMd: row.requirements_md,
        status: row.status,
        program: row.program_slug ? { slug: row.program_slug, title: row.program_title ?? '' } : null,
      })),
    };
  });

  app.get('/credentials/issuer', async () => app.ctx.credentials.issuerDto());

  app.get('/verify/:serial', async (req): Promise<VerificationDto> => {
    const { serial } = req.params as { serial: string };
    return verificationFor(db, config.appOrigin, serial);
  });

  app.get('/verify/:serial/pdf', async (req, reply) => {
    const { serial } = req.params as { serial: string };
    const cert = await db.one<{
      serial: string;
      kind: 'level' | 'program' | 'associate' | 'expert' | 'internship';
      payload: Record<string, unknown>;
      revoked_at: Date | null;
      issued_at: Date;
      expires_at: Date | null;
    }>(
      'SELECT serial, kind, payload, revoked_at, issued_at, expires_at FROM certificates WHERE serial = $1',
      [serial],
    );
    if (!cert) throw notFound('Credential not found.');
    if (cert.revoked_at) throw new HttpError(410, 'revoked', 'This credential has been revoked.');
    if (cert.kind === 'internship' && !(await internshipCredentialPaid(db, serial))) {
      throw new HttpError(
        402,
        'payment_required',
        'This internship certificate is unlocked by the ₦15,000 credential pack. The intern can activate it from their dashboard.',
      );
    }
    const level = await db.one<{ level: LevelKey }>(
      'SELECT l.level FROM certificates c JOIN levels l ON l.id = c.level_id WHERE c.serial = $1',
      [serial],
    );
    const pdf = await app.ctx.credentials.renderCertificatePdf({
      serial: cert.serial,
      title: String(cert.payload.name ?? cert.payload.title ?? ''),
      recipientName: String((cert.payload.credentialSubject as { name?: string } | undefined)?.name ?? ''),
      kind: cert.kind,
      level: level?.level ?? null,
      issuedAt: cert.issued_at,
      expiresAt: cert.expires_at ?? defaultExpiry(cert.issued_at),
    });
    reply.header('content-type', 'application/pdf');
    reply.header('content-disposition', `inline; filename="${cert.serial}.pdf"`);
    reply.header('cache-control', 'no-store');
    return pdf;
  });

  app.get('/verify/:serial/recommendation', async (req, reply) => {
    const { serial } = req.params as { serial: string };
    const cert = await db.one<{
      serial: string;
      kind: string;
      payload: Record<string, unknown>;
      revoked_at: Date | null;
      internship_placement_id: string | null;
      user_name: string | null;
    }>(
      `SELECT c.serial, c.kind, c.payload, c.revoked_at, c.internship_placement_id, u.name AS user_name
       FROM certificates c LEFT JOIN users u ON u.id = c.user_id WHERE c.serial = $1`,
      [serial],
    );
    if (!cert || cert.kind !== 'internship') throw notFound('Letter of recommendation not found.');
    if (cert.revoked_at) throw new HttpError(410, 'revoked', 'This credential has been revoked.');
    const placement = cert.internship_placement_id
      ? await db.one<{
          hours: number;
          mentor_name: string;
          starts_on: Date | null;
          ends_on: Date | null;
          credential_paid_at: Date | null;
          organization_name: string | null;
          role_title: string;
          issued_at: Date | null;
        }>(
          `SELECT pl.hours, pl.mentor_name, pl.starts_on, pl.ends_on, pl.credential_paid_at, o.name AS organization_name, r.title AS role_title, pl.letter_issued_at AS issued_at
           FROM internship_placements pl JOIN internship_roles r ON r.id = pl.role_id LEFT JOIN organizations o ON o.id = pl.organization_id
           WHERE pl.id = $1`,
          [cert.internship_placement_id],
        )
      : null;
    if (!placement || !placement.credential_paid_at) {
      throw new HttpError(
        402,
        'payment_required',
        'The letter of recommendation is unlocked by the internship credential pack.',
      );
    }
    const pdf = await app.ctx.credentials.renderRecommendationPdf({
      serial: cert.serial,
      recipientName: String(
        (cert.payload.credentialSubject as { name?: string } | undefined)?.name ?? cert.user_name ?? '',
      ),
      roleTitle: placement.role_title,
      organizationName: placement.organization_name ?? 'Intelligence Systems Academy',
      mentorName: placement.mentor_name,
      hours: placement.hours,
      startsOn: placement.starts_on ? placement.starts_on.toISOString().slice(0, 10) : null,
      endsOn: placement.ends_on ? placement.ends_on.toISOString().slice(0, 10) : null,
      issuedAt: placement.issued_at ?? new Date(),
    });
    reply.header('content-type', 'application/pdf');
    reply.header('content-disposition', `inline; filename="${cert.serial}-recommendation.pdf"`);
    reply.header('cache-control', 'no-store');
    return pdf;
  });

  async function internshipCredentialPaid(conn: typeof db, serial: string): Promise<boolean> {
    const row = await conn.one<{ paid: boolean }>(
      `SELECT (pl.credential_paid_at IS NOT NULL) AS paid FROM certificates c JOIN internship_placements pl ON pl.id = c.internship_placement_id WHERE c.serial = $1`,
      [serial],
    );
    return Boolean(row?.paid);
  }

  app.get('/verify/:serial/vc', async (req, reply) => {
    const { serial } = req.params as { serial: string };
    const cert = await db.one<{
      payload: Record<string, unknown>;
      jws: string;
      revoked_at: Date | null;
      expires_at: Date | null;
      serial: string;
    }>('SELECT payload, jws, revoked_at, expires_at, serial FROM certificates WHERE serial = $1', [serial]);
    if (!cert) throw notFound('Credential not found.');
    reply.header('content-type', 'application/vc+ld+json; charset=utf-8');
    reply.header('cache-control', 'no-store');
    return {
      ...cert.payload,
      proof: {
        type: 'JWS',
        jws: cert.jws,
        created: iso(cert.payload.issuedAt as string) ?? undefined,
        verificationMethod: `${app.ctx.credentials.issuerUrl}#isa-signing-key-1`,
      },
    };
  });

  app.get('/u/:handle', async (req) => {
    const { handle } = req.params as { handle: string };
    const user = await db.one<UserRow>(
      "SELECT * FROM users WHERE handle = $1 AND public_profile = true AND status = 'active'",
      [handle.toLowerCase()],
    );
    if (!user) throw notFound('Profile not found.');
    const badges = await db.many<BadgeDto & { earned_at: Date }>(
      `SELECT b.id, b.slug, b.name, b.description_md AS "descriptionMd", b.criteria_md AS "criteriaMd", b.image_url AS "imageUrl", b.kind, a.awarded_at AS earned_at
       FROM badge_awards a JOIN badges b ON b.id = a.badge_id WHERE a.user_id = $1 AND a.revoked_at IS NULL AND b.status = 'published' ORDER BY a.awarded_at DESC`,
      [user.id],
    );
    const certificates = await db.many<{
      id: string;
      serial: string;
      kind: CertificateKind;
      program_slug: string;
      level: LevelKey | null;
      issued_at: Date;
      expires_at: Date | null;
      payload: Record<string, unknown>;
    }>(
      `SELECT c.id, c.serial, c.kind, p.slug AS program_slug, l.level, c.issued_at, c.expires_at, c.payload FROM certificates c JOIN programs p ON p.id = c.program_id LEFT JOIN levels l ON l.id = c.level_id
       WHERE c.user_id = $1 AND c.revoked_at IS NULL ORDER BY c.issued_at DESC`,
      [user.id],
    );
    return {
      name: user.name,
      handle: user.handle,
      badges: badges.map((badge) => ({
        id: badge.id,
        slug: badge.slug,
        name: badge.name,
        descriptionMd: badge.descriptionMd,
        criteriaMd: badge.criteriaMd,
        imageUrl: badge.imageUrl,
        kind: badge.kind,
        earnedAt: isoRequired(badge.earned_at),
      })),
      certificates: certificates.map((cert) =>
        toCertificateDto(
          { ...cert, user_id: user.id, program_id: '', level_id: null, revoked_at: null },
          cert.program_slug,
          cert.level,
          config.appOrigin,
        ),
      ),
    };
  });
}

export function orderedLessons(
  tree: ProgramTree,
): { lesson: LessonRow; module: ModuleRow; level: LevelRow }[] {
  const ordered: { lesson: LessonRow; module: ModuleRow; level: LevelRow }[] = [];
  for (const level of tree.levels) {
    for (const module of tree.modules.filter((item) => item.level_id === level.id)) {
      for (const lesson of tree.lessons.filter((item) => item.module_id === module.id))
        ordered.push({ lesson, module, level });
    }
  }
  return ordered;
}

export async function verificationFor(
  db: FastifyInstance['ctx']['db'],
  appOrigin: string,
  serial: string,
): Promise<VerificationDto> {
  const base = { serial, issuer: ISSUER_NAME, verifyUrl: `${appOrigin}/verify/${serial}` };
  const revoked = await db.one<{ revoked_at: Date; reason: string }>(
    'SELECT revoked_at, reason FROM revoked_credentials WHERE serial = $1',
    [serial],
  );
  const cert = await db.one<CertificateRow>('SELECT * FROM certificates WHERE serial = $1', [serial]);
  if (!cert) {
    if (revoked)
      return {
        ...base,
        status: 'revoked',
        valid: false,
        kind: null,
        title: null,
        recipientName: null,
        issuedAt: null,
        expiresAt: null,
        revokedAt: isoRequired(revoked.revoked_at),
      };
    return {
      ...base,
      status: 'not_found',
      valid: false,
      kind: null,
      title: null,
      recipientName: null,
      issuedAt: null,
      expiresAt: null,
      revokedAt: null,
    };
  }
  const subject = (cert.payload.credentialSubject ?? {}) as { name?: string };
  const experience = (cert.payload.experience ?? null) as {
    organizationName?: string;
    hours?: number;
  } | null;
  const expired = Boolean(cert.expires_at && cert.expires_at.getTime() < Date.now());
  const status: VerificationDto['status'] =
    cert.revoked_at || revoked ? 'revoked' : expired ? 'expired' : 'valid';
  return {
    ...base,
    status,
    valid: status === 'valid',
    kind: cert.kind,
    title: String(cert.payload.title ?? ''),
    recipientName: subject.name ?? null,
    ...(experience
      ? { organizationName: experience.organizationName ?? null, hours: experience.hours ?? null }
      : {}),
    issuedAt: isoRequired(cert.issued_at),
    expiresAt: iso(cert.expires_at),
    revokedAt: iso(cert.revoked_at ?? revoked?.revoked_at ?? null),
  };
}
