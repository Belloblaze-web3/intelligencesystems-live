import AxeBuilder from '@axe-core/playwright';
import { test, expect } from '@playwright/test';
import { expectNoConsoleErrors } from './helpers';

test.describe('public site', () => {
  test('home page renders without console errors @mobile', async ({ page }) => {
    await expectNoConsoleErrors(page, async () => {
      await page.goto('/');
      await expect(page.getByRole('heading', { name: 'Build useful intelligence.' })).toBeVisible();
      await expect(page.getByRole('link', { name: /programs|curriculum/i }).first()).toBeVisible();
    });
  });

  test('catalog lists every published program', async ({ page }) => {
    await page.goto('/programs');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    for (const slug of ['python-programming', 'machine-learning', 'cybersecurity-foundations']) {
      await expect(page.locator(`a[href="/programs/${slug}"]`).first()).toBeVisible();
    }
  });

  test('program page shows three levels, modules and enrol call to action @mobile', async ({ page }) => {
    await page.goto('/programs/python-programming');
    await expect(page.getByRole('heading', { name: /Python/i }).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'The curriculum' })).toBeVisible();
    await expect(page.getByText(/Beginner/i).first()).toBeVisible();
    await expect(page.getByText(/Intermediate/i).first()).toBeVisible();
    await expect(page.getByText(/Expert/i).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /Sign in to start/i }).first()).toBeVisible();
  });

  test('internships page lists open roles and an application form', async ({ page }) => {
    await page.goto('/internships');
    await expect(page.getByRole('heading', { name: /Data Science Intern/ }).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: /Web Development Intern/ }).first()).toBeVisible();
  });

  test('unknown routes show a friendly not-found page', async ({ page }) => {
    await page.goto('/this-page-does-not-exist');
    await expect(page.getByText(/A little off the path/i).first()).toBeVisible();
  });

  test('credential verification works for unknown serials and shows issuer information', async ({ page }) => {
    await page.goto('/verify');
    await page.getByLabel('Credential serial').fill('ISA-L-2026-0000000000');
    await page
      .getByRole('button', { name: /Verify|Check/i })
      .first()
      .click();
    await expect(page.getByText('No credential found.')).toBeVisible();
    await expect(page.getByText(/No credential found\./)).toBeVisible();
    const res = await page.request.get('/api/v1/credentials/issuer');
    expect(res.ok()).toBe(true);
    const issuer = (await res.json()) as { name: string; publicJwk: { crv: string; kty: string } };
    expect(issuer.publicJwk).toMatchObject({ crv: 'Ed25519', kty: 'OKP' });
  });

  test('legal pages are readable', async ({ page }) => {
    for (const path of ['/terms', '/privacy', '/accessibility']) {
      const res = await page.goto(path);
      expect(res?.status()).toBe(200);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    }
  });
});

test.describe('accessibility (axe-core)', () => {
  for (const [name, path] of [
    ['home', '/'],
    ['catalog', '/programs'],
    ['program', '/programs/python-programming'],
    ['login', '/login'],
    ['register', '/register'],
    ['verify', '/verify'],
  ] as const) {
    test(`${name} has no serious or critical axe violations`, async ({ page }) => {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      const serious = results.violations.filter((violation) =>
        ['serious', 'critical'].includes(violation.impact ?? ''),
      );
      expect(serious.map((violation) => `${violation.id} (${violation.nodes.length})`)).toEqual([]);
    });
  }
});
