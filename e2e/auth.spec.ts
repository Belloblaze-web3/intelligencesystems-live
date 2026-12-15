import { test, expect } from '@playwright/test';
import { DEMO_LEARNER, lastMailToken, login, registerAndVerify, signOut, uniqueEmail } from './helpers';

test.describe('accounts', () => {
  test('register, verify e-mail, land on the dashboard and sign out @mobile', async ({ page }) => {
    const email = uniqueEmail('signup');
    await registerAndVerify(page, email);
    await page.goto('/dashboard');
    await expect(page.getByRole('navigation', { name: 'Dashboard sections' })).toBeVisible();
    await signOut(page);
  });

  test('login works for the seeded demo learner and wrong passwords are rejected', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email address').fill(DEMO_LEARNER.email);
    await page.getByLabel(/^Password/).fill('definitely-wrong-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText(/incorrect|invalid/i).first()).toBeVisible();
    await login(page, DEMO_LEARNER.email, DEMO_LEARNER.password);
  });

  test('registration shows validation errors for weak input', async ({ page }) => {
    await page.goto('/register');
    await page.getByLabel('Full name').fill('A');
    await page.getByLabel('Email address').fill('not-an-email');
    await page.getByLabel(/^Password/).fill('short');
    await page.getByRole('button', { name: 'Create my account' }).click();
    await expect(page.getByText(/valid email|Enter a valid/i).first()).toBeVisible();
  });

  test('password reset end to end', async ({ page }) => {
    const email = uniqueEmail('reset');
    await registerAndVerify(page, email);
    await signOut(page);
    await page.goto('/forgot-password');
    await page.getByLabel('Email address').fill(email);
    await page
      .getByRole('button', { name: /Send|reset/i })
      .first()
      .click();
    const token = await lastMailToken(page.request, email);
    await page.goto(`/reset-password?token=${encodeURIComponent(token)}`);
    await page.getByLabel(/^New password/).fill('Another-Str0ng-Passphrase-7');
    await page
      .getByRole('button', { name: /reset|Save|Choose/i })
      .first()
      .click();
    await login(page, email, 'Another-Str0ng-Passphrase-7');
  });

  test('protected pages redirect to sign in and return after login', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login\?next=%2Fdashboard/);
    await page.getByLabel('Email address').fill(DEMO_LEARNER.email);
    await page.getByLabel(/^Password/).fill(DEMO_LEARNER.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test('admin area is closed to learners', async ({ page }) => {
    await login(page, DEMO_LEARNER.email, DEMO_LEARNER.password);
    await page.goto('/admin');
    await expect(page.getByText(/do not have|permission|not authorised|access/i).first()).toBeVisible();
  });
});
