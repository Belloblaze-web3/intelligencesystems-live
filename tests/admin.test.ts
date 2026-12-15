import type { BadgeDto } from '../src/shared/api';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Stripe from 'stripe';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import {
  api,
  createStaff,
  enroll,
  flushMail,
  registerVerified,
  seedSampleProgram,
  setupHarness,
  teardownHarness,
  type Harness,
} from './helpers';
import type { AdminApplicationDto, AdminProgramDto, PageDto } from '../src/shared/api';

let h: Harness;
let admin: Awaited<ReturnType<typeof createStaff>>;
let programId: string;
let moduleId: string;
let lessonId: string;

beforeAll(async () => {
  h = await setupHarness({ STRIPE_SECRET_KEY: 'sk_test_dummy', STRIPE_WEBHOOK_SECRET: 'whsec_test_secret' });
  const result = await seedSampleProgram(h);
  programId = result.programId;
  admin = await createStaff(h, 'admin', 'admin@example.com');
});
afterAll(async () => teardownHarness(h));

describe('admin overview', () => {
  it('returns aggregate statistics and recent sign-ups', async () => {
    const res = await api(h, admin, 'GET', '/api/v1/admin/stats');
    expect(res.statusCode).toBe(200);
    const stats = res.json() as {
      users: { total: number };
      programs: { published: number };
      recentSignups: unknown[];
    };
    expect(stats.users.total).toBeGreaterThanOrEqual(1);
    expect(stats.programs.published).toBe(1);
    expect(Array.isArray(stats.recentSignups)).toBe(true);
  });

  it('records audit entries for privileged actions', async () => {
    const res = await api(h, admin, 'GET', '/api/v1/admin/audit');
    expect(res.statusCode).toBe(200);
    const body = res.json() as PageDto<{ action: string }>;
    expect(body.items.some((entry) => entry.action === 'auth.register')).toBe(true);
  });
});

describe('content management', () => {
  it('creates a program and reads it back with admin detail', async () => {
    const res = await api(h, admin, 'POST', '/api/v1/admin/programs', {
      slug: 'new-program',
      title: 'New Program',
      status: 'draft',
      category: 'Data & AI',
    });
    expect(res.statusCode).toBe(201);
    const program = res.json() as AdminProgramDto;
    expect(program.slug).toBe('new-program');
    expect(program.levels).toEqual([]);
    const duplicate = await api(h, admin, 'POST', '/api/v1/admin/programs', {
      slug: 'new-program',
      title: 'Other',
    });
    expect(duplicate.statusCode).toBe(409);
    const list = await api(h, admin, 'GET', '/api/v1/admin/programs');
    expect((list.json() as { items: { slug: string }[] }).items.map((item) => item.slug)).toEqual(
      expect.arrayContaining(['new-program', 'sample-program']),
    );
  });

  it('imports a full program and exports it as content JSON', async () => {
    const content = parse(readFileSync('tests/fixtures/program.yaml', 'utf8'));
    const res = await api(h, admin, 'POST', '/api/v1/admin/content/import', {
      content: { ...content, slug: 'imported-program', title: 'Imported Program' },
      status: 'draft',
      reviewed: false,
    });
    expect(res.statusCode).toBe(200);
    const result = res.json() as { programId: string; counts: { lessons: number; quizzes: number } };
    expect(result.counts.lessons).toBe(7);
    const exported = await api(h, admin, 'GET', `/api/v1/admin/programs/${result.programId}/export`);
    expect(exported.statusCode).toBe(200);
    const body = exported.json() as {
      slug: string;
      levels: { modules: { lessons: { content_md: string; review_status?: string }[] }[] }[];
    };
    expect(body.slug).toBe('imported-program');
    expect(body.levels).toHaveLength(3);
    expect(body.levels[0]!.modules[0]!.lessons[0]!.content_md).toContain('Learning objectives');
    const lessonCount = await h.db.count(
      "SELECT count(*) FROM lessons l JOIN modules m ON m.id = l.module_id JOIN levels lv ON lv.id = m.level_id JOIN programs p ON p.id = lv.program_id WHERE p.slug = 'imported-program' AND l.review_status = 'draft'",
    );
    expect(lessonCount).toBe(7);
    const invalid = await api(h, admin, 'POST', '/api/v1/admin/content/import', {
      content: { ...content, levels: [] },
    });
    expect(invalid.statusCode).toBe(400);
  });

  it('edits lessons, marks them reviewed and publishes the program', async () => {
    const detail = (
      await api(h, admin, 'GET', `/api/v1/admin/programs/${programId}`)
    ).json() as AdminProgramDto;
    moduleId = detail.levels[0]!.modules[0]!.id;
    lessonId = detail.levels[0]!.modules[0]!.lessons[0]!.id;
    const update = await api(h, admin, 'PATCH', `/api/v1/admin/lessons/${lessonId}`, {
      title: 'Edited lesson title',
      reviewStatus: 'reviewed',
      contentMd: `${'A'.repeat(90)}\n## Heading`,
    });
    expect(update.statusCode).toBe(200);
    const after = (
      await api(h, admin, 'GET', `/api/v1/admin/programs/${programId}`)
    ).json() as AdminProgramDto;
    expect(after.levels[0]!.modules[0]!.lessons[0]).toMatchObject({
      title: 'Edited lesson title',
      reviewStatus: 'reviewed',
    });
    const create = await api(h, admin, 'POST', '/api/v1/admin/lessons', {
      moduleId,
      slug: 'new-lesson',
      title: 'Brand New Lesson',
      contentMd: 'B'.repeat(100),
      kind: 'reading',
    });
    expect(create.statusCode).toBe(201);
    const remove = await api(
      h,
      admin,
      'DELETE',
      `/api/v1/admin/lessons/${(create.json() as { id: string }).id}`,
    );
    expect(remove.statusCode).toBe(204);
    const unpublished = await api(h, null, 'GET', '/api/v1/programs/sample-program');
    expect(unpublished.statusCode).toBe(200);
    expect(
      (await api(h, admin, 'PATCH', `/api/v1/admin/programs/${programId}`, { status: 'review' })).statusCode,
    ).toBe(200);
    expect((await api(h, null, 'GET', '/api/v1/programs/sample-program')).statusCode).toBe(404);
    await api(h, admin, 'PATCH', `/api/v1/admin/programs/${programId}`, { status: 'published' });
  });

  it('creates and replaces quizzes with three or more questions', async () => {
    const questions = [1, 2, 3].map((index) => ({
      promptMd: `Question number ${index} about the topic?`,
      explanationMd: 'Because it is.',
      options: [
        { label: 'Right', correct: true },
        { label: 'Wrong', correct: false },
      ],
    }));
    const tooFew = await api(h, admin, 'POST', `/api/v1/admin/modules/${moduleId}/quiz`, {
      title: 'Small quiz',
      questions: questions.slice(0, 2),
    });
    expect(tooFew.statusCode).toBe(400);
    const created = await api(h, admin, 'POST', `/api/v1/admin/modules/${moduleId}/quiz`, {
      title: 'Replacement quiz',
      passPercent: 80,
      maxAttempts: 4,
      questions,
    });
    expect(created.statusCode).toBe(201);
    const detail = (
      await api(h, admin, 'GET', `/api/v1/admin/programs/${programId}`)
    ).json() as AdminProgramDto;
    const quiz = detail.levels[0]!.modules[0]!.quiz!;
    expect(quiz).toMatchObject({ title: 'Replacement quiz', passPercent: 80, maxAttempts: 4 });
    expect(quiz.questions).toHaveLength(3);
    expect(quiz.questions[0]!.options.filter((option) => option.correct)).toHaveLength(1);
    const replaced = await api(h, admin, 'POST', `/api/v1/admin/modules/${moduleId}/quiz`, {
      title: 'Second quiz title',
      questions,
    });
    expect(replaced.statusCode).toBe(201);
    const count = await h.db.count('SELECT count(*) FROM quizzes WHERE module_id = $1', [moduleId]);
    expect(count).toBe(1);
  });

  it('reorders lessons and validates the ids', async () => {
    const detail = (
      await api(h, admin, 'GET', `/api/v1/admin/programs/${programId}`)
    ).json() as AdminProgramDto;
    const ids = detail.levels[0]!.modules[0]!.lessons.map((lesson) => lesson.id).reverse();
    expect((await api(h, admin, 'POST', '/api/v1/admin/lessons/reorder', { ids })).statusCode).toBe(200);
    const after = (
      await api(h, admin, 'GET', `/api/v1/admin/programs/${programId}`)
    ).json() as AdminProgramDto;
    expect(after.levels[0]!.modules[0]!.lessons.map((lesson) => lesson.id)).toEqual(ids);
    expect(
      (await api(h, admin, 'POST', '/api/v1/admin/lessons/reorder', { ids: ['not-a-uuid'] })).statusCode,
    ).toBe(400);
  });

  it('forbids learners from editing content', async () => {
    const learner = await registerVerified(h, 'editor-learner@example.com');
    expect(
      (await api(h, learner, 'PATCH', `/api/v1/admin/lessons/${lessonId}`, { title: 'Hacked title' }))
        .statusCode,
    ).toBe(403);
  });
});

describe('badges administration', () => {
  it('creates a manual badge, awards it and lists it for the learner', async () => {
    const learner = await registerVerified(h, 'badge-holder@example.com');
    const create = await api(h, admin, 'POST', '/api/v1/admin/badges', {
      slug: 'community-builder',
      name: 'Community Builder',
      criteriaMd: 'Awarded for helping other learners.',
      kind: 'special',
      rule: { type: 'manual' },
    });
    expect(create.statusCode).toBe(201);
    const badgeId = (create.json() as { id: string }).id;
    const duplicate = await api(h, admin, 'POST', '/api/v1/admin/badges', {
      slug: 'community-builder',
      name: 'Duplicate',
      criteriaMd: 'Duplicate badge criteria.',
      rule: { type: 'manual' },
    });
    expect(duplicate.statusCode).toBe(409);
    const award = await api(h, admin, 'POST', `/api/v1/admin/badges/${badgeId}/award`, {
      userId: learner.user.id,
    });
    expect(award.statusCode).toBe(200);
    expect(
      (await api(h, admin, 'POST', `/api/v1/admin/badges/${badgeId}/award`, { userId: learner.user.id }))
        .statusCode,
    ).toBe(409);
    const list = (await (await api(h, learner, 'GET', '/api/v1/me/learning')).json()) as {
      badges: BadgeDto[];
    };
    expect(list.badges.some((badge) => badge.slug === 'community-builder' && badge.earnedAt)).toBe(true);
    const all = (await (await api(h, admin, 'GET', '/api/v1/admin/badges')).json()) as {
      items: { awards: number }[];
    };
    expect(all.items.some((badge) => badge.awards === 1)).toBe(true);
    await api(h, admin, 'POST', `/api/v1/admin/users/${learner.user.id}/badges/${badgeId}/revoke`);
    const after = (await (await api(h, learner, 'GET', '/api/v1/me/learning')).json()) as {
      badges: BadgeDto[];
    };
    expect(after.badges.some((badge) => badge.slug === 'community-builder' && badge.earnedAt)).toBe(false);
  });
});

describe('internships', () => {
  it('accepts applications, notifies by e-mail, and lets admins review them', async () => {
    await h.db.query(
      "INSERT INTO internship_roles (slug, title, status, team) VALUES ('data-intern', 'Data Science Intern', 'open', 'Analytics')",
    );
    const list = await api(h, null, 'GET', '/api/v1/internships');
    expect(
      (list.json() as { items: { slug: string }[] }).items.some((role) => role.slug === 'data-intern'),
    ).toBe(true);
    const apply = await api(h, null, 'POST', '/api/v1/internships/data-intern/apply', {
      name: 'Applicant One',
      email: 'applicant@example.com',
      phone: '+44 7700 900123',
      portfolioUrl: 'https://example.com/portfolio',
      linkedinUrl: '',
      message: 'I would love to join the team.',
      acceptTerms: true,
    });
    expect(apply.statusCode).toBe(201);
    await flushMail(h);
    expect(h.mailer.lastTo('applicant@example.com')).toBeTruthy();
    expect(h.mailer.lastTo('internships@intelligencesystems.in')).toBeTruthy();
    const honeypot = await api(h, null, 'POST', '/api/v1/internships/data-intern/apply', {
      name: 'Spam Bot',
      email: 'spam@example.com',
      message: 'spam spam spam',
      acceptTerms: true,
      website: 'https://spam.example',
    });
    expect(honeypot.statusCode).toBe(201);
    expect(
      await h.db.count('SELECT count(*) FROM internship_applications WHERE email = $1', ['spam@example.com']),
    ).toBe(0);
    const missingRole = await api(h, null, 'POST', '/api/v1/internships/does-not-exist/apply', {
      name: 'Applicant One',
      email: 'x@example.com',
      message: 'Hello there team!',
      acceptTerms: true,
    });
    expect(missingRole.statusCode).toBe(404);
    const listAdmin = (await (
      await api(h, admin, 'GET', '/api/v1/admin/applications')
    ).json()) as PageDto<AdminApplicationDto>;
    expect(listAdmin.total).toBe(1);
    const application = listAdmin.items[0]!;
    expect(application.status).toBe('new');
    const patch = await api(h, admin, 'PATCH', `/api/v1/admin/applications/${application.id}`, {
      status: 'shortlisted',
      adminNotes: 'Strong portfolio',
    });
    expect(patch.statusCode).toBe(200);
    const after = (await (
      await api(h, admin, 'GET', `/api/v1/admin/applications/${application.id}`)
    ).json()) as AdminApplicationDto;
    expect(after).toMatchObject({ status: 'shortlisted', adminNotes: 'Strong portfolio' });
    const csv = await api(h, admin, 'GET', '/api/v1/admin/applications/export.csv');
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.body).toContain('Applicant One');
    const filtered = (await (
      await api(h, admin, 'GET', '/api/v1/admin/applications?status=hired')
    ).json()) as PageDto<AdminApplicationDto>;
    expect(filtered.total).toBe(0);
    const learner = await registerVerified(h, 'app-learner@example.com');
    expect((await api(h, learner, 'GET', '/api/v1/admin/applications')).statusCode).toBe(403);
    const outbox = (await (
      await api(h, admin, 'GET', '/api/v1/admin/outbox?status=sent')
    ).json()) as PageDto<{ status: string }>;
    expect(outbox.total).toBeGreaterThanOrEqual(2);
    const feedback = await api(h, admin, 'GET', '/api/v1/admin/feedback');
    expect(feedback.statusCode).toBe(200);
  });

  it('closes applications when the role is not open', async () => {
    await h.db.query("UPDATE internship_roles SET status = 'closed' WHERE slug = 'data-intern'");
    const res = await api(h, null, 'POST', '/api/v1/internships/data-intern/apply', {
      name: 'Late Applicant',
      email: 'late@example.com',
      message: 'Too late to apply here?',
      acceptTerms: true,
    });
    expect(res.statusCode).toBe(404);
  });
});

describe('payments (Stripe-ready, not enabled for learners yet)', () => {
  it('refuses checkout for free programs', async () => {
    const learner = await registerVerified(h, 'pay-learner@example.com');
    await enroll(h, learner);
    const res = await api(h, learner, 'POST', '/api/v1/checkout', { programSlug: 'sample-program' });
    expect(res.statusCode).toBe(400);
  });

  it('grants enrolment from a signed checkout webhook and ignores duplicates', async () => {
    const learner = await registerVerified(h, 'paid-learner@example.com');
    const program = await h.db.one<{ id: string }>('SELECT id FROM programs WHERE id = $1', [programId]);
    await h.db.query('UPDATE programs SET price_cents = 1500 WHERE id = $1', [programId]);
    const stripe = new Stripe('sk_test_dummy');
    const payload = JSON.stringify({
      id: 'evt_test_1',
      object: 'event',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_1',
          object: 'checkout.session',
          metadata: { userId: learner.user.id, programId: program!.id },
          amount_total: 1500,
          currency: 'usd',
          payment_intent: 'pi_test_1',
        },
      },
    });
    const signature = stripe.webhooks.generateTestHeaderString({ payload, secret: 'whsec_test_secret' });
    const bad = await h.app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/stripe/webhook',
      payload,
      headers: { 'content-type': 'application/json', 'stripe-signature': 'bad' },
    });
    expect(bad.statusCode).toBe(400);
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/stripe/webhook',
      payload,
      headers: { 'content-type': 'application/json', 'stripe-signature': signature },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ received: true });
    const enrollment = await h.db.one<{ source: string; status: string }>(
      'SELECT source, status FROM enrollments WHERE user_id = $1 AND program_id = $2',
      [learner.user.id, programId],
    );
    expect(enrollment).toMatchObject({ source: 'purchase', status: 'active' });
    const order = await h.db.one<{ status: string; amount_cents: number }>(
      'SELECT status, amount_cents FROM orders WHERE provider_session_id = $1',
      ['cs_test_1'],
    );
    expect(order).toMatchObject({ status: 'paid', amount_cents: 1500 });
    const duplicate = await h.app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/stripe/webhook',
      payload,
      headers: { 'content-type': 'application/json', 'stripe-signature': signature },
    });
    expect(duplicate.json()).toMatchObject({ duplicate: true });
    const paidEnroll = await api(h, learner, 'POST', '/api/v1/programs/sample-program/enroll');
    expect(paidEnroll.statusCode).toBe(200);
    const checkout = await api(h, learner, 'POST', '/api/v1/checkout', { programSlug: 'sample-program' });
    expect(checkout.statusCode).toBe(403);
    await h.db.query('UPDATE programs SET price_cents = 0 WHERE id = $1', [programId]);
  });

  it('rejects unsigned webhooks when Stripe is not configured', async () => {
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/stripe/webhook',
      payload: '{}',
      headers: { 'content-type': 'application/json' },
    });
    expect(res.statusCode).toBe(400);
  });
});
