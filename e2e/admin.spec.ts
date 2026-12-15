import { test, expect } from '@playwright/test';
import { DEMO_ADMIN, login } from './helpers';

test.describe('admin area', () => {
  test.beforeEach(async ({ page }) => {
    await login(page, DEMO_ADMIN.email, DEMO_ADMIN.password);
  });

  test('overview and content editor are available to the owner', async ({ page }) => {
    await page.goto('/admin');
    await expect(page.getByText(/Growing community/i)).toBeVisible();
    await page.goto('/admin/programs');
    await expect(page.getByRole('link', { name: /Python/i }).first()).toBeVisible();
  });

  test('users, badges, outbox, audit and applications screens load', async ({ page }) => {
    for (const path of [
      '/admin/users',
      '/admin/badges',
      '/admin/outbox',
      '/admin/audit',
      '/admin/applications',
      '/admin/certificates',
    ]) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    }
  });

  test('program editor opens a program with levels and lessons', async ({ page }) => {
    await page.goto('/admin/programs');
    await page
      .getByRole('link', { name: /Python/i })
      .first()
      .click();
    await expect(page.getByText(/Beginner/i).first()).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });
});
