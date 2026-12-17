import { z } from 'zod';
import { BADGE_KINDS, BADGE_RULE_TYPES, CREDENTIAL_TIERS, LEVELS, PROGRAM_STATUSES } from './constants';
import {
  bloomSchema,
  difficultySchema,
  hexColorSchema,
  lessonKindSchema,
  questionKindSchema,
  resourceKindSchema,
  slugSchema,
  standardsSchema,
} from './validation';

/** Resource attached to a lesson (guide, notebook, dataset, tool). */
export const contentResourceSchema = z.object({
  label: z.string().trim().min(2).max(160),
  url: z.string().trim().max(2048),
  kind: resourceKindSchema.default('link'),
});

export const contentLessonSchema = z.object({
  slug: slugSchema,
  kind: lessonKindSchema.default('concept'),
  title: z.string().trim().min(3).max(160),
  summary: z.string().trim().min(10).max(600),
  duration_min: z.number().int().min(1).max(240).default(20),
  video_url: z.string().trim().max(2048).optional(),
  is_preview: z.boolean().optional(),
  resources: z.array(contentResourceSchema).default([]),
  content_md: z.string().trim().min(80, 'Lesson content is too short.').max(60000),
  /** Only used for the learning-objectives block of the lesson; kept separate from markdown. */
  objectives: z.array(z.string().trim().min(3).max(400)).default([]),
});

const optionSchema = z.object({
  label: z.string().trim().min(1).max(400),
  correct: z.boolean().default(false),
});

export const contentQuestionSchema = z
  .object({
    kind: questionKindSchema.default('single_choice'),
    prompt_md: z.string().trim().min(10).max(4000),
    explanation_md: z.string().trim().max(4000).default(''),
    points: z.number().int().min(1).max(20).default(1),
    bloom: bloomSchema.optional(),
    difficulty: difficultySchema.optional(),
    options: z.array(optionSchema).min(2).max(8),
  })
  .superRefine((question, ctx) => {
    const correct = question.options.filter((option) => option.correct).length;
    if (question.kind === 'single_choice' && correct !== 1) {
      ctx.addIssue({
        code: 'custom',
        message: 'Single-choice questions need exactly one correct option.',
        path: ['options'],
      });
    }
    if (question.kind === 'multi_choice' && (correct < 2 || correct >= question.options.length)) {
      ctx.addIssue({
        code: 'custom',
        message: 'Multiple-choice questions need at least two correct and one incorrect option.',
        path: ['options'],
      });
    }
    if (question.kind === 'true_false') {
      if (question.options.length !== 2 || correct !== 1) {
        ctx.addIssue({
          code: 'custom',
          message: 'True/false questions need two options and one correct answer.',
          path: ['options'],
        });
      }
      const labels = question.options.map((option) => option.label.toLowerCase());
      if (!(labels.includes('true') && labels.includes('false'))) {
        ctx.addIssue({
          code: 'custom',
          message: 'True/false options must be "True" and "False".',
          path: ['options'],
        });
      }
    }
  });

export const contentQuizSchema = z.object({
  title: z.string().trim().min(3).max(200),
  kind: z.enum(['quiz', 'exam']).default('quiz'),
  pass_percent: z.number().int().min(1).max(100).default(70),
  max_attempts: z.number().int().min(1).max(20).default(3),
  time_limit_min: z.number().int().min(1).max(600).nullable().optional(),
  questions: z.array(contentQuestionSchema).min(3, 'A quiz needs at least 3 questions.').max(60),
});

export const contentModuleSchema = z.object({
  slug: slugSchema,
  title: z.string().trim().min(3).max(200),
  summary: z.string().trim().min(10).max(600),
  objectives: z.array(z.string().trim().min(3).max(400)).min(1).max(10),
  estimated_minutes: z.number().int().min(15).max(1200).default(90),
  standards: standardsSchema.default([]),
  lessons: z.array(contentLessonSchema).min(1).max(12),
  quiz: contentQuizSchema.optional(),
});

export const contentLevelSchema = z.object({
  level: z.enum(LEVELS),
  title: z.string().trim().min(3).max(80),
  summary: z.string().trim().min(10).max(600),
  outcomes: z
    .array(z.object({ text: z.string().trim().min(3).max(400), bloom: bloomSchema }))
    .min(2)
    .max(8),
  modules: z.array(contentModuleSchema).min(1).max(10),
  /** Optional level exam (required to issue the level certificate when present). */
  exam: contentQuizSchema.optional(),
});

export const contentBadgeSchema = z.object({
  slug: slugSchema,
  name: z.string().trim().min(3).max(120),
  description_md: z.string().trim().max(2000).default(''),
  criteria_md: z.string().trim().min(10).max(2000),
  kind: z.enum(BADGE_KINDS).default('skill'),
  image_url: z.string().trim().max(2048).default(''),
  rule: z.object({
    type: z.enum(BADGE_RULE_TYPES),
    lesson_slug: z.string().optional(),
    module_slug: z.string().optional(),
    level: z.enum(LEVELS).optional(),
  }),
});

export const contentProgramSchema = z.object({
  slug: slugSchema,
  title: z.string().trim().min(3).max(160),
  category: z.string().trim().min(2).max(60),
  /** Credential track shown on the program card (badge, certificate, associate, expert). */
  credential_tier: z.enum(CREDENTIAL_TIERS).default('certificate'),
  accent: hexColorSchema.default('#8e7dff'),
  icon: z.string().trim().min(1).max(4).default('IS'),
  tagline: z.string().trim().min(3).max(200),
  summary: z.string().trim().min(20).max(800),
  description_md: z.string().trim().min(40).max(20000),
  prerequisites: z.array(z.string().trim().min(3).max(300)).max(10).default([]),
  standards: standardsSchema.default([]),
  estimated_hours: z.number().min(1).max(2000).optional(),
  levels: z
    .array(contentLevelSchema)
    .length(3, 'Every program needs exactly three levels: beginner, intermediate, expert.'),
  badges: z.array(contentBadgeSchema).max(12).default([]),
  status: z.enum(PROGRAM_STATUSES).default('published'),
});

export type ContentProgram = z.infer<typeof contentProgramSchema>;
export type ContentLevel = z.infer<typeof contentLevelSchema>;
export type ContentModule = z.infer<typeof contentModuleSchema>;
export type ContentLesson = z.infer<typeof contentLessonSchema>;
export type ContentQuiz = z.infer<typeof contentQuizSchema>;
export type ContentQuestion = z.infer<typeof contentQuestionSchema>;
export type ContentBadge = z.infer<typeof contentBadgeSchema>;

/** Program-level check: levels must be beginner, intermediate, expert in that order and unique. */
export function validateProgramContent(program: ContentProgram): string[] {
  const problems: string[] = [];
  const seenLevels = new Set<string>();
  const seenModuleSlugs = new Set<string>();
  program.levels.forEach((level, index) => {
    if (seenLevels.has(level.level)) problems.push(`Duplicate level "${level.level}".`);
    seenLevels.add(level.level);
    if (level.level !== LEVELS[index]) problems.push(`Level ${index + 1} must be "${LEVELS[index]}".`);
    const moduleSlugs = new Set<string>();
    for (const module of level.modules) {
      if (moduleSlugs.has(module.slug))
        problems.push(`Duplicate module slug "${module.slug}" in ${level.level}.`);
      moduleSlugs.add(module.slug);
      // Module slugs must be unique across levels too: they form certified-badge identifiers.
      if (seenModuleSlugs.has(module.slug))
        problems.push(
          `Module slug "${module.slug}" is repeated across levels; it must be unique in the program.`,
        );
      seenModuleSlugs.add(module.slug);
      const lessonSlugs = new Set<string>();
      for (const lesson of module.lessons) {
        if (lessonSlugs.has(lesson.slug))
          problems.push(`Duplicate lesson slug "${lesson.slug}" in ${module.slug}.`);
        lessonSlugs.add(lesson.slug);
      }
    }
  });
  return problems;
}
