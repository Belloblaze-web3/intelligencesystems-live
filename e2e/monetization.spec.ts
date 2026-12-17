import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { totp } from '../src/server/lib/totp';
import {
  DEMO_LEARNER,
  expectNoConsoleErrors,
  login,
  registerAndVerify,
  signOut,
  uniqueEmail,
} from './helpers';

test.describe('monetization pages', () => {
  for (const [path, heading] of [
    ['/pricing', /Start free/],
    ['/credentials', /Your progress/],
    ['/cohorts', /Mentor-led|Cohorts/],
    ['/for-employers', /Hire proven builders/],
    ['/refunds', /Refund policy/],
  ] as const) {
    test(`${path} renders`, async ({ page }) => {
      await expectNoConsoleErrors(page, async () => {
        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1 })).toContainText(heading);
      });
    });
  }

  test('credential gallery shows every badge and certificate and opens a full preview @mobile', async ({
    page,
  }) => {
    await page.goto('/credentials');
    await expect(page.locator('#gallery .cred-card').first()).toBeVisible();
    const catalog = (await (await page.request.get('/api/v1/credential-catalog')).json()) as {
      courses: { credentials: { kind: string }[] }[];
    };
    const tracks = catalog.courses.flatMap((course) => course.credentials);
    const countOf = (kinds: string[]) => tracks.filter((track) => kinds.includes(track.kind)).length;
    const allTab = page.getByRole('tab', { name: /All credentials/ });
    await expect(allTab).toContainText(String(tracks.length));
    await expect(page.getByRole('tab', { name: /^Badges/ })).toContainText(String(countOf(['badge'])));
    await page.getByRole('tab', { name: /Associate certificates/ }).click();
    await expect(page.getByRole('tabpanel').locator('.cred-card.is-cert')).toHaveCount(
      Math.min(12, countOf(['associate'])),
    );
    const card = page.locator('#gallery .cred-card').first();
    await expect(card).toContainText('Associate certificate');
    await card.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('img', { name: /Associate certificate/i }).first()).toBeVisible();
    await expect(dialog).toContainText('Preview · not yet issued');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await page.getByRole('tab', { name: /^Badges/ }).click();
    await expect(page.locator('#gallery .cred-card.is-badge').first()).toBeVisible();
    await page.getByRole('tab', { name: /Certificates of completion/ }).click();
    await expect(page.getByRole('tabpanel').locator('.cred-card').first()).toContainText(
      'Certificate of completion',
    );
    await page.getByRole('tab', { name: /Expert certificates/ }).click();
    await expect(page.getByRole('tabpanel').locator('.cred-card').first()).toBeVisible();
    await expect(page.locator('#gallery')).not.toHaveCount(0);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test('curriculum filters programs by credential tier', async ({ page }) => {
    await expectNoConsoleErrors(page, async () => {
      const catalog = (await (await page.request.get('/api/v1/programs?limit=50')).json()) as {
        items: { credentialTier: string }[];
      };
      const expertCount = catalog.items.filter((p) => p.credentialTier === 'expert').length;
      const badgeCount = catalog.items.filter((p) => p.credentialTier === 'badge').length;
      expect(expertCount).toBeGreaterThan(0);
      await page.goto('/programs');
      await expect(page.locator('.program-card').first()).toBeVisible();
      await page.getByRole('button', { name: 'Expert certificate' }).click();
      await expect(page.locator('.program-card.cred-expert')).toHaveCount(expertCount);
      await expect(page.locator('.cred-ribbon').first()).toBeVisible();
      await page.getByRole('button', { name: 'Skill badges' }).click();
      await expect(page.locator('.program-card')).toHaveCount(badgeCount);
      await expect(page.locator('.program-card.cred-badge')).toHaveCount(badgeCount);
    });
  });

  test('pricing shows the free, Pro and expert tiers with the internship pack price', async ({ page }) => {
    await page.goto('/pricing');
    await expect(page.getByRole('heading', { name: 'Learn', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Pro', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Expert certificate', exact: true })).toBeVisible();
    await expect(page.getByText(/₦15,000/).first()).toBeVisible();
    await page.getByRole('button', { name: /Annual/ }).click();
    await expect(page.getByText(/\$39\.00/).first()).toBeVisible();
  });

  test('credentials page shows the four tiers and links to verification', async ({ page }) => {
    await page.goto('/credentials');
    for (const tier of [
      'Digital badges',
      'Certificates of completion',
      'Associate certificates',
      'Expert certificates',
    ]) {
      await expect(page.getByRole('heading', { name: tier, exact: true })).toBeVisible();
    }
    await expect(page.getByRole('link', { name: /Verify a credential/ }).first()).toHaveAttribute(
      'href',
      '/verify',
    );
    await expect(page.getByText(/ISA-P-2026-XXXXXXXXXX/).first()).toBeVisible();
  });

  for (const path of ['/pricing', '/credentials', '/for-employers', '/refunds']) {
    test(`accessibility: ${path} has no serious or critical axe violations`, async ({ page }) => {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      const serious = results.violations.filter((violation) =>
        ['serious', 'critical'].includes(violation.impact ?? ''),
      );
      expect(serious.map((violation) => `${violation.id} (${violation.nodes.length})`)).toEqual([]);
    });
  }
});

test.describe('learner billing and security', () => {
  test('dashboard exposes billing, offers, USDT and two-factor panels', async ({ page }) => {
    const email = uniqueEmail('billing');
    await registerAndVerify(page, email, 'Billing Learner');
    await page.goto('/dashboard');
    await expect(page.getByRole('heading', { name: 'Free', exact: true })).toBeVisible();
    await page.getByRole('button', { name: /^Billing$/ }).click();
    await expect(page.getByRole('heading', { name: /Your plan and payments/ })).toBeVisible();
    await page.getByRole('button', { name: /^Offers$/ }).click();
    await expect(page.getByRole('heading', { name: /Offers and placements/ })).toBeVisible();
    await page.getByRole('button', { name: /^Usdt$/i }).click();
    await expect(page.getByRole('heading', { name: /Credential payments/ })).toBeVisible();
    await page.getByRole('button', { name: /^Security$/ }).click();
    await expect(page.getByRole('heading', { name: 'Two-factor authentication' })).toBeVisible();
    await expect(page.getByText('Start setup')).toBeVisible();
    await page.goto('/pro');
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Free|Pro/);
  });

  test('MFA is required at login after enrolment and a TOTP code completes sign-in', async ({ page }) => {
    const email = uniqueEmail('mfa');
    await registerAndVerify(page, email, 'Mfa Learner');
    const session = await page.request.get('/api/v1/auth/session');
    const csrf = ((await session.json()) as { csrfToken: string }).csrfToken;
    const setup = await page.request.post('/api/v1/me/mfa/setup', {
      data: { password: 'Correct-Horse-Battery-9' },
      headers: { 'x-csrf-token': csrf },
    });
    expect(setup.ok()).toBeTruthy();
    const { secret } = (await setup.json()) as { secret: string };
    const verified = await page.request.post('/api/v1/me/mfa/verify', {
      data: { code: totp(secret) },
      headers: { 'x-csrf-token': csrf },
    });
    expect(verified.ok()).toBeTruthy();

    await signOut(page);
    await page.goto('/login');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel(/^Password/).fill('Correct-Horse-Battery-9');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByLabel('Authenticator code')).toBeVisible();
    await page.getByLabel('Authenticator code').fill(totp(secret, Date.now() + 30_000));
    await page.getByRole('button', { name: 'Verify and sign in' }).click();
    await expect(page).toHaveURL(/\/dashboard/);
  });
});

test('demo learner can open the billing page', async ({ page }) => {
  await login(page, DEMO_LEARNER.email, DEMO_LEARNER.password);
  await page.goto('/pro');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});
