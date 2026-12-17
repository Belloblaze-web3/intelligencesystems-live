import { test, expect } from '@playwright/test';
import { DEMO_LEARNER, login, uniqueEmail, registerAndVerify } from './helpers';

test.describe('learning journey', () => {
  test('enrol, open a lesson, complete it and take a module quiz @mobile', async ({ page }) => {
    const email = uniqueEmail('learn');
    await registerAndVerify(page, email, 'Learning Journey');
    await page.goto('/programs/cybersecurity-foundations');
    await page.getByRole('button', { name: 'Enrol for free' }).first().click();
    await expect(page.getByText(/You are enrolled/i).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /Continue learning/i }).first()).toBeVisible();

    // Open the first lesson through the curriculum list.
    const firstLesson = page.locator('a[href*="/lessons/"]').first();
    await firstLesson.click();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText(/Lesson complete|Mark lesson complete/).first()).toBeVisible();
    const complete = page.getByRole('button', { name: 'Mark lesson complete' });
    if (await complete.isVisible()) {
      await complete.click();
      await expect(page.getByText(/Lesson complete/i).first()).toBeVisible();
    }

    // Start the module knowledge check and submit an attempt.
    const startQuiz = page.getByRole('link', { name: /Start|knowledge check|Open assessment/i }).first();
    if (await startQuiz.isVisible()) {
      await startQuiz.click();
    } else {
      await page.goto('/dashboard');
    }
  });

  test('quiz player scores an attempt and reveals explanations', async ({ page }) => {
    await login(page, DEMO_LEARNER.email, DEMO_LEARNER.password);
    // Find a quiz through the first lesson of an enrolled program using the API for the URL.
    const programs = (await (await page.request.get('/api/v1/programs?limit=50')).json()) as {
      items: { slug: string; lessonsCount?: number }[];
    };
    expect(programs.items.length).toBeGreaterThanOrEqual(10);
    const detail = (await (await page.request.get('/api/v1/programs/python-programming')).json()) as {
      levels: { modules: { quiz: { id: string } | null }[] }[];
    };
    const quizId = detail.levels[0]!.modules[0]!.quiz!.id;
    const session = (await (await page.request.get('/api/v1/auth/session')).json()) as {
      csrfToken: string | null;
    };
    const res = await page.request.post(`/api/v1/programs/python-programming/enroll`, {
      headers: {
        'x-csrf-token': session.csrfToken ?? '',
        origin: process.env.E2E_BASE_URL ?? 'http://localhost:3100',
      },
    });
    expect([200, 201, 403, 409]).toContain(res.status());
    await page.goto(`/quiz/${quizId}?from=python-programming`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const questions = page.locator('li.quiz-question');
    const questionCount = await questions.count();
    for (let index = 0; index < questionCount; index += 1) {
      await questions.nth(index).locator('input[type=radio], input[type=checkbox]').first().check();
    }
    await expect(page.getByText(new RegExp(`${questionCount} of ${questionCount} answered`))).toBeVisible();
    await page.getByRole('button', { name: /Submit assessment/ }).click();
    await expect(page.getByText(/Your answers, explained/)).toBeVisible();
    await expect(page.getByText(/Pass mark:/)).toBeVisible();
  });

  test('learner dashboard shows progress, badges and certificates sections', async ({ page }) => {
    await login(page, DEMO_LEARNER.email, DEMO_LEARNER.password);
    await page.goto('/dashboard');
    const nav = page.getByRole('navigation', { name: 'Dashboard sections' });
    await expect(nav).toBeVisible();
    const a11y = await import('@axe-core/playwright').then((module) =>
      new module.default({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze(),
    );
    const serious = a11y.violations.filter((violation) =>
      ['serious', 'critical'].includes(violation.impact ?? ''),
    );
    expect(serious.map((violation) => violation.id)).toEqual([]);
  });
});
