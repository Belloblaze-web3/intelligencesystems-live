import { z } from 'zod';
import type {
  ApplicationStatus,
  BadgeKind,
  BloomLevel,
  CertificateKind,
  Difficulty,
  EnrollmentSource,
  LevelKey,
  LessonKind,
  ProgramStatus,
  ProjectStatus,
  QuestionKind,
  ResourceKind,
  Role,
  UserStatus,
  WorkType,
} from './constants';
import {
  applicationStatusSchema,
  difficultySchema,
  emailSchema,
  handleSchema,
  httpsUrlSchema,
  levelSchema,
  nameSchema,
  optionalUrlSchema,
  passwordSchema,
  questionKindSchema,
  resourceKindSchema,
  roleSchema,
  slugSchema,
  workTypeSchema,
  bloomSchema,
  outcomeSchema,
  standardsSchema,
} from './validation';

/* =====================================================================================
 * REQUEST SCHEMAS
 * ===================================================================================== */

export const registerSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  password: passwordSchema,
  acceptTerms: z.literal(true, { message: 'Accept the Terms of Service to continue.' }),
  acceptPrivacy: z.literal(true, { message: 'Accept the Privacy Policy to continue.' }),
  marketing: z.boolean().optional(),
  website: z.string().max(200).optional(), // honeypot
});
export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password.').max(128),
  remember: z.boolean().optional(),
});
export const tokenSchema = z.object({ token: z.string().trim().min(20).max(300) });
export const resetPasswordSchema = z.object({ token: tokenSchema.shape.token, password: passwordSchema });
export const acceptInviteSchema = z.object({
  token: tokenSchema.shape.token,
  name: nameSchema.optional(),
  password: passwordSchema,
});
export const forgotPasswordSchema = z.object({ email: emailSchema });
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});
export const updateMeSchema = z.object({
  name: nameSchema.optional(),
  handle: z.union([handleSchema, z.null()]).optional(),
  publicProfile: z.boolean().optional(),
});
export const deleteAccountSchema = z.object({ password: z.string().min(1).max(128) });
export const completeLessonSchema = z.object({ secondsSpent: z.number().int().min(0).max(86400).optional() });
export const submitProjectSchema = z.object({
  url: httpsUrlSchema,
  notes: z.string().trim().max(2000).default(''),
});
export const quizAttemptSchema = z.object({
  answers: z.record(z.string().uuid(), z.array(z.string().uuid()).max(10)),
});
export const feedbackSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comments: z.string().trim().max(2000).default(''),
});
export const checkoutSchema = z.object({ programSlug: slugSchema });
export const applySchema = z.object({
  name: nameSchema,
  email: emailSchema,
  phone: z
    .string()
    .trim()
    .max(40)
    .regex(/^\+?[0-9().\s-]{7,30}$/, 'Enter a valid phone number.')
    .or(z.literal(''))
    .optional(),
  portfolioUrl: optionalUrlSchema,
  linkedinUrl: optionalUrlSchema,
  message: z.string().trim().min(10, 'Write at least 10 characters.').max(1200),
  acceptTerms: z.literal(true, { message: 'Confirm you agree to the recruitment terms.' }),
  website: z.string().max(200).optional(), // honeypot
});
export const projectReviewSchema = z.object({
  status: z.enum(['approved', 'revision_requested']),
  reviewNotes: z.string().trim().max(2000).default(''),
});

/* ------------------------------ admin content ------------------------------ */

export const programUpsertSchema = z.object({
  slug: slugSchema,
  title: z.string().trim().min(3).max(160),
  tagline: z.string().trim().max(200).default(''),
  summary: z.string().trim().max(800).default(''),
  descriptionMd: z.string().trim().max(20000).default(''),
  category: z.string().trim().min(2).max(60).default('General'),
  accent: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default('#8e7dff'),
  icon: z.string().trim().min(1).max(4).default('IS'),
  coverPath: z.string().trim().max(500).nullable().optional(),
  status: z.enum(['draft', 'review', 'published', 'archived']).default('draft'),
  priceCents: z.number().int().min(0).max(1000000).default(0),
  currency: z.string().trim().toUpperCase().length(3).default('USD'),
  sortOrder: z.number().int().min(0).max(10000).default(0),
  estimatedHours: z.number().min(0.5).max(2000).nullable().optional(),
  prerequisites: z.array(z.string().trim().min(3).max(300)).max(10).default([]),
  standards: standardsSchema.default([]),
});
export const levelUpsertSchema = z.object({
  level: levelSchema,
  title: z.string().trim().min(3).max(80),
  summary: z.string().trim().max(600).default(''),
  outcomes: z.array(outcomeSchema).max(10).default([]),
  sortOrder: z.number().int().min(0).max(10000).default(0),
});
export const moduleUpsertSchema = z.object({
  slug: slugSchema,
  title: z.string().trim().min(3).max(200),
  summary: z.string().trim().max(600).default(''),
  objectives: z.array(outcomeSchema).max(10).default([]),
  estimatedMinutes: z.number().int().min(0).max(5000).default(0),
  standards: standardsSchema.default([]),
  sortOrder: z.number().int().min(0).max(10000).default(0),
});
export const lessonUpsertSchema = z.object({
  slug: slugSchema,
  title: z.string().trim().min(3).max(160),
  kind: z.enum(['concept', 'lab', 'assessment', 'project', 'reading']).default('concept'),
  summary: z.string().trim().max(600).default(''),
  contentMd: z.string().max(60000).default(''),
  videoUrl: z.union([httpsUrlSchema, z.literal(''), z.null()]).optional(),
  durationMin: z.number().int().min(0).max(600).default(0),
  isPreview: z.boolean().default(false),
  reviewStatus: z.enum(['draft', 'reviewed']).default('draft'),
  sortOrder: z.number().int().min(0).max(10000).default(0),
});
export const resourceUpsertSchema = z.object({
  label: z.string().trim().min(2).max(160),
  url: httpsUrlSchema,
  kind: resourceKindSchema.default('link'),
  sortOrder: z.number().int().min(0).max(10000).default(0),
});
export const reorderSchema = z.object({ ids: z.array(z.string().uuid()).min(1).max(500) });
export const questionUpsertSchema = z.object({
  kind: questionKindSchema.default('single_choice'),
  promptMd: z.string().trim().min(10).max(4000),
  explanationMd: z.string().trim().max(4000).default(''),
  points: z.number().int().min(1).max(20).default(1),
  bloom: bloomSchema.optional().nullable(),
  difficulty: difficultySchema.optional().nullable(),
  sortOrder: z.number().int().min(0).max(10000).default(0),
  options: z
    .array(z.object({ label: z.string().trim().min(1).max(400), correct: z.boolean().default(false) }))
    .min(2)
    .max(8),
});

export const quizUpsertSchema = z.object({
  title: z.string().trim().min(3).max(200),
  kind: z.enum(['quiz', 'exam']).default('quiz'),
  passPercent: z.number().int().min(1).max(100).default(70),
  maxAttempts: z.number().int().min(1).max(20).default(3),
  timeLimitMin: z.number().int().min(1).max(600).nullable().optional(),
  sortOrder: z.number().int().min(0).max(10000).default(0),
  questions: z.array(questionUpsertSchema).min(3, 'A quiz needs at least 3 questions.').max(60),
});

export const internshipRoleUpsertSchema = z.object({
  slug: slugSchema,
  title: z.string().trim().min(3).max(160),
  team: z.string().trim().max(120).default(''),
  programId: z.string().uuid().nullable().optional(),
  location: z.string().trim().max(120).default('Remote'),
  workType: workTypeSchema.default('remote'),
  duration: z.string().trim().max(80).default(''),
  stipend: z.string().trim().max(80).default(''),
  descriptionMd: z.string().max(20000).default(''),
  requirementsMd: z.string().max(20000).default(''),
  status: z.enum(['draft', 'open', 'closed']).default('draft'),
  sortOrder: z.number().int().min(0).max(10000).default(0),
});
export const applicationUpdateSchema = z.object({
  status: applicationStatusSchema.optional(),
  adminNotes: z.string().max(4000).optional(),
  archived: z.boolean().optional(),
});
export const userUpdateSchema = z.object({
  role: roleSchema.optional(),
  status: z.enum(['active', 'suspended']).optional(),
});
export const inviteUserSchema = z.object({
  email: emailSchema,
  name: nameSchema,
  role: roleSchema.default('instructor'),
});
export const badgeUpsertSchema = z.object({
  slug: slugSchema,
  name: z.string().trim().min(3).max(120),
  descriptionMd: z.string().max(2000).default(''),
  criteriaMd: z.string().trim().min(10).max(2000),
  imageUrl: z.string().trim().max(2048).default(''),
  kind: z.enum(['module', 'skill', 'level', 'program', 'special']).default('skill'),
  status: z.enum(['draft', 'published', 'archived']).default('published'),
  rule: z.object({
    type: z.enum([
      'lesson_complete',
      'module_complete',
      'quiz_pass',
      'project_approved',
      'level_complete',
      'program_complete',
      'manual',
    ]),
    lessonId: z.string().uuid().optional(),
    moduleId: z.string().uuid().optional(),
    quizId: z.string().uuid().optional(),
    levelId: z.string().uuid().optional(),
    programId: z.string().uuid().optional(),
  }),
});
export const awardBadgeSchema = z.object({ userId: z.string().uuid(), badgeId: z.string().uuid() });
export const revokeCertificateSchema = z.object({ reason: z.string().trim().min(3).max(300) });

/* =====================================================================================
 * RESPONSE DTOs (camelCase JSON; the database uses snake_case)
 * ===================================================================================== */

export interface ApiErrorBody {
  error: { code: string; message: string; fields?: Record<string, string> };
}

export interface PageDto<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface UserDto {
  id: string;
  email: string;
  name: string;
  role: Role;
  status: UserStatus;
  emailVerified: boolean;
  handle: string | null;
  publicProfile: boolean;
  createdAt: string;
}

export interface SessionDto {
  user: UserDto | null;
  csrfToken: string | null;
}

export interface AuthResultDto extends SessionDto {
  user: UserDto;
}

export interface OutcomeDto {
  text: string;
  bloom: BloomLevel;
}

export interface StandardDto {
  name: string;
  note?: string;
  url?: string;
}

export interface LevelRefDto {
  id: string;
  level: LevelKey;
  title: string;
  moduleCount: number;
  lessonCount: number;
}

export interface ProgramSummaryDto {
  id: string;
  slug: string;
  title: string;
  tagline: string;
  summary: string;
  category: string;
  accent: string;
  icon: string;
  coverPath: string | null;
  status: ProgramStatus;
  priceCents: number;
  currency: string;
  estimatedHours: number | null;
  levels: LevelRefDto[];
  totals: { modules: number; lessons: number; minutes: number };
}

export interface LessonSummaryDto {
  id: string;
  slug: string;
  title: string;
  kind: LessonKind;
  summary: string;
  durationMin: number;
  isPreview: boolean;
  hasVideo: boolean;
  reviewStatus: 'draft' | 'reviewed';
}

export interface QuizInfoDto {
  id: string;
  title: string;
  kind: 'quiz' | 'exam';
  passPercent: number;
  maxAttempts: number;
  timeLimitMin: number | null;
  questionCount: number;
  attemptsUsed: number;
  bestScorePercent: number | null;
  passed: boolean;
}

export interface ModuleDto {
  id: string;
  slug: string;
  title: string;
  summary: string;
  objectives: OutcomeDto[];
  estimatedMinutes: number;
  standards: StandardDto[];
  lessons: LessonSummaryDto[];
  quiz: QuizInfoDto | null;
}

export interface LevelDto {
  id: string;
  level: LevelKey;
  title: string;
  summary: string;
  outcomes: OutcomeDto[];
  modules: ModuleDto[];
  exam: QuizInfoDto | null;
}

export interface CertificatePolicyDto {
  levelExamRequired: boolean;
  programExamRequired: boolean;
  capstoneRequired: boolean;
  validityYears: number;
  passPercent: number;
}

export interface ProgramDetailDto extends Omit<ProgramSummaryDto, 'levels'> {
  descriptionMd: string;
  prerequisites: string[];
  standards: StandardDto[];
  levels: LevelDto[];
  certificatePolicy: CertificatePolicyDto;
  enrollment: EnrollmentSummaryDto | null;
  publishedAt: string | null;
}

export interface EnrollmentSummaryDto {
  status: 'active' | 'completed' | 'revoked';
  source: EnrollmentSource;
  createdAt: string;
  completedAt: string | null;
}

export interface LessonResourceDto {
  id: string;
  label: string;
  url: string;
  kind: ResourceKind;
}

export interface ProjectSubmissionDto {
  id: string;
  url: string;
  notes: string;
  status: ProjectStatus;
  reviewNotes: string;
  submittedAt: string;
  reviewedAt: string | null;
}

export interface LessonNavDto {
  slug: string;
  title: string;
  kind: LessonKind;
}

export interface LessonDetailDto {
  id: string;
  slug: string;
  title: string;
  kind: LessonKind;
  summary: string;
  contentMd: string | null;
  locked: boolean;
  videoUrl: string | null;
  durationMin: number;
  reviewStatus: 'draft' | 'reviewed';
  resources: LessonResourceDto[];
  completed: boolean;
  completedAt: string | null;
  module: { slug: string; title: string; level: LevelKey };
  program: { slug: string; title: string; accent: string };
  quiz: QuizInfoDto | null;
  project: ProjectSubmissionDto | null;
  previous: LessonNavDto | null;
  next: LessonNavDto | null;
}

export interface QuizQuestionDto {
  id: string;
  kind: QuestionKind;
  promptMd: string;
  points: number;
  options: { id: string; label: string }[];
}

export interface QuizDto {
  id: string;
  title: string;
  kind: 'quiz' | 'exam';
  passPercent: number;
  maxAttempts: number;
  timeLimitMin: number | null;
  questions: QuizQuestionDto[];
  attemptsUsed: number;
  bestScorePercent: number | null;
  passed: boolean;
}

export interface AttemptQuestionResultDto {
  questionId: string;
  correct: boolean;
  points: number;
  earned: number;
  explanationMd: string;
  correctOptionIds: string[];
  selectedOptionIds: string[];
}

export interface AttemptResultDto {
  attemptId: string;
  score: number;
  maxScore: number;
  percent: number;
  passed: boolean;
  passPercent: number;
  attemptsUsed: number;
  attemptsLeft: number;
  questions: AttemptQuestionResultDto[];
  /** Badges awarded as a side effect of passing the assessment. */
  newBadges?: BadgeDto[];
}

export interface BadgeDto {
  id: string;
  slug: string;
  name: string;
  descriptionMd: string;
  criteriaMd: string;
  imageUrl: string;
  kind: BadgeKind;
  earnedAt: string | null;
}

export interface CertificateDto {
  id: string;
  serial: string;
  kind: CertificateKind;
  title: string;
  programSlug: string;
  level: LevelKey | null;
  issuedAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  verifyUrl: string;
  pdfUrl: string;
}

export interface LearningCourseDto {
  program: ProgramDetailDto;
  enrollment: EnrollmentSummaryDto;
  progress: { completedLessons: number; totalLessons: number; percent: number };
  certificate: CertificateDto | null;
}

export interface LearningDto {
  courses: LearningCourseDto[];
  badges: BadgeDto[];
  certificates: CertificateDto[];
}

export interface VerificationDto {
  status: 'valid' | 'expired' | 'revoked' | 'not_found';
  valid: boolean;
  serial: string;
  kind: CertificateKind | null;
  title: string | null;
  recipientName: string | null;
  issuedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  issuer: string;
  verifyUrl: string;
}

export interface IssuerDto {
  name: string;
  url: string;
  publicJwk: JsonWebKey & { kid: string; alg: string; use: string };
}

export interface InternshipRoleDto {
  id: string;
  slug: string;
  title: string;
  team: string;
  location: string;
  workType: WorkType;
  duration: string;
  stipend: string;
  descriptionMd: string;
  requirementsMd: string;
  status: 'draft' | 'open' | 'closed';
  program: { slug: string; title: string } | null;
}

export interface MetaDto {
  name: string;
  version: string;
  issuer: string;
  paymentsEnabled: boolean;
  mailEnabled: boolean;
  standards: string[];
  /** True when draft lessons are visible with a review banner. */
  contentBeta: boolean;
}

/* ------------------------------ admin DTOs ------------------------------ */

export interface AdminApplicationDto {
  id: string;
  role: { id: string; slug: string; title: string };
  user: { id: string; name: string; email: string } | null;
  name: string;
  email: string;
  phone: string;
  portfolioUrl: string;
  linkedinUrl: string;
  message: string;
  status: ApplicationStatus;
  adminNotes: string;
  archived: boolean;
  submittedAt: string;
  updatedAt: string;
}

export interface AdminUserDto extends UserDto {
  lastLoginAt: string | null;
  enrollments: number;
}

export interface AdminProgramDto {
  id: string;
  slug: string;
  title: string;
  tagline: string;
  summary: string;
  descriptionMd: string;
  category: string;
  accent: string;
  icon: string;
  coverPath: string | null;
  status: ProgramStatus;
  priceCents: number;
  currency: string;
  sortOrder: number;
  estimatedHours: number | null;
  prerequisites: string[];
  standards: StandardDto[];
  levels: AdminLevelDto[];
  createdAt: string;
  updatedAt: string;
}

export interface AdminLevelDto {
  id: string;
  level: LevelKey;
  title: string;
  summary: string;
  outcomes: OutcomeDto[];
  sortOrder: number;
  modules: AdminModuleDto[];
}

export interface AdminModuleDto {
  id: string;
  slug: string;
  title: string;
  summary: string;
  objectives: OutcomeDto[];
  estimatedMinutes: number;
  standards: StandardDto[];
  sortOrder: number;
  lessons: AdminLessonDto[];
  quiz: AdminQuizDto | null;
}

export interface AdminLessonDto {
  id: string;
  slug: string;
  title: string;
  kind: LessonKind;
  summary: string;
  contentMd: string;
  videoUrl: string | null;
  durationMin: number;
  isPreview: boolean;
  reviewStatus: 'draft' | 'reviewed';
  sortOrder: number;
  resources: LessonResourceDto[];
}

export interface AdminQuestionDto {
  id: string;
  kind: QuestionKind;
  promptMd: string;
  explanationMd: string;
  points: number;
  bloom: BloomLevel | null;
  difficulty: Difficulty | null;
  sortOrder: number;
  options: { id: string; label: string; correct: boolean }[];
}

export interface AdminQuizDto {
  id: string;
  title: string;
  kind: 'quiz' | 'exam';
  passPercent: number;
  maxAttempts: number;
  timeLimitMin: number | null;
  sortOrder: number;
  questions: AdminQuestionDto[];
}

export interface AdminStatsDto {
  users: { total: number; verified: number; newLast30Days: number };
  programs: { published: number; draft: number };
  enrollments: { total: number; completed: number };
  certificates: { issued: number; active: number };
  badges: { awarded: number };
  applications: { total: number; new: number };
  outbox: { pending: number; failed: number };
  recentSignups: { id: string; name: string; email: string; createdAt: string }[];
}

export interface AuditEntryDto {
  id: string;
  actor: { id: string; name: string } | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  data: Record<string, unknown>;
  createdAt: string;
}

export interface OutboxEntryDto {
  id: string;
  kind: string;
  recipient: string;
  subject: string;
  status: 'pending' | 'sent' | 'failed' | 'cancelled';
  attempts: number;
  lastError: string | null;
  createdAt: string;
  sentAt: string | null;
}
