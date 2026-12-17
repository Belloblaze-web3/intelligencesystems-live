import type { BadgeDto } from '../src/shared/api';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { importJWK, compactVerify } from 'jose';
import {
  api,
  completeAll,
  passAllQuizzes,
  correctAnswers,
  createStaff,
  enroll,
  examIdForLevel,
  lessonIds,
  programDetail,
  register,
  registerVerified,
  seedSampleProgram,
  setupHarness,
  teardownHarness,
  type Authed,
  type Harness,
} from './helpers';
import type {
  AttemptResultDto,
  CertificateDto,
  CredentialProgressDto,
  LessonDetailDto,
  QuizDto,
  VerificationDto,
} from '../src/shared/api';

let h: Harness;
let programId: string = '';
beforeAll(async () => {
  h = await setupHarness();
  const result = await seedSampleProgram(h);
  programId = result.programId;
});
afterAll(async () => teardownHarness(h));

describe('catalog', () => {
  it('exposes meta, issuer and the program list', async () => {
    const meta = await api(h, null, 'GET', '/api/v1/meta');
    expect(meta.statusCode).toBe(200);
    expect((meta.json() as { standards: string[] }).standards.length).toBeGreaterThan(5);
    const issuer = await api(h, null, 'GET', '/api/v1/credentials/issuer');
    expect(
      (issuer.json() as { publicJwk: { kty: string; crv: string; d?: string } }).publicJwk,
    ).toMatchObject({ kty: 'OKP', crv: 'Ed25519' });
    expect((issuer.json() as { publicJwk: { d?: string } }).publicJwk.d).toBeUndefined();
    const list = await api(h, null, 'GET', '/api/v1/programs');
    const items = (list.json() as { items: { slug: string; totals: { lessons: number } }[] }).items;
    expect(items.map((item) => item.slug)).toContain('sample-program');
    expect(items[0]!.totals.lessons).toBe(7);
    const filtered = await api(h, null, 'GET', '/api/v1/programs?category=Data%20%26%20AI');
    expect((filtered.json() as { items: unknown[] }).items).toHaveLength(1);
    expect((await api(h, null, 'GET', '/api/v1/programs?q=nothing-matches')).json()).toEqual({ items: [] });
  });

  it('returns program detail with three levels and quiz info', async () => {
    const detail = await programDetail(h, null);
    expect(detail.levels).toHaveLength(3);
    expect(detail.levels.map((level) => level.level)).toEqual(['beginner', 'intermediate', 'expert']);
    expect(detail.levels[0]!.modules[0]!.quiz?.questionCount).toBe(3);
    expect(detail.levels[0]!.exam).not.toBeNull();
    expect(detail.certificatePolicy.validityYears).toBe(2);
    expect(detail.enrollment).toBeNull();
    expect(detail.standards.length).toBeGreaterThan(0);
  });

  it('hides draft programs from the public but shows them to staff', async () => {
    const { importProgram } = await import('../src/server/content/import');
    const { parse } = await import('yaml');
    const { readFileSync } = await import('node:fs');
    const content = parse(readFileSync('tests/fixtures/program.yaml', 'utf8'));
    await importProgram(
      h.db,
      { ...content, slug: 'hidden-program', title: 'Hidden Program' },
      { status: 'draft' },
    );
    expect((await api(h, null, 'GET', '/api/v1/programs/hidden-program')).statusCode).toBe(404);
    const staff = await createStaff(h, 'instructor');
    expect((await api(h, staff, 'GET', '/api/v1/programs/hidden-program')).statusCode).toBe(200);
  });

  it('counts totals per program, not across the whole catalog', async () => {
    const { importProgram } = await import('../src/server/content/import');
    const { parse } = await import('yaml');
    const { readFileSync } = await import('node:fs');
    const content = parse(readFileSync('tests/fixtures/program.yaml', 'utf8'));
    await importProgram(
      h.db,
      { ...content, slug: 'second-program', title: 'Second Program' },
      {
        status: 'published',
      },
    );
    const list = await api(h, null, 'GET', '/api/v1/programs');
    const items = (
      list.json() as {
        items: {
          slug: string;
          totals: { modules: number; lessons: number };
          levels: { lessonCount: number; moduleCount: number }[];
        }[];
      }
    ).items;
    const second = items.find((item) => item.slug === 'second-program');
    expect(second).toBeDefined();
    expect(second!.totals.lessons).toBe(7);
    expect(second!.totals.modules).toBe(3);
    for (const item of items) {
      expect(item.totals.lessons).toBe(item.levels.reduce((sum, level) => sum + level.lessonCount, 0));
      expect(item.totals.modules).toBe(item.levels.reduce((sum, level) => sum + level.moduleCount, 0));
    }
    await h.db.query("DELETE FROM programs WHERE slug = 'second-program'");
  });
});

describe('lesson access', () => {
  it('locks content for anonymous visitors and enrols verified learners', async () => {
    const anon = await api(h, null, 'GET', '/api/v1/programs/sample-program/lessons/lesson-concept');
    expect(anon.statusCode).toBe(200);
    const anonBody = anon.json() as LessonDetailDto;
    expect(anonBody.locked).toBe(true);
    expect(anonBody.contentMd).toBeNull();
    expect(anonBody.next).not.toBeNull();

    const auth = await register(h, 'locked@example.com');
    const unverified = await api(h, auth, 'POST', '/api/v1/programs/sample-program/enroll');
    expect(unverified.statusCode).toBe(403);
    const verified = await registerVerified(h, 'enrolled@example.com');
    await enroll(h, verified);
    const lesson = await api(h, verified, 'GET', '/api/v1/programs/sample-program/lessons/lesson-concept');
    expect((lesson.json() as LessonDetailDto).locked).toBe(false);
    expect((lesson.json() as LessonDetailDto).contentMd).toContain('Learning objectives');
    const unknown = await api(h, verified, 'GET', '/api/v1/programs/sample-program/lessons/does-not-exist');
    expect(unknown.statusCode).toBe(404);
    const detail = await programDetail(h, verified);
    expect(detail.enrollment?.status).toBe('active');
  });
});

describe('progress, quizzes and badges', () => {
  let learner: Authed;
  beforeAll(async () => {
    learner = await registerVerified(h, 'progress@example.com');
    await enroll(h, learner);
  });

  it('rejects completing a lesson before enrolling', async () => {
    const outsider = await registerVerified(h, 'outsider@example.com');
    const lesson = (await lessonIds(h))[0]!;
    expect((await api(h, outsider, 'POST', `/api/v1/lessons/${lesson.id}/complete`, {})).statusCode).toBe(
      403,
    );
  });

  it('saves progress and awards a module badge', async () => {
    const lessons = await lessonIds(h, 'sample-program', 'beginner');
    const first = await api(h, learner, 'POST', `/api/v1/lessons/${lessons[0]!.id}/complete`, {
      secondsSpent: 120,
    });
    expect(first.statusCode).toBe(200);
    const body = first.json() as {
      progress: { completedLessons: number; totalLessons: number };
      badges: { slug: string }[];
      enrollmentCompleted: boolean;
    };
    expect(body.progress).toEqual({ completedLessons: 1, totalLessons: 7, percent: 14 });
    expect(body.enrollmentCompleted).toBe(false);
    await api(h, learner, 'POST', `/api/v1/lessons/${lessons[1]!.id}/complete`, {});
    const after = await api(h, learner, 'GET', '/api/v1/programs/sample-program/lessons/lesson-concept');
    expect((after.json() as LessonDetailDto).completed).toBe(true);
    const learning = await api(h, learner, 'GET', '/api/v1/me/learning');
    const data = learning.json() as {
      courses: { progress: { completedLessons: number } }[];
      badges: BadgeDto[];
    };
    expect(data.courses[0]!.progress.completedLessons).toBe(2);
    // Certified module badges require 100%: lessons alone are not enough until the module quiz is passed.
    const beforeQuiz = await api(h, learner, 'GET', '/api/v1/me/credential-progress');
    const tracker = (beforeQuiz.json() as CredentialProgressDto).courses[0]!;
    const moduleTrack = tracker.credentials.find((track) => track.kind === 'badge')!;
    expect(moduleTrack.earned).toBe(false);
    expect(moduleTrack.percent).toBeLessThan(100);
    expect(moduleTrack.remaining.join(' ')).toMatch(/quiz/i);
  });

  it('publicly lists every credential every program awards as locked previews', async () => {
    const anon = await api(h, null, 'GET', '/api/v1/credential-catalog');
    expect(anon.statusCode).toBe(200);
    const catalog = anon.json() as CredentialProgressDto;
    const course = catalog.courses.find((item) => item.program.slug === 'sample-program')!;
    expect(course).toBeTruthy();
    expect(course.program.enrolled).toBe(false);
    expect(course.earnedCount).toBe(0);
    const kinds = new Set(course.credentials.map((track) => track.kind));
    for (const kind of ['badge', 'level', 'associate', 'expert-level', 'completion', 'expert'] as const) {
      expect(kinds.has(kind)).toBe(true);
    }
    for (const track of course.credentials) {
      expect(track.earned).toBe(false);
      expect(track.serial).toBeNull();
      expect(track.percent).toBe(0);
      expect(track.remaining.length).toBeGreaterThan(0);
    }
    const module = course.credentials.find((track) => track.kind === 'badge')!;
    expect(module.lessons.total).toBeGreaterThan(0);
    expect(module.quizzes.total).toBeGreaterThan(0);
    // Signed-in learners see their own progress in the same catalogue.
    const learner = await registerVerified(h, 'catalog-learner@example.com');
    await enroll(h, learner, 'sample-program');
    const mine = (await (
      await api(h, learner, 'GET', '/api/v1/credential-catalog')
    ).json()) as CredentialProgressDto;
    expect(mine.courses.find((item) => item.program.slug === 'sample-program')!.program.enrolled).toBe(true);
  });

  it('grades quiz attempts and reveals explanations only after submitting', async () => {
    const detail = await programDetail(h, learner);
    const quizInfo = detail.levels[0]!.modules[0]!.quiz!;
    const quizRes = await api(h, learner, 'GET', `/api/v1/quizzes/${quizInfo.id}`);
    expect(quizRes.statusCode).toBe(200);
    const quiz = quizRes.json() as QuizDto;
    expect(quiz.questions).toHaveLength(3);
    expect(quiz.questions[0]).not.toHaveProperty('correctOptionIds');
    const answers = await correctAnswers(h, quizInfo.id);
    const wrong: Record<string, string[]> = {};
    for (const question of quiz.questions) {
      const options = await h.db.many<{ id: string }>(
        'SELECT id FROM question_options WHERE question_id = $1 AND is_correct = false',
        [question.id],
      );
      wrong[question.id] = [options[0]!.id];
    }
    const fail = await api(h, learner, 'POST', `/api/v1/quizzes/${quizInfo.id}/attempts`, { answers: wrong });
    expect(fail.statusCode).toBe(201);
    const failed = fail.json() as AttemptResultDto;
    expect(failed.passed).toBe(false);
    expect(failed.percent).toBeLessThan(70);
    expect(failed.questions[0]!.explanationMd.length).toBeGreaterThan(3);
    const pass = await api(h, learner, 'POST', `/api/v1/quizzes/${quizInfo.id}/attempts`, { answers });
    expect((pass.json() as AttemptResultDto).passed).toBe(true);
    expect((pass.json() as AttemptResultDto).percent).toBe(100);
    const stats = (await (await api(h, learner, 'GET', `/api/v1/quizzes/${quizInfo.id}`)).json()) as QuizDto;
    expect(stats.passed).toBe(true);
    expect(stats.attemptsUsed).toBe(2);
    const earned = await api(h, learner, 'GET', '/api/v1/me/learning');
    expect((earned.json() as { badges: BadgeDto[] }).badges.some((badge) => badge.kind === 'module')).toBe(
      true,
    );
    const tracker = await api(h, learner, 'GET', '/api/v1/me/credential-progress');
    const tracks = (tracker.json() as CredentialProgressDto).courses[0]!.credentials;
    expect(tracks.find((track) => track.kind === 'badge')!.earned).toBe(false);
    void earned;
    const outsider = await registerVerified(h, 'quiz-outsider@example.com');
    expect((await api(h, outsider, 'GET', `/api/v1/quizzes/${quizInfo.id}`)).statusCode).toBe(403);
    const anon = await api(h, null, 'GET', `/api/v1/quizzes/${quizInfo.id}`);
    expect(anon.statusCode).toBe(401);
  });

  it('enforces the attempt limit', async () => {
    const detail = await programDetail(h, learner);
    const exam = detail.levels[1]!.exam!;
    const answers = await correctAnswers(h, exam.id);
    await h.db.query('UPDATE quizzes SET max_attempts = 1 WHERE id = $1', [exam.id]);
    expect(
      (await api(h, learner, 'POST', `/api/v1/quizzes/${exam.id}/attempts`, { answers })).statusCode,
    ).toBe(201);
    expect(
      (await api(h, learner, 'POST', `/api/v1/quizzes/${exam.id}/attempts`, { answers })).statusCode,
    ).toBe(400);
    await h.db.query('UPDATE quizzes SET max_attempts = 2 WHERE id = $1', [exam.id]);
  });

  it('accepts project submissions only on project or assessment lessons', async () => {
    const lessons = await lessonIds(h, 'sample-program', 'beginner');
    const assessment = lessons.find((lesson) => lesson.kind === 'assessment')!;
    const concept = lessons.find((lesson) => lesson.kind === 'concept')!;
    expect(
      (
        await api(h, learner, 'POST', `/api/v1/lessons/${concept.id}/project`, {
          url: 'https://example.com/project',
          notes: '',
        })
      ).statusCode,
    ).toBe(400);
    const ok = await api(h, learner, 'POST', `/api/v1/lessons/${assessment.id}/project`, {
      url: 'https://example.com/project',
      notes: 'My work',
    });
    expect(ok.statusCode).toBe(201);
    expect((ok.json() as { project: { status: string } }).project.status).toBe('submitted');
    const insecure = await api(h, learner, 'POST', `/api/v1/lessons/${assessment.id}/project`, {
      url: 'http://insecure.example',
      notes: '',
    });
    expect(insecure.statusCode).toBe(400);
  });

  it('accepts feedback from enrolled learners only', async () => {
    expect(
      (
        await api(h, learner, 'POST', '/api/v1/programs/sample-program/feedback', {
          rating: 5,
          comments: 'Great',
        })
      ).statusCode,
    ).toBe(201);
    const outsider = await registerVerified(h, 'feedback-outsider@example.com');
    expect(
      (await api(h, outsider, 'POST', '/api/v1/programs/sample-program/feedback', { rating: 4 })).statusCode,
    ).toBe(403);
  });
});

describe('certificates and public verification', () => {
  let learner: Authed;
  let levelId: string;
  let certificate: CertificateDto;
  beforeAll(async () => {
    learner = await registerVerified(h, 'graduate@example.com');
    await enroll(h, learner);
    const detail = await programDetail(h, learner);
    levelId = detail.levels[0]!.id;
  });

  it('refuses a certificate before the level is complete', async () => {
    const res = await api(h, learner, 'POST', '/api/v1/programs/sample-program/certificates', {
      kind: 'level',
      levelId,
    });
    expect(res.statusCode).toBe(400);
  });

  it('requires the level exam to be passed', async () => {
    // 100% rule: lessons plus every module quiz and the level exam are required for the certificate.
    for (const lesson of await lessonIds(h, 'sample-program', 'beginner')) {
      await api(h, learner, 'POST', `/api/v1/lessons/${lesson.id}/complete`, {});
    }
    expect(
      (
        await api(h, learner, 'POST', '/api/v1/programs/sample-program/certificates', {
          kind: 'level',
          levelId,
        })
      ).statusCode,
    ).toBe(400);
    await passAllQuizzes(h, learner, 'beginner');
    const tracker = (await (
      await api(h, learner, 'GET', '/api/v1/me/credential-progress')
    ).json()) as CredentialProgressDto;
    const course = tracker.courses.find((item) => item.program.slug === 'sample-program')!;
    const beginnerBadges = course.credentials.filter(
      (track) => track.kind === 'badge' && track.level === 'beginner',
    );
    expect(beginnerBadges.length).toBeGreaterThan(0);
    expect(beginnerBadges.every((track) => track.earned)).toBe(true);
    expect(course.credentials.find((track) => track.kind === 'level')!.actionable).toBe(true);
    const exam = await examIdForLevel(h, levelId);
    const answers = await correctAnswers(h, exam);
    await api(h, learner, 'POST', `/api/v1/quizzes/${exam}/attempts`, { answers });
    const res = await api(h, learner, 'POST', '/api/v1/programs/sample-program/certificates', {
      kind: 'level',
      levelId,
    });
    expect(res.statusCode).toBe(201);
    certificate = (res.json() as { certificate: CertificateDto }).certificate;
    expect(certificate.serial).toMatch(/^ISA-L-\d{4}-[A-Z0-9]{10}$/);
    expect(certificate.verifyUrl).toContain('/verify/');
    expect(certificate.pdfUrl).toContain('/pdf');
    const again = await api(h, learner, 'POST', '/api/v1/programs/sample-program/certificates', {
      kind: 'level',
      levelId,
    });
    expect((again.json() as { certificate: CertificateDto }).certificate.serial).toBe(certificate.serial);
  });

  it('verifies the credential publicly and exposes a signed VC', async () => {
    const verifyRes = await api(h, null, 'GET', `/api/v1/verify/${certificate.serial}`);
    const verification = verifyRes.json() as VerificationDto;
    expect(verification).toMatchObject({ status: 'valid', valid: true, recipientName: 'Learner One' });
    expect((await api(h, null, 'GET', '/api/v1/verify/ISA-L-0000-0000000000')).json()).toMatchObject({
      status: 'not_found',
      valid: false,
    });

    const vc = await api(h, null, 'GET', `/api/v1/verify/${certificate.serial}/vc`);
    expect(vc.statusCode).toBe(200);
    expect(vc.headers['content-type']).toContain('application/vc+ld+json');
    const body = vc.json() as {
      proof: { type: string; jws: string };
      '@context': string[];
      credentialSubject: { achievement: { alignment: unknown[] } };
    };
    expect(body.proof.type).toBe('JWS');
    expect(body['@context'][0]).toBe('https://www.w3.org/ns/credentials/v2');
    expect(body.credentialSubject.achievement.alignment.length).toBeGreaterThan(0);
    const issuer = (await (await api(h, null, 'GET', '/api/v1/credentials/issuer')).json()) as {
      publicJwk: JsonWebKey;
    };
    const key = await importJWK(issuer.publicJwk, 'EdDSA');
    const { payload } = await compactVerify(body.proof.jws, key as CryptoKey);
    const decoded = JSON.parse(new TextDecoder().decode(payload)) as { id: string };
    expect(decoded.id).toContain(certificate.serial);
    const tampered = body.proof.jws.slice(0, -4) + 'AAAA';
    await expect(compactVerify(tampered, key as CryptoKey)).rejects.toThrow();
  });

  it('renders the PDF certificate and the QR verification link', async () => {
    const pdf = await api(h, null, 'GET', `/api/v1/verify/${certificate.serial}/pdf`);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.rawPayload.length).toBeGreaterThan(3000);
    expect((await api(h, null, 'GET', '/api/v1/verify/ISA-L-0000-0000000000/pdf')).statusCode).toBe(404);
  });

  it('issues the professional certificate after every lesson and exam', async () => {
    await completeAll(h, learner);
    const res = await api(h, learner, 'POST', '/api/v1/programs/sample-program/certificates', {
      kind: 'program',
    });
    expect(res.statusCode).toBe(201);
    const programCert = (res.json() as { certificate: CertificateDto }).certificate;
    expect(programCert.serial).toMatch(/^ISA-P-\d{4}-[A-Z0-9]{10}$/);
    const learning = (await (await api(h, learner, 'GET', '/api/v1/me/learning')).json()) as {
      certificates: CertificateDto[];
      badges: { kind: string }[];
    };
    expect(learning.certificates).toHaveLength(2);
    expect(learning.badges.some((badge) => badge.kind === 'program')).toBe(true);
  });

  it('revokes a certificate and blocks the PDF, keeping the public record', async () => {
    const admin = await createStaff(h, 'admin');
    const revoke = await api(h, admin, 'POST', `/api/v1/admin/certificates/${certificate.serial}/revoke`, {
      reason: 'Issued in error',
    });
    expect(revoke.statusCode).toBe(200);
    const verification = (await (
      await api(h, null, 'GET', `/api/v1/verify/${certificate.serial}`)
    ).json()) as VerificationDto;
    expect(verification.status).toBe('revoked');
    expect(verification.valid).toBe(false);
    expect((await api(h, null, 'GET', `/api/v1/verify/${certificate.serial}/pdf`)).statusCode).toBe(410);
    expect(
      (
        await api(h, admin, 'POST', `/api/v1/admin/certificates/${certificate.serial}/revoke`, {
          reason: 'Again',
        })
      ).statusCode,
    ).toBe(404);
  });

  it('deletes certificates and keeps only revocation records when an account is deleted', async () => {
    const user = await registerVerified(h, 'cert-delete@example.com');
    await enroll(h, user);
    await completeAll(h, user, 'beginner');
    const detail = await programDetail(h, user);
    const exam = await examIdForLevel(h, detail.levels[0]!.id);
    await api(h, user, 'POST', `/api/v1/quizzes/${exam}/attempts`, {
      answers: await correctAnswers(h, exam),
    });
    const cert = (
      (await (
        await api(h, user, 'POST', '/api/v1/programs/sample-program/certificates', {
          kind: 'level',
          levelId: detail.levels[0]!.id,
        })
      ).json()) as { certificate: CertificateDto }
    ).certificate;
    expect(
      (await api(h, user, 'DELETE', '/api/v1/me', { password: 'Correct-Horse-Battery-9' })).statusCode,
    ).toBe(204);
    expect(await h.db.count('SELECT count(*) FROM certificates WHERE user_id = $1', [user.user.id])).toBe(0);
    const revoked = await h.db.count('SELECT count(*) FROM revoked_credentials WHERE serial = $1', [
      cert.serial,
    ]);
    expect(revoked).toBe(1);
    expect(
      ((await (await api(h, null, 'GET', `/api/v1/verify/${cert.serial}`)).json()) as VerificationDto).status,
    ).toBe('revoked');
  });

  it('returns xAPI statements and exposes the export to admins', async () => {
    const count = await h.db.count("SELECT count(*) FROM xapi_statements WHERE verb_id LIKE '%'");
    expect(count).toBeGreaterThan(0);
    const admin = await createStaff(h, 'admin', 'xapi-admin@example.com');
    const csv = await api(h, admin, 'GET', '/api/v1/admin/xapi/export?format=csv');
    expect(csv.statusCode).toBe(200);
    expect(csv.body.split('\n')[0]).toContain('userId');
    const learner = await registerVerified(h, 'xapi-learner@example.com');
    expect((await api(h, learner, 'GET', '/api/v1/admin/xapi/export')).statusCode).toBe(403);
  });
});

void programId;

describe('tenant isolation and idempotency', () => {
  it("keeps one learner's submissions, progress and certificates invisible to another", async () => {
    const alice = await registerVerified(h, 'alice-isolation@example.com');
    const bob = await registerVerified(h, 'bob-isolation@example.com');
    await enroll(h, alice);
    await enroll(h, bob);
    const lessons = await lessonIds(h, 'sample-program', 'beginner');
    const assessment = lessons.find((lesson) => lesson.kind === 'assessment')!;
    const submitted = await api(h, alice, 'POST', `/api/v1/lessons/${assessment.id}/project`, {
      url: 'https://alice.example/project',
      notes: 'Alice private notes',
    });
    expect(submitted.statusCode).toBe(201);
    expect((await api(h, alice, 'POST', `/api/v1/lessons/${lessons[0]!.id}/complete`, {})).statusCode).toBe(
      200,
    );

    const bobLearning = (await api(h, bob, 'GET', '/api/v1/me/learning')).json() as {
      courses: { program: { slug: string }; progress: { completedLessons: number }; certificate: unknown }[];
      badges: unknown[];
      certificates: unknown[];
    };
    const serialized = JSON.stringify(bobLearning);
    expect(serialized).not.toContain('Alice private notes');
    expect(serialized).not.toContain('alice.example');
    expect(bobLearning.certificates).toHaveLength(0);
    const bobEnrolment = bobLearning.courses.find((item) => item.program.slug === 'sample-program')!;
    expect(bobEnrolment.progress.completedLessons).toBe(0);
    const bobExport = (await api(h, bob, 'GET', '/api/v1/me/export')).json();
    expect(JSON.stringify(bobExport)).not.toContain('alice-isolation@example.com');
  });

  it('treats repeated enrolment, completion and certificate requests as idempotent', async () => {
    const repeat = await registerVerified(h, 'repeat@example.com');
    expect((await api(h, repeat, 'POST', '/api/v1/programs/sample-program/enroll')).statusCode).toBe(201);
    expect((await api(h, repeat, 'POST', '/api/v1/programs/sample-program/enroll')).statusCode).toBe(200);
    const rows = await h.db.many('SELECT id FROM enrollments WHERE user_id = $1', [
      ((await api(h, repeat, 'GET', '/api/v1/me')).json() as { id: string }).id,
    ]);
    expect(rows).toHaveLength(1);

    const lessons = await lessonIds(h, 'sample-program', 'beginner');
    await api(h, repeat, 'POST', `/api/v1/lessons/${lessons[0]!.id}/complete`, {});
    await api(h, repeat, 'POST', `/api/v1/lessons/${lessons[0]!.id}/complete`, {});
    const progress = await h.db.one<{ count: string }>(
      "SELECT count(*)::text AS count FROM lesson_progress WHERE user_id = (SELECT id FROM users WHERE email = 'repeat@example.com')",
    );
    expect(progress!.count).toBe('1');
  });

  it("never returns another user's submission notes through admin-only APIs to a learner", async () => {
    const learner = await registerVerified(h, 'nosub@example.com');
    await enroll(h, learner);
    for (const url of ['/api/v1/admin/submissions', '/api/v1/admin/applications', '/api/v1/admin/users']) {
      const res = await api(h, learner, 'GET', url);
      expect([403, 404]).toContain(res.statusCode);
    }
  });
});
