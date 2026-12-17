import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { DEMO_ADMIN, DEMO_LEARNER, login, registerAndVerify, uniqueEmail } from './helpers';

const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3100';
const PAYLOAD =
  '<h2>Sanitizer check</h2><script>window.__xss = 1</script>' +
  '<img src="x" onerror="window.__xss = 2">' +
  '<a href="javascript:window.__xss = 3">click</a>' +
  '<iframe src="https://evil.example"></iframe>';

async function csrf(page: Page): Promise<string> {
  const token = await page.evaluate(() => sessionStorage.getItem('isa-csrf'));
  expect(token).toBeTruthy();
  return token!;
}

async function lessonTarget(request: APIRequestContext) {
  const detail = (await (await request.get('/api/v1/programs/python-programming')).json()) as {
    levels: { modules: { lessons: { id: string; slug: string }[] }[] }[];
  };
  return detail.levels[0]!.modules[0]!.lessons[0]!;
}

async function patchLesson(page: Page, id: string, contentMd: string) {
  const res = await page.request.patch(`/api/v1/admin/lessons/${id}`, {
    headers: { 'x-csrf-token': await csrf(page), origin: ORIGIN },
    data: { contentMd },
  });
  expect(res.status()).toBe(200);
}

test.describe('bug hunt regressions', () => {
  test('catalog cards show per-program lesson counts', async ({ page }) => {
    await page.goto('/programs');
    await expect(page.getByText(/\b31\s+lessons/i).first()).toBeVisible();
    const text = await page.locator('main').innerText();
    expect(text).not.toContain('310 lessons');
    expect(text).toMatch(/31\s*lessons/i);
  });

  test('authored HTML in lesson content is sanitized', async ({ page, browser }) => {
    await login(page, DEMO_ADMIN.email, DEMO_ADMIN.password);
    const lesson = await lessonTarget(page.request);
    const original = (await (
      await page.request.get(`/api/v1/programs/python-programming/lessons/${lesson.slug}`)
    ).json()) as {
      contentMd: string | null;
    };
    await patchLesson(page, lesson.id, PAYLOAD);

    const learnerCtx = await browser.newContext();
    const learner = await learnerCtx.newPage();
    const email = uniqueEmail('xss');
    await registerAndVerify(learner, email);
    if (!(await learner.evaluate(() => sessionStorage.getItem('isa-csrf')))) {
      await login(learner, email, 'Correct-Horse-Battery-9');
    }
    const enrolled = await learner.request.post('/api/v1/programs/python-programming/enroll', {
      headers: {
        'x-csrf-token': (await learner.evaluate(() => sessionStorage.getItem('isa-csrf')))!,
        origin: ORIGIN,
      },
    });
    expect([200, 201]).toContain(enrolled.status());
    const dialogs: string[] = [];
    learner.on('dialog', (dialog) => {
      dialogs.push(dialog.message());
      void dialog.dismiss();
    });
    await learner.goto(`/programs/python-programming/lessons/${lesson.slug}`);
    await expect(learner.getByRole('heading', { name: 'Sanitizer check' })).toBeVisible();
    expect(dialogs).toEqual([]);
    expect(await learner.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
    const markdown = learner.locator('.markdown').first();
    await expect(markdown.locator('script')).toHaveCount(0);
    await expect(markdown.locator('iframe')).toHaveCount(0);
    const img = markdown.locator('img[src="x"]');
    if ((await img.count()) > 0) expect(await img.first().getAttribute('onerror')).toBeNull();
    const link = markdown.getByText('click');
    if ((await link.count()) > 0)
      expect((await link.first().getAttribute('href')) ?? '').not.toMatch(/^javascript:/i);
    await learnerCtx.close();

    await patchLesson(page, lesson.id, original.contentMd ?? '');
    expect(email).toMatch(/@example\.com$/);
  });

  test('login ignores open-redirect next parameters', async ({ page }) => {
    for (const next of ['//evil.example/phish', '/\\evil.example', 'https://evil.example']) {
      await page.goto(`/login?next=${encodeURIComponent(next)}`);
      await page.getByLabel('Email address').fill(DEMO_LEARNER.email);
      await page.getByLabel(/^Password/).fill(DEMO_LEARNER.password);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await page.waitForURL(/\/dashboard/);
      expect(new URL(page.url()).origin).toBe(ORIGIN);
      await page.context().clearCookies();
      await page.evaluate(() => sessionStorage.clear());
    }
  });

  test('new learners see a welcoming empty dashboard with suggested programs', async ({ page }) => {
    await registerAndVerify(page, uniqueEmail('welcome'));
    await page.goto('/dashboard');
    await expect(page.getByText(/Your learning journey starts here/i)).toBeVisible();
    await expect(page.getByText(/Where would you like to begin/i)).toBeVisible();
    await expect(page.getByText('Artificial Intelligence').first()).toBeVisible();
  });

  test('core pages have no horizontal overflow or broken images @mobile', async ({ page }) => {
    await login(page, DEMO_LEARNER.email, DEMO_LEARNER.password);
    for (const path of ['/', '/programs', '/programs/python-programming', '/dashboard', '/login']) {
      if (path === '/login') {
        await page.context().clearCookies();
        await page.evaluate(() => sessionStorage.clear());
      }
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `horizontal overflow on ${path}`).toBeLessThanOrEqual(1);
      const broken = await page.evaluate(() =>
        [...document.querySelectorAll('img')]
          .filter((img) => img.complete && img.getAttribute('src') && img.naturalWidth === 0)
          .map((img) => img.getAttribute('src')),
      );
      expect(broken, `broken images on ${path}`).toEqual([]);
    }
  });
});
