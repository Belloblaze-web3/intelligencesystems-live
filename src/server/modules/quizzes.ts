import type { FastifyInstance } from 'fastify';
import {
  quizAttemptSchema,
  type AttemptQuestionResultDto,
  type AttemptResultDto,
  type QuizDto,
} from '../../shared/api';
import { auditFromRequest, recordStatement } from '../audit';
import { EVENTS, recordEvent } from '../lib/analytics';
import { badRequest, forbidden, notFound } from '../lib/errors';
import { requireVerified } from '../security/sessions';
import { evaluateBadges } from './badges';
import { quizStatsForUser } from './catalog';

interface QuizWithProgram {
  id: string;
  title: string;
  kind: 'quiz' | 'exam';
  pass_percent: number;
  max_attempts: number;
  time_limit_min: number | null;
  program_id: string;
  program_title: string;
}

async function loadQuiz(app: FastifyInstance, quizId: string): Promise<QuizWithProgram | null> {
  return app.ctx.db.one<QuizWithProgram>(
    `SELECT q.id, q.title, q.kind, q.pass_percent, q.max_attempts, q.time_limit_min,
            COALESCE(q.program_id, lv.program_id, lv2.program_id) AS program_id, p.title AS program_title
     FROM quizzes q
     LEFT JOIN levels lv ON lv.id = q.level_id
     LEFT JOIN modules m ON m.id = q.module_id
     LEFT JOIN levels lv2 ON lv2.id = m.level_id
     LEFT JOIN programs p ON p.id = COALESCE(q.program_id, lv.program_id, lv2.program_id)
     WHERE q.id = $1`,
    [quizId],
  );
}

async function requireQuizAccess(app: FastifyInstance, userId: string, quiz: QuizWithProgram): Promise<void> {
  const enrolled = await app.ctx.db.one(
    "SELECT 1 FROM enrollments WHERE user_id = $1 AND program_id = $2 AND status <> 'revoked'",
    [userId, quiz.program_id],
  );
  if (!enrolled) throw forbidden('Enrol in this program to take its assessments.');
}

export async function quizRoutes(app: FastifyInstance): Promise<void> {
  const { db } = app.ctx;

  app.get('/quizzes/:id', async (req): Promise<QuizDto> => {
    const user = await requireVerified(req);
    const { id } = req.params as { id: string };
    const quiz = await loadQuiz(app, id);
    if (!quiz) throw notFound('Assessment not found.');
    await requireQuizAccess(app, user.id, quiz);
    const questions = await db.many<{
      id: string;
      kind: QuizDto['questions'][number]['kind'];
      prompt_md: string;
      points: number;
    }>('SELECT id, kind, prompt_md, points FROM questions WHERE quiz_id = $1 ORDER BY sort_order', [id]);
    const options = questions.length
      ? await db.many<{ id: string; question_id: string; label: string }>(
          'SELECT id, question_id, label FROM question_options WHERE question_id = ANY($1::uuid[]) ORDER BY sort_order',
          [questions.map((question) => question.id)],
        )
      : [];
    const stats = (await quizStatsForUser(db, user.id, [quiz.id])).get(quiz.id);
    return {
      id: quiz.id,
      title: quiz.title,
      kind: quiz.kind,
      passPercent: quiz.pass_percent,
      maxAttempts: quiz.max_attempts,
      timeLimitMin: quiz.time_limit_min,
      attemptsUsed: stats?.attempts ?? 0,
      bestScorePercent: stats?.bestPercent ?? null,
      passed: stats?.passed ?? false,
      questions: questions.map((question) => ({
        id: question.id,
        kind: question.kind,
        promptMd: question.prompt_md,
        points: question.points,
        options: options
          .filter((option) => option.question_id === question.id)
          .map((option) => ({ id: option.id, label: option.label })),
      })),
    };
  });

  app.post('/quizzes/:id/attempts', async (req, reply): Promise<AttemptResultDto> => {
    const user = await requireVerified(req);
    const input = quizAttemptSchema.parse(req.body ?? {});
    const { id } = req.params as { id: string };
    const quiz = await loadQuiz(app, id);
    if (!quiz) throw notFound('Assessment not found.');
    await requireQuizAccess(app, user.id, quiz);
    const used = await db.count(
      'SELECT count(*) FROM quiz_attempts WHERE user_id = $1 AND quiz_id = $2 AND submitted_at IS NOT NULL',
      [user.id, quiz.id],
    );
    if (used >= quiz.max_attempts)
      throw badRequest(`You have used all ${quiz.max_attempts} attempts for this assessment.`);

    const questions = await db.many<{ id: string; kind: string; explanation_md: string; points: number }>(
      'SELECT id, kind, explanation_md, points FROM questions WHERE quiz_id = $1 ORDER BY sort_order',
      [quiz.id],
    );
    if (!questions.length) throw badRequest('This assessment has no questions yet.');
    const options = await db.many<{ id: string; question_id: string; is_correct: boolean }>(
      'SELECT id, question_id, is_correct FROM question_options WHERE question_id = ANY($1::uuid[])',
      [questions.map((question) => question.id)],
    );
    const results: AttemptQuestionResultDto[] = [];
    let score = 0;
    let maxScore = 0;
    for (const question of questions) {
      maxScore += question.points;
      const ownOptions = options.filter((option) => option.question_id === question.id);
      const validIds = new Set(ownOptions.map((option) => option.id));
      const selected = [...new Set(input.answers[question.id] ?? [])]
        .filter((optionId) => validIds.has(optionId))
        .sort();
      const correctIds = ownOptions
        .filter((option) => option.is_correct)
        .map((option) => option.id)
        .sort();
      const correct =
        selected.length === correctIds.length &&
        selected.every((optionId, index) => optionId === correctIds[index]);
      const earned = correct ? question.points : 0;
      score += earned;
      results.push({
        questionId: question.id,
        correct,
        points: question.points,
        earned,
        explanationMd: question.explanation_md,
        correctOptionIds: correctIds,
        selectedOptionIds: selected,
      });
    }
    const percent = Math.round((score / maxScore) * 100);
    const passed = percent >= quiz.pass_percent;
    const attemptNo = used + 1;
    const attempt = await db.one<{ id: string }>(
      'INSERT INTO quiz_attempts (quiz_id, user_id, attempt_no, answers, score, max_score, passed, submitted_at) VALUES ($1,$2,$3,$4,$5,$6,$7, now()) RETURNING id',
      [quiz.id, user.id, attemptNo, JSON.stringify(input.answers), score, maxScore, passed],
    );
    void recordStatement(db, {
      userId: user.id,
      verb: passed ? 'passed' : 'completed',
      objectId: `urn:isa:quiz:${quiz.id}`,
      objectName: quiz.title,
      result: { score, max: maxScore, scaled: percent / 100, success: passed, completion: true },
    });
    await auditFromRequest(db, req, 'learning.quiz_attempt', 'quiz', quiz.id, { score, maxScore, passed });
    if (passed) recordEvent(db, EVENTS.quizPassed, { userId: user.id });
    const badges = await evaluateBadges(app.ctx, user);
    reply.code(201);
    return {
      attemptId: attempt!.id,
      score,
      maxScore,
      percent,
      passed,
      passPercent: quiz.pass_percent,
      attemptsUsed: attemptNo,
      attemptsLeft: Math.max(0, quiz.max_attempts - attemptNo),
      questions: results,
      ...(badges.length ? { newBadges: badges } : {}),
    } as AttemptResultDto;
  });
}
