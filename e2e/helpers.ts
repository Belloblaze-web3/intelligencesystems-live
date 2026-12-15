import { expect, type APIRequestContext, type Page } from '@playwright/test';

export const TEST_TOKEN = 'e2e-token';
export const DEMO_LEARNER = { email: 'learner@example.com', password: 'Learner-demo-2026!' };
export const DEMO_ADMIN = { email: 'admin@example.com', password: 'Admin-Password-2026!' };

export function uniqueEmail(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
}

/** Reads the most recent memory-driver email for an address and returns the first token found in it. */
export async function lastMailToken(request: APIRequestContext, to: string): Promise<string> {
  let text = '';
  await expect
    .poll(
      async () => {
        const res = await request.get(`/api/v1/test/last-mail?to=${encodeURIComponent(to)}`, {
          headers: { 'x-test-token': TEST_TOKEN },
        });
        if (!res.ok()) return '';
        const body = (await res.json()) as { to: string; text: string; subject: string };
        text = body.text ?? '';
        return text;
      },
      { timeout: 15_000, message: `waiting for an email to ${to}` },
    )
    .toContain('token=');
  const match = /[?&]token=([A-Za-z0-9_%-]+)/.exec(text);
  if (!match) throw new Error(`No token in email to ${to}`);
  return decodeURIComponent(match[1]!);
}

export async function login(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel(/^Password/).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

export async function registerAndVerify(
  page: Page,
  email: string,
  name = 'End To End Learner',
): Promise<void> {
  await page.goto('/register');
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel(/^Password/).fill('Correct-Horse-Battery-9');
  await page.getByLabel(/I accept the Terms of Service/).check();
  await page.getByLabel(/I accept the Privacy Policy/).check();
  await page.getByRole('button', { name: 'Create my account' }).click();
  const token = await lastMailToken(page.request, email);
  await page.goto(`/verify-email?token=${encodeURIComponent(token)}`);
  await expect(page.getByText(/verified|Welcome/i).first()).toBeVisible();
}

export async function signOut(page: Page): Promise<void> {
  await page.locator('.account-trigger').click();
  await page.getByRole('button', { name: /Sign out/ }).click();
  await expect(page).toHaveURL(/\/(login)?$/);
}

export async function expectNoConsoleErrors(page: Page, action: () => Promise<void>): Promise<void> {
  const errors: string[] = [];
  const handler = (message: { type(): string; text(): string }) => {
    if (message.type() === 'error') errors.push(message.text());
  };
  page.on('console', handler);
  page.on('pageerror', (error) => errors.push(error.message));
  await action();
  page.off('console', handler);
  const relevant = errors.filter(
    (text) => !/favicon|Failed to load resource: the server responded with a status of 40[134]/i.test(text),
  );
  expect(relevant, `console errors: ${relevant.join(' | ')}`).toEqual([]);
}
