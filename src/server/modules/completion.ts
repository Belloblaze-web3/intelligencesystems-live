import type { AppContext } from '../types';

/**
 * Single source of truth for "100% completion".
 *
 * A scope (module, level or program) is 100% complete only when every lesson in it is completed
 * AND every assessment attached to it (module quizzes, tests and level/professional exams) is
 * passed. Credentials (badges and certificates) are issued exclusively from this evaluation, so a
 * learner can never receive a credential before completing the course, its assessments, tests,
 * quizzes and exams.
 */
export interface CompletionScope {
  moduleId?: string;
  levelId?: string;
  programId?: string;
}

export interface CompletionStatus {
  lessons: { completed: number; total: number };
  /** Module quizzes and tests (kind 'quiz'). */
  quizzes: { passed: number; total: number };
  /** Level and professional exams (kind 'exam'). */
  exams: { passed: number; total: number };
  /** Weighted percent across lessons and every assessment (0-100). */
  percent: number;
  /** True only at 100%: all lessons completed and all assessments passed. */
  complete: boolean;
  /** Human-readable list of what is still missing (empty when complete). */
  remaining: string[];
}

interface ScopeSql {
  where: string;
  params: unknown[];
}

/** Builds a WHERE fragment that selects modules/levels belonging to the scope. */
function scopeSql(scope: CompletionScope, startParam: number): ScopeSql {
  if (scope.moduleId) return { where: 'm.id = $' + startParam, params: [scope.moduleId] };
  if (scope.levelId) return { where: 'm.level_id = $' + startParam, params: [scope.levelId] };
  if (scope.programId) return { where: 'lv.program_id = $' + startParam, params: [scope.programId] };
  throw new Error('completion scope required');
}

export async function completionStatus(
  ctx: AppContext,
  userId: string,
  scope: CompletionScope,
): Promise<CompletionStatus> {
  const { where, params } = scopeSql(scope, 2);
  const lessonRow = await ctx.db.one<{ total: string; completed: string }>(
    `SELECT count(l.id)::text AS total, count(p.lesson_id)::text AS completed
     FROM lessons l JOIN modules m ON m.id = l.module_id JOIN levels lv ON lv.id = m.level_id
     LEFT JOIN lesson_progress p ON p.lesson_id = l.id AND p.user_id = $1
     WHERE ${where}`,
    [userId, ...params],
  );
  // Assessments in scope: quizzes/tests attached to the modules, plus exams attached to a level of
  // the scope or (for programs) directly to the program.
  const assessmentSql = `SELECT q.id, q.kind,
      EXISTS (SELECT 1 FROM quiz_attempts a WHERE a.quiz_id = q.id AND a.user_id = $1 AND a.passed = true AND a.submitted_at IS NOT NULL) AS passed
    FROM quizzes q
    WHERE q.module_id IN (SELECT m.id FROM modules m JOIN levels lv ON lv.id = m.level_id WHERE ${where})
       ${scope.programId ? `OR q.program_id = $2 OR q.level_id IN (SELECT id FROM levels WHERE program_id = $2)` : ''}`;
  const assessments = await ctx.db.many<{ id: string; kind: 'quiz' | 'exam'; passed: boolean }>(
    assessmentSql,
    [userId, ...params],
  );
  const lessonsTotal = Number(lessonRow?.total ?? 0);
  const lessonsDone = Number(lessonRow?.completed ?? 0);
  const quizRows = assessments.filter((row) => row.kind === 'quiz');
  const examRows = assessments.filter((row) => row.kind === 'exam');
  const passedQuiz = quizRows.filter((row) => row.passed).length;
  const passedExam = examRows.filter((row) => row.passed).length;
  const total = lessonsTotal + quizRows.length + examRows.length;
  const done = lessonsDone + passedQuiz + passedExam;
  const remaining: string[] = [];
  if (lessonsTotal - lessonsDone > 0) {
    const left = lessonsTotal - lessonsDone;
    remaining.push(`${left} lesson${left === 1 ? '' : 's'} remaining`);
  }
  if (quizRows.length - passedQuiz > 0) {
    const left = quizRows.length - passedQuiz;
    remaining.push(left === 1 ? '1 quiz to pass' : `${left} quizzes to pass`);
  }
  if (examRows.length - passedExam > 0) {
    const left = examRows.length - passedExam;
    remaining.push(`${left} exam${left === 1 ? '' : 's'} to pass`);
  }
  return {
    lessons: { completed: lessonsDone, total: lessonsTotal },
    quizzes: { passed: passedQuiz, total: quizRows.length },
    exams: { passed: passedExam, total: examRows.length },
    percent: total ? Math.round((done / total) * 100) : 0,
    complete: total > 0 && done === total,
    remaining,
  };
}
