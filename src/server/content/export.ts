import type { Database } from '../db/pool';
import type { ContentProgram, ContentLevel, ContentModule, ContentLesson, ContentQuiz, ContentQuestion } from '../../shared/content';
import type { BloomLevel } from '../../shared/constants';

interface LessonRow { id: string; module_id: string; slug: string; title: string; kind: string; summary: string; content_md: string; video_url: string | null; duration_min: number; is_preview: boolean; sort_order: number }
interface ModuleRow { id: string; level_id: string; slug: string; title: string; summary: string; objectives: { text: string; bloom: BloomLevel }[]; estimated_minutes: number; standards: { name: string; note?: string; url?: string }[]; sort_order: number }
interface LevelRow { id: string; level: 'beginner' | 'intermediate' | 'expert'; title: string; summary: string; outcomes: { text: string; bloom: BloomLevel }[]; sort_order: number }
interface QuizRow { id: string; module_id: string | null; level_id: string | null; program_id: string | null; title: string; kind: 'quiz' | 'exam'; pass_percent: number; max_attempts: number; time_limit_min: number | null }

async function loadQuiz(db: Database, quiz: QuizRow): Promise<ContentQuiz> {
  const questions = await db.many<{ id: string; kind: string; prompt_md: string; explanation_md: string; points: number; bloom: BloomLevel | null; difficulty: 'easy' | 'medium' | 'hard' | null }>('SELECT id, kind, prompt_md, explanation_md, points, bloom, difficulty FROM questions WHERE quiz_id = $1 ORDER BY sort_order', [quiz.id]);
  const options = questions.length ? await db.many<{ question_id: string; label: string; is_correct: boolean }>('SELECT question_id, label, is_correct FROM question_options WHERE question_id = ANY($1::uuid[]) ORDER BY sort_order', [questions.map((question) => question.id)]) : [];
  const mapped: ContentQuestion[] = questions.map((question) => ({
    kind: question.kind as ContentQuestion['kind'],
    prompt_md: question.prompt_md,
    explanation_md: question.explanation_md,
    points: question.points,
    bloom: question.bloom ?? undefined,
    difficulty: question.difficulty ?? undefined,
    options: options.filter((option) => option.question_id === question.id).map((option) => ({ label: option.label, correct: option.is_correct })),
  }));
  return { title: quiz.title, kind: quiz.kind, pass_percent: quiz.pass_percent, max_attempts: quiz.max_attempts, time_limit_min: quiz.time_limit_min, questions: mapped };
}

/** Reconstructs the YAML-importable content tree for a program (used by export scripts and the admin editor). */
export async function exportProgramContent(db: Database, programId: string): Promise<ContentProgram> {
  const program = await db.one<{ slug: string; title: string; category: string; accent: string; icon: string; tagline: string; summary: string; description_md: string; prerequisites: string[]; standards: { name: string; note?: string; url?: string }[]; estimated_hours: string | number | null; credential_tier: ContentProgram['credential_tier']; status: 'draft' | 'review' | 'published' | 'archived' }>('SELECT * FROM programs WHERE id = $1', [programId]);
  if (!program) throw new Error('Program not found.');
  const levels = await db.many<LevelRow>('SELECT * FROM levels WHERE program_id = $1 ORDER BY sort_order, level', [programId]);
  const modules = await db.many<ModuleRow>('SELECT * FROM modules WHERE level_id = ANY($1::uuid[]) ORDER BY sort_order, title', [levels.map((level) => level.id)]);
  const lessons = await db.many<LessonRow>('SELECT * FROM lessons WHERE module_id = ANY($1::uuid[]) ORDER BY sort_order, title', [modules.map((module) => module.id)]);
  const resources = await db.many<{ lesson_id: string; label: string; url: string; kind: ContentLesson['resources'][number]['kind'] }>('SELECT lesson_id, label, url, kind FROM lesson_resources WHERE lesson_id = ANY($1::uuid[]) ORDER BY sort_order', [lessons.map((lesson) => lesson.id)]);
  const quizzes = await db.many<QuizRow>('SELECT id, module_id, level_id, program_id, title, kind, pass_percent, max_attempts, time_limit_min FROM quizzes WHERE program_id = $1 OR level_id = ANY($2::uuid[]) OR module_id = ANY($3::uuid[])', [programId, levels.map((level) => level.id), modules.map((module) => module.id)]);
  const quizByModule = new Map(quizzes.filter((quiz) => quiz.module_id).map((quiz) => [quiz.module_id!, quiz]));
  const quizByLevel = new Map(quizzes.filter((quiz) => quiz.level_id).map((quiz) => [quiz.level_id!, quiz]));

  const contentLevels: ContentLevel[] = [];
  for (const level of levels) {
    const levelModules: ContentModule[] = [];
    for (const module of modules.filter((item) => item.level_id === level.id)) {
      const quiz = quizByModule.get(module.id);
      const moduleLessons: ContentLesson[] = lessons
        .filter((lesson) => lesson.module_id === module.id)
        .map((lesson) => ({
          slug: lesson.slug,
          kind: lesson.kind as ContentLesson['kind'],
          title: lesson.title,
          summary: lesson.summary,
          duration_min: lesson.duration_min,
          ...(lesson.video_url ? { video_url: lesson.video_url } : {}),
          is_preview: lesson.is_preview,
          resources: resources.filter((resource) => resource.lesson_id === lesson.id).map(({ label, url, kind }) => ({ label, url, kind })),
          content_md: lesson.content_md,
          objectives: [],
        }));
      levelModules.push({ slug: module.slug, title: module.title, summary: module.summary, objectives: (module.objectives ?? []).map((objective) => objective.text), estimated_minutes: module.estimated_minutes, standards: module.standards ?? [], lessons: moduleLessons, ...(quiz ? { quiz: await loadQuiz(db, quiz) } : {}) });
    }
    const exam = quizByLevel.get(level.id);
    contentLevels.push({ level: level.level, title: level.title, summary: level.summary, outcomes: level.outcomes ?? [], modules: levelModules, ...(exam ? { exam: await loadQuiz(db, exam) } : {}) });
  }
  return {
    slug: program.slug,
    title: program.title,
    category: program.category,
    credential_tier: program.credential_tier ?? 'certificate',
    accent: program.accent,
    icon: program.icon,
    tagline: program.tagline,
    summary: program.summary,
    description_md: program.description_md,
    prerequisites: program.prerequisites ?? [],
    standards: program.standards ?? [],
    estimated_hours: program.estimated_hours === null ? undefined : Number(program.estimated_hours),
    levels: contentLevels,
    badges: [],
    status: program.status,
  };
}
