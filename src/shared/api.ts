import { z } from 'zod';
import type {
  ApplicationStatus,
  BadgeKind,
  BloomLevel,
  CertificateKind,
  CredentialTier,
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
import type { SelarProductKind } from './selar';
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
/** Legacy checkout bodies without `kind` are treated as program purchases. */
export const checkoutRequestSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('program'),
    programSlug: slugSchema,
    coupon: z.string().trim().max(60).optional(),
  }),
  z.object({ kind: z.literal('pro'), plan: z.enum(['pro_monthly', 'pro_annual']) }),
  z.object({
    kind: z.literal('cohort'),
    cohortSlug: slugSchema,
    coupon: z.string().trim().max(60).optional(),
  }),
]);
export const billingPortalSchema = z.object({
  returnPath: z
    .string()
    .trim()
    .max(120)
    .regex(/^\/(?!\/)/, 'Use a path inside the academy.')
    .default('/pro'),
});
export const refundOrderSchema = z.object({
  amountCents: z.number().int().min(1).max(100_000_000).optional(),
  reason: z.string().trim().min(3, 'Give a short reason.').max(300),
});

/* ------------------------------ USDT payments ------------------------------ */

export const usdtOrderSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('expert_certificate'), programSlug: slugSchema }),
  z.object({ kind: z.literal('internship_pack'), serial: z.string().trim().min(6).max(80) }),
]);
export const usdtSubmitSchema = z.object({
  txHash: z
    .string()
    .trim()
    .regex(/^[A-Fa-f0-9]{64}$/, 'Enter the 64-character transaction hash from your wallet.'),
});
export const usdtReviewSchema = z.object({
  note: z.string().trim().max(500).default(''),
  txHash: z
    .string()
    .trim()
    .regex(/^[A-Fa-f0-9]{64}$/)
    .optional(),
});

/* ------------------------------ staff MFA ------------------------------ */

export const mfaSetupSchema = z.object({ password: z.string().min(1).max(128) });
export const mfaVerifySchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit code.'),
});
export const mfaDisableSchema = z.object({
  password: z.string().min(1).max(128),
  code: z.string().trim().min(6).max(20),
});
export const mfaChallengeSchema = z.object({
  challengeToken: z.string().trim().min(20).max(300),
  code: z.string().trim().min(6).max(20),
  remember: z.boolean().optional(),
});

/* ------------------------------ partners ------------------------------ */

export const organizationCreateSchema = z.object({
  name: nameSchema,
  kind: z.enum(['employer', 'sponsor']).default('employer'),
  website: optionalUrlSchema,
  contactEmail: emailSchema,
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, 'Use a two-letter country code.')
    .optional(),
  descriptionMd: z.string().trim().max(4000).default(''),
  websiteHoneypot: z.string().max(200).optional(),
});
export const organizationUpdateSchema = z.object({
  name: nameSchema.optional(),
  website: optionalUrlSchema,
  contactEmail: emailSchema.optional(),
  descriptionMd: z.string().trim().max(4000).optional(),
});
export const orgMemberInviteSchema = z.object({
  email: emailSchema,
  role: z.enum(['admin', 'recruiter']).default('recruiter'),
});
export const orgMemberUpdateSchema = z.object({ role: z.enum(['admin', 'recruiter']) });
export const orgRoleUpsertSchema = z.object({
  slug: slugSchema.optional(),
  title: z.string().trim().min(3).max(160),
  location: z.string().trim().min(2).max(120).default('Remote'),
  workType: workTypeSchema.default('remote'),
  duration: z.string().trim().max(80).default(''),
  stipendCents: z.number().int().min(0).max(100_000_00).default(0),
  stipendCurrency: z.enum(['USD']).default('USD'),
  positions: z.number().int().min(1).max(50).default(1),
  descriptionMd: z.string().trim().min(20, 'Describe the role in at least 20 characters.').max(8000),
  requirementsMd: z.string().trim().max(8000).default(''),
  programSlug: slugSchema.optional(),
  mentorName: z.string().trim().max(120).default(''),
});
export const employerApplicationUpdateSchema = z.object({
  status: z.enum(['reviewing', 'shortlisted', 'offered', 'rejected']),
  notes: z.string().trim().max(2000).default(''),
  offerCents: z.number().int().min(0).max(100_000_00).optional(),
});
export const placementCreateSchema = z.object({
  applicationId: z.string().uuid(),
  startsOn: z.string().date().optional(),
  endsOn: z.string().date().optional(),
  mentorName: z.string().trim().max(120).default(''),
  feeCents: z.number().int().min(0).max(10_000_000).optional(),
});
export const placementCompleteSchema = z.object({
  hours: z.number().int().min(1).max(5000),
  mentorName: z.string().trim().min(2).max(120),
  endsOn: z.string().date().optional(),
  issueCredential: z.boolean().default(true),
});
export const invoiceCreateSchema = z.object({
  description: z.string().trim().min(3).max(300),
  amountCents: z.number().int().min(0).max(100_000_000),
  dueInDays: z.number().int().min(1).max(90).default(30),
  placementId: z.string().uuid().optional(),
});
export const apiKeyCreateSchema = z.object({
  name: z.string().trim().min(2).max(60).default('Verification key'),
});
export const verificationBatchSchema = z.object({
  serials: z.array(z.string().trim().min(6).max(80)).min(1).max(100),
});
export const adminOrganizationCreateSchema = z.object({
  name: nameSchema,
  kind: z.enum(['sponsor', 'employer', 'corporate']).default('sponsor'),
  contactEmail: emailSchema,
  website: optionalUrlSchema,
  descriptionMd: z.string().trim().max(4000).default(''),
  ownerEmail: emailSchema.optional(),
  notes: z.string().trim().max(2000).default(''),
});
export const adminInternshipRoleSchema = z.object({
  status: z.enum(['draft', 'open', 'closed']).optional(),
  organizationId: z.string().uuid().nullable().optional(),
  fundingType: z.enum(['sponsored', 'employer', 'unpaid']).optional(),
  stipendCents: z.number().int().min(0).max(100_000_00).optional(),
  positions: z.number().int().min(1).max(50).optional(),
  feeCents: z.number().int().min(0).max(10_000_000).optional(),
  mentorName: z.string().trim().max(120).optional(),
});
export const offerResponseSchema = z.object({ accept: z.boolean() });
export const organizationStatusSchema = z.object({
  status: z.enum(['approved', 'suspended', 'pending']),
  plan: z.enum(['free', 'posting', 'talent', 'corporate']).optional(),
  notes: z.string().trim().max(2000).optional(),
});

/* ------------------------------ cohorts ------------------------------ */

export const cohortUpsertSchema = z.object({
  slug: slugSchema.optional(),
  programSlug: slugSchema,
  title: z.string().trim().min(3).max(160),
  descriptionMd: z.string().trim().max(8000).default(''),
  mentorName: z.string().trim().max(120).default(''),
  startDate: z.string().date(),
  endDate: z.string().date(),
  seats: z.number().int().min(1).max(500),
  scholarshipSeats: z.number().int().min(0).max(500).default(0),
  priceCents: z.number().int().min(0).max(10_000_000).default(14900),
  status: z.enum(['draft', 'enrolling', 'running', 'completed', 'cancelled']).default('draft'),
  enrollmentCloseAt: z.string().datetime({ offset: true }).optional(),
});
export const cohortEnrollSchema = z.object({
  email: emailSchema.optional(),
  source: z.enum(['scholarship', 'grant', 'admin']).default('scholarship'),
});

/* ------------------------------ AI coach ------------------------------ */

export const coachMessageSchema = z.object({
  message: z.string().trim().min(2).max(1500),
  programSlug: slugSchema.optional(),
  lessonSlug: slugSchema.optional(),
});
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
  /** Optional explicit consent to share this application with the partner employer or sponsor. */
  shareWithEmployer: z.boolean().optional(),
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
  credentialTier: z.enum(['badge', 'certificate', 'associate', 'expert']).optional(),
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
  /** Staff override: mark the account's email as verified (for learners who cannot receive mail). */
  verifyEmail: z.boolean().optional(),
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
  credentialTier: CredentialTier;
  accent: string;
  icon: string;
  coverPath: string | null;
  status: ProgramStatus;
  priceCents: number;
  currency: string;
  estimatedHours: number | null;
  levels: LevelRefDto[];
  totals: { modules: number; lessons: number; minutes: number };
  /** Set when the program is sold through the Selar store; lessons unlock only after purchase. */
  selar?: { productSlug: string; priceKobo: number; selarUrl: string | null } | null;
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
  /** Set when the program is sold through the Selar store. */
  selar: SelarProgramAccessDto | null;
}

/* ------------------------------ Selar storefront ------------------------------ */

export interface SelarProgramAccessDto {
  productSlug: string;
  priceKobo: number;
  selarUrl: string;
  /** True when the signed-in learner has unlocked this program through Selar. */
  unlocked: boolean;
}

export interface SelarProductDto {
  id: string;
  slug: string;
  kind: SelarProductKind;
  title: string;
  tagline: string;
  descriptionMd: string;
  selarUrl: string;
  priceKobo: number;
  isActive: boolean;
  sortOrder: number;
  program: { slug: string; title: string; accent: string; icon: string; category: string } | null;
  estimatedHours: number | null;
  totals: { levels: number; modules: number; lessons: number };
  /** True when the signed-in learner has unlocked this product. */
  unlocked: boolean;
  /** Download link, only present once unlocked (course-guide PDF or external download). */
  downloadUrl: string | null;
  buyerCount: number;
}

export interface SelarProductDetailDto extends SelarProductDto {
  programDetail: ProgramDetailDto | null;
}

export interface SelarUnlockResultDto {
  unlocked: true;
  alreadyUnlocked: boolean;
  product: SelarProductDto;
  /** Download link for digital products; null for courses. */
  downloadUrl: string | null;
  /** Where the learner continues next (first lesson for courses). */
  continueUrl: string | null;
}

export interface AdminSelarProductDto extends SelarProductDto {
  downloadUrl: string | null;
  /** Private PDF in private/selar, served after unlock. */
  downloadFile: string | null;
  createdAt: string;
  updatedAt: string;
  buyerCount: number;
  redeemedCount: number;
  activeCodeCount: number;
}

export interface AdminSelarBuyerDto {
  id: string;
  email: string;
  orderReference: string | null;
  note: string;
  redeemedAt: string | null;
  redeemedUser: { id: string; name: string; email: string } | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface AdminSelarCodeDto {
  id: string;
  label: string;
  maxRedemptions: number;
  redemptions: number;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface AdminSelarOverviewDto {
  products: number;
  activeProducts: number;
  buyers: number;
  redeemed: number;
  accessCodes: number;
  revenueKobo: number;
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
  programSlug: string | null;
  level: LevelKey | null;
  issuedAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  verifyUrl: string;
  pdfUrl: string;
  /** Internship certificates only: true once the paid credential pack (certificate + letter) is unlocked. */
  letterAvailable?: boolean;
  recommendationUrl?: string | null;
}

export interface LearningCourseDto {
  program: ProgramDetailDto;
  enrollment: EnrollmentSummaryDto;
  progress: { completedLessons: number; totalLessons: number; percent: number };
  certificate: CertificateDto | null;
  /** Premium Expert Certificate, when the learner has bought it. */
  expertCertificate?: CertificateDto | null;
}

export interface LearningDto {
  courses: LearningCourseDto[];
  badges: BadgeDto[];
  certificates: CertificateDto[];
}

export type CredentialTrackKind = 'badge' | 'level' | 'associate' | 'completion' | 'expert-level' | 'expert';

/** One credential a course can award, with the learner's 100% completion progress toward it. */
export interface CredentialTrackDto {
  key: string;
  kind: CredentialTrackKind;
  label: string;
  title: string;
  scope: 'module' | 'level' | 'program';
  level: LevelKey | null;
  earned: boolean;
  earnedAt: string | null;
  serial: string | null;
  percent: number;
  lessons: { completed: number; total: number };
  quizzes: { passed: number; total: number };
  exams: { passed: number; total: number };
  /** What is still missing before the credential is issued (empty once complete). */
  remaining: string[];
  /** True when the learner reached 100% and can claim the certificate now. */
  actionable: boolean;
}

export interface CourseCredentialProgressDto {
  program: {
    slug: string;
    title: string;
    /** True when the signed-in learner is enrolled. */ enrolled: boolean;
  };
  percent: number;
  credentials: CredentialTrackDto[];
  earnedCount: number;
  totalCount: number;
}

export interface CredentialProgressDto {
  courses: CourseCredentialProgressDto[];
}

export interface VerificationDto {
  status: 'valid' | 'expired' | 'revoked' | 'not_found';
  valid: boolean;
  serial: string;
  kind: CertificateKind | null;
  title: string | null;
  recipientName: string | null;
  /** Present for internship-completion credentials. */
  organizationName?: string | null;
  hours?: number | null;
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
  /** Structured stipend in cents; 0 means "discussed during interview". Learners are never charged. */
  stipendCents: number;
  stipendCurrency: string;
  fundingType: 'sponsored' | 'employer' | 'unpaid';
  positions: number;
  mentorName: string;
  organization: { slug: string; name: string } | null;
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
  /** The Selar storefront is available. */
  selarStoreEnabled: boolean;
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
  mail: { driver: string; delivering: boolean };
  recentSignups: { id: string; name: string; email: string; createdAt: string }[];
  recentActivity: {
    id: string;
    action: string;
    actorName: string;
    entityType: string | null;
    createdAt: string;
  }[];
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
  /** Detail only: rendered message bodies and the first action link (e.g. email verification). */
  bodyText?: string;
  actionUrl?: string | null;
}

/* =====================================================================================
 * MONETIZATION v1 DTOs
 * ===================================================================================== */

export interface CheckoutResultDto {
  url: string;
}

export type UsdtPaymentKind = 'expert_certificate' | 'internship_pack';
export type UsdtPaymentStatus = 'pending' | 'submitted' | 'confirmed' | 'rejected' | 'expired';

export interface UsdtOptionDto {
  kind: UsdtPaymentKind;
  title: string;
  description: string;
  amountNgnKobo: number;
  usdtCents: number;
  /** True when the signed-in learner can buy this option now (e.g. the completion certificate is earned). */
  available: boolean;
  /** Why it is unavailable, if it is. */
  unavailableReason: string | null;
}

export interface UsdtConfigDto {
  enabled: boolean;
  network: string;
  walletAddress: string;
  rate: number;
  explorerTxUrl: string | null;
  options: UsdtOptionDto[];
}

export interface UsdtPaymentDto {
  id: string;
  kind: UsdtPaymentKind;
  title: string;
  status: UsdtPaymentStatus;
  amountNgnKobo: number;
  usdtCents: number;
  rate: number;
  network: string;
  walletAddress: string;
  txHash: string | null;
  note: string;
  certificateSerial: string | null;
  submittedAt: string | null;
  confirmedAt: string | null;
  createdAt: string;
}

export interface AdminUsdtPaymentDto extends UsdtPaymentDto {
  user: { id: string; name: string; email: string };
  confirmedBy: string | null;
}
export interface PlanStatusDto {
  code: 'pro_monthly' | 'pro_annual';
  name: string;
  amountCents: number;
  currency: 'USD';
  interval: 'month' | 'year';
  /** True when a Stripe Price ID is configured for this plan. */
  priceIdConfigured: boolean;
}
export interface BillingStatusDto {
  paymentsEnabled: boolean;
  taxEnabled: boolean;
  coachEnabled: boolean;
  portalAvailable: boolean;
  plans: PlanStatusDto[];
}
export interface EntitlementsDto {
  plan: 'free' | 'pro';
  pro: boolean;
  source: 'free' | 'subscription';
  status: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  coachMessagesPerDay: number;
  coachMessagesUsedToday: number;
  capstoneReviewDays: number;
  paymentsEnabled: boolean;
}
export interface SubscriptionDto {
  id: string;
  plan: 'pro_monthly' | 'pro_annual';
  status: string;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  createdAt: string;
}
export interface BillingOrderDto {
  id: string;
  kind: 'program' | 'cohort';
  description: string;
  amountCents: number;
  refundedCents: number;
  taxCents: number;
  discountCents: number;
  currency: string;
  status: string;
  receiptUrl: string | null;
  createdAt: string;
  paidAt: string | null;
}
export interface BillingOverviewDto {
  plan: 'free' | 'pro';
  subscription: SubscriptionDto | null;
  orders: BillingOrderDto[];
}

/* ------------------------------ employers and sponsors ------------------------------ */

export interface OrganizationSummaryDto {
  id: string;
  slug: string;
  name: string;
  kind: 'employer' | 'sponsor' | 'corporate';
  status: 'pending' | 'approved' | 'suspended';
  plan: 'free' | 'posting' | 'talent' | 'corporate';
  role: 'owner' | 'admin' | 'recruiter';
  openRoles: number;
  openApplications: number;
}
export interface OrgMemberDto {
  userId: string;
  name: string;
  email: string;
  role: 'owner' | 'admin' | 'recruiter';
  createdAt: string;
}
export interface OrgRoleDto {
  id: string;
  slug: string;
  title: string;
  location: string;
  workType: WorkType;
  status: 'draft' | 'open' | 'closed';
  fundingType: 'sponsored' | 'employer' | 'unpaid';
  positions: number;
  stipendCents: number;
  stipendCurrency: string;
  applicants: number;
  descriptionMd: string;
  requirementsMd: string;
  createdAt: string;
}
export interface OrganizationDetailDto {
  id: string;
  slug: string;
  name: string;
  kind: 'employer' | 'sponsor' | 'corporate';
  status: 'pending' | 'approved' | 'suspended';
  plan: 'free' | 'posting' | 'talent' | 'corporate';
  website: string;
  contactEmail: string;
  country: string | null;
  descriptionMd: string;
  ownerUserId: string | null;
  createdAt: string;
  myRole: 'owner' | 'admin' | 'recruiter' | null;
  members: OrgMemberDto[];
  roles: OrgRoleDto[];
  placements: PlacementDto[];
  invoices: B2bInvoiceDto[];
  /** Sponsor organisations see impact totals, not candidate personal data. */
  impact: {
    fundedRoles: number;
    stipendsCommittedCents: number;
    hires: number;
    completions: number;
    credentialsIssued: number;
  };
}
export interface EmployerApplicationDto {
  id: string;
  role: { id: string; slug: string; title: string };
  candidate: {
    name: string;
    email: string;
    phone: string;
    portfolioUrl: string;
    linkedinUrl: string;
    message: string;
  };
  status: ApplicationStatus;
  recruiterNotes: string;
  offerCents: number | null;
  sharedWithOrgAt: string | null;
  submittedAt: string;
  updatedAt: string;
}
export interface PlacementDto {
  id: string;
  applicationId: string;
  role: { id: string; slug: string; title: string };
  organizationId: string | null;
  candidate: { name: string; email: string } | null;
  status: 'active' | 'completed' | 'terminated';
  startsOn: string | null;
  endsOn: string | null;
  hours: number;
  mentorName: string;
  feeCents: number;
  feePaid: boolean;
  certificateSerial: string | null;
  createdAt: string;
  completedAt: string | null;
}
export interface B2bInvoiceDto {
  id: string;
  organizationId: string;
  description: string;
  amountCents: number;
  currency: string;
  status: 'draft' | 'open' | 'paid' | 'void' | 'uncollectible';
  hostedUrl: string | null;
  dueDate: string | null;
  paidAt: string | null;
  createdAt: string;
}
export interface ApiKeyDto {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}
export interface VerificationResultDto {
  serial: string;
  status: VerificationDto['status'];
  valid: boolean;
  kind: CertificateKind | null;
  title: string | null;
  issuedAt: string | null;
  expiresAt: string | null;
}
export interface AdminOrganizationDto extends OrganizationSummaryDto {
  contactEmail: string;
  country: string | null;
  createdAt: string;
  notes: string;
}

/* ------------------------------ cohorts ------------------------------ */

export interface CohortDto {
  id: string;
  slug: string;
  title: string;
  descriptionMd: string;
  mentorName: string;
  startDate: string;
  endDate: string;
  seats: number;
  seatsTaken: number;
  scholarshipSeats: number;
  scholarshipSeatsLeft: number;
  priceCents: number;
  currency: string;
  status: 'draft' | 'enrolling' | 'running' | 'completed' | 'cancelled';
  program: { slug: string; title: string; accent: string };
  myEnrollment: 'none' | 'active' | 'completed' | 'withdrawn';
}
export interface CohortEnrollmentDto {
  userId: string;
  name: string;
  email: string;
  source: string;
  status: string;
  createdAt: string;
}
export interface AdminCohortDto extends CohortDto {
  enrollments: CohortEnrollmentDto[];
}
export interface MyCohortDto {
  cohort: CohortDto;
  enrollment: { source: string; status: string; createdAt: string };
}

/* ------------------------------ admin billing and analytics ------------------------------ */

export interface AdminOrderDto extends BillingOrderDto {
  user: { id: string; name: string; email: string } | null;
  refundable: boolean;
  refunds: { id: string; amountCents: number; status: string; reason: string; createdAt: string }[];
}
export interface AdminRefundDto {
  id: string;
  orderId: string;
  amountCents: number;
  status: string;
  reason: string;
  createdAt: string;
  processedAt: string | null;
  user: { name: string; email: string } | null;
}
export interface RevenueDto {
  paymentsEnabled: boolean;
  currency: 'USD';
  grossCents: number;
  refundedCents: number;
  taxCents: number;
  netCents: number;
  paidOrders: number;
  activePro: number;
  proMrrCents: number;
  employerInvoicedCents: number;
  employerPaidCents: number;
  stipendsCommittedCents: number;
  scholarshipSeats: number;
  revenueByDay: { date: string; cents: number }[];
  revenueByKind: { kind: string; cents: number }[];
  recentOrders: AdminOrderDto[];
}
export interface StripeEventDto {
  id: string;
  type: string;
  processedAt: string | null;
  error: string | null;
  createdAt: string;
}
export interface FunnelDto {
  days: number;
  events: { name: string; count: number }[];
  daily: { date: string; counts: Record<string, number> }[];
  funnel: { step: string; users: number }[];
  signups: number;
}
export interface CoachReplyDto {
  reply: string;
  remainingToday: number;
}
export interface MfaStatusDto {
  enabled: boolean;
  enabledAt: string | null;
  requiredForStaff: boolean;
  recoveryCodesLeft: number;
}
export interface MfaSetupDto {
  secret: string;
  otpauthUrl: string;
  issuer: string;
  account: string;
}
export interface MfaChallengeResultDto {
  mfaRequired: true;
  challengeToken: string;
  expiresInSeconds: number;
}

/* ------------------------------ Selar storefront schemas ------------------------------ */

const accessCodeInput = z
  .string()
  .trim()
  .min(8, 'Enter a valid access code.')
  .max(40, 'Enter a valid access code.');

export const selarUnlockSchema = z
  .object({
    productSlug: slugSchema,
    email: emailSchema.optional(),
    code: accessCodeInput.optional(),
  })
  .refine((value) => Boolean(value.email || value.code), {
    message: 'Enter the e-mail you used on Selar or an access code.',
  });

export const selarProductCreateSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('course'),
    programId: z.uuid(),
    selarUrl: z.union([z.literal(''), httpsUrlSchema]),
    priceKobo: z.number().int().min(0).max(100_000_000),
  }),
  z.object({
    kind: z.literal('download'),
    slug: slugSchema,
    title: z.string().trim().min(3).max(160),
    tagline: z.string().trim().max(300).default(''),
    descriptionMd: z.string().trim().max(20_000).default(''),
    selarUrl: z.union([z.literal(''), httpsUrlSchema]),
    priceKobo: z.number().int().min(0).max(100_000_000),
    downloadUrl: z.union([z.literal(''), httpsUrlSchema]).optional(),
  }),
]);

export const selarProductUpdateSchema = z
  .object({
    title: z.string().trim().min(3).max(160),
    tagline: z.string().trim().max(300),
    descriptionMd: z.string().trim().max(20_000),
    selarUrl: z.union([z.literal(''), httpsUrlSchema]),
    priceKobo: z.number().int().min(0).max(100_000_000),
    downloadUrl: z.union([z.literal(''), httpsUrlSchema]).nullable(),
    isActive: z.boolean(),
    sortOrder: z.number().int().min(0).max(10_000),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, { message: 'Nothing to update.' });

export const selarBuyerImportSchema = z.object({
  csv: z.string().min(3, 'Paste at least one e-mail address.').max(2_000_000, 'Paste fewer rows at a time.'),
  note: z.string().trim().max(200).default(''),
});

export const selarBuyerAddSchema = z.object({
  email: emailSchema,
  orderReference: z.string().trim().max(120).optional(),
  note: z.string().trim().max(200).default(''),
});

export const selarCodeCreateSchema = z.object({
  count: z.number().int().min(1).max(500),
  label: z.string().trim().max(120).default(''),
  maxRedemptions: z.number().int().min(1).max(10_000).default(1),
  expiresAt: z.string().datetime({ offset: true }).optional(),
});
