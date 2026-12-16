/** Shared constants used by the API and the web client. Keep in sync with migrations/001_init.sql. */

export const APP_NAME = 'Intelligence Systems Academy';
export const ISSUER_NAME = 'Intelligence Systems Academy';
export const API_PREFIX = '/api/v1';
export const APP_VERSION = '2.0.0';

export const ROLES = ['learner', 'instructor', 'admin', 'owner'] as const;
export type Role = (typeof ROLES)[number];
export const STAFF_ROLES: readonly Role[] = ['instructor', 'admin', 'owner'];
export const ADMIN_ROLES: readonly Role[] = ['admin', 'owner'];

export const USER_STATUSES = ['active', 'suspended', 'deleted'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const LEVELS = ['beginner', 'intermediate', 'expert'] as const;
export type LevelKey = (typeof LEVELS)[number];
export const LEVEL_LABELS: Record<LevelKey, string> = {
  beginner: 'Beginner',
  intermediate: 'Intermediate',
  expert: 'Expert',
};

export const CREDENTIAL_TIERS = ['badge', 'certificate', 'associate', 'expert'] as const;
export type CredentialTier = (typeof CREDENTIAL_TIERS)[number];
export const CREDENTIAL_TIER_LABELS: Record<CredentialTier, string> = {
  badge: 'Skill badges',
  certificate: 'Certificate of completion',
  associate: 'Associate certificate',
  expert: 'Expert certificate',
};

export const PROGRAM_STATUSES = ['draft', 'review', 'published', 'archived'] as const;
export type ProgramStatus = (typeof PROGRAM_STATUSES)[number];

export const LESSON_KINDS = ['concept', 'lab', 'assessment', 'project', 'reading'] as const;
export type LessonKind = (typeof LESSON_KINDS)[number];
export const LESSON_KIND_LABELS: Record<LessonKind, string> = {
  concept: 'Concept',
  lab: 'Hands-on lab',
  assessment: 'Assessment',
  project: 'Project',
  reading: 'Reading',
};

export const RESOURCE_KINDS = ['pdf', 'notebook', 'link', 'video', 'dataset', 'tool', 'code'] as const;
export type ResourceKind = (typeof RESOURCE_KINDS)[number];

export const QUESTION_KINDS = ['single_choice', 'multi_choice', 'true_false'] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

export const BLOOM_LEVELS = ['remember', 'understand', 'apply', 'analyze', 'evaluate', 'create'] as const;
export type BloomLevel = (typeof BLOOM_LEVELS)[number];

export const DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export const APPLICATION_STATUSES = [
  'new',
  'reviewing',
  'shortlisted',
  'offered',
  'accepted',
  'hired',
  'completed',
  'rejected',
  'declined',
  'withdrawn',
] as const;
/** Statuses an employer recruiter may set (hiring and completion are confirmed by academy staff). */
export const EMPLOYER_APPLICATION_STATUSES = ['reviewing', 'shortlisted', 'offered', 'rejected'] as const;
export const APPLICATION_STATUS_LABELS: Record<ApplicationStatus, string> = {
  new: 'New',
  reviewing: 'In review',
  shortlisted: 'Shortlisted',
  offered: 'Offer sent',
  accepted: 'Offer accepted',
  hired: 'Hired',
  completed: 'Completed',
  rejected: 'Not selected',
  declined: 'Declined',
  withdrawn: 'Withdrawn',
};
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const WORK_TYPES = ['remote', 'hybrid', 'onsite'] as const;
export type WorkType = (typeof WORK_TYPES)[number];

export const ENROLLMENT_SOURCES = ['free', 'purchase', 'grant', 'admin', 'selar'] as const;
export type EnrollmentSource = (typeof ENROLLMENT_SOURCES)[number];

export const BADGE_KINDS = ['module', 'skill', 'level', 'program', 'special'] as const;
export type BadgeKind = (typeof BADGE_KINDS)[number];

export const BADGE_RULE_TYPES = [
  'lesson_complete',
  'module_complete',
  'quiz_pass',
  'project_approved',
  'level_complete',
  'program_complete',
  'manual',
] as const;
export type BadgeRuleType = (typeof BADGE_RULE_TYPES)[number];

export const CERTIFICATE_KINDS = ['level', 'program', 'internship', 'associate', 'expert'] as const;
export type CertificateKind = (typeof CERTIFICATE_KINDS)[number];
export const CERTIFICATE_KIND_LABELS: Record<CertificateKind, string> = {
  level: 'Beginner certificate',
  associate: 'Associate certificate',
  program: 'Certificate of completion',
  expert: 'Expert certificate',
  internship: 'Internship completion certificate',
};
/** Credentials are valid for two years, then must be renewed (ISO/IEC 17024-aligned practice). */
export const CERTIFICATE_VALIDITY_YEARS = 2;

export const PROJECT_STATUSES = ['submitted', 'approved', 'revision_requested'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const XAPI_VERBS = {
  completed: 'http://adlnet.gov/expapi/verbs/completed',
  passed: 'http://adlnet.gov/expapi/verbs/passed',
  experienced: 'http://adlnet.gov/expapi/verbs/experienced',
  achieved: 'http://adlnet.gov/expapi/verbs/achieved',
} as const;

export const CONSENT_KINDS = ['terms', 'privacy', 'marketing', 'recruitment_share'] as const;
export type ConsentKind = (typeof CONSENT_KINDS)[number];
export const LEGAL_VERSIONS = { terms: '2026-12-15', privacy: '2026-12-15', refunds: '2026-12-15' } as const;

export const PAGINATION = { defaultPageSize: 20, maxPageSize: 100 } as const;

export const PROGRAM_CATEGORIES = [
  'Foundations',
  'Data & AI',
  'Software Engineering',
  'Cloud & Security',
  'Business & Growth',
  'Web3',
] as const;

export const STANDARDS_FRAMEWORKS = [
  'ISO 21001:2018 principles (learner-centred management; academy is not ISO-certified)',
  'ISO/IEC 17024 principles (certification practice; academy is not accredited)',
  'WCAG 2.2 Level AA (accessibility target)',
  'Open Badges 3.0-shaped JSON-LD credentials, JWS-signed',
  'Experience API (xAPI) 1.0.3 statements',
  'ACM Computing Curricula 2023 (curriculum mapping)',
  "Bloom's revised taxonomy (learning objectives)",
  'Universal Design for Learning (UDL) principles',
  'GDPR principles (data protection, consent, export and deletion)',
  'ISO/IEC 27001-aligned security practices (not certified)',
] as const;
