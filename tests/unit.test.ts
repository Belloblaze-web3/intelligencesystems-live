import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { hashPassword, randomToken, safeEqual, verifyPassword, dummyVerify } from '../src/server/lib/crypto';
import { loadConfig } from '../src/server/config';
import { passwordStrength, passwordSchema, fieldErrors } from '../src/shared/validation';
import { contentProgramSchema, validateProgramContent } from '../src/shared/content';
import { badgeSvg } from '../src/server/content/badge-images';
import * as templates from '../src/server/mail/templates';
import { z } from 'zod';

describe('password hashing', () => {
  it('hashes and verifies with scrypt and a random salt', async () => {
    const hash = await hashPassword('Correct-Horse-Battery-9');
    expect(hash.startsWith('scrypt$32768$8$1$')).toBe(true);
    expect(await verifyPassword('Correct-Horse-Battery-9', hash)).toBe(true);
    expect(await verifyPassword('wrong-password-12345', hash)).toBe(false);
    expect(await hashPassword('Correct-Horse-Battery-9')).not.toBe(hash);
  });
  it('rejects malformed stored hashes without throwing', async () => {
    expect(await verifyPassword('x', 'not-a-hash')).toBe(false);
    expect(await verifyPassword('x', null)).toBe(false);
    expect(await verifyPassword('x', 'scrypt$1$2$3$4')).toBe(false);
  });
  it('dummyVerify completes (used to equalise timing)', async () => {
    await expect(dummyVerify()).resolves.toBeUndefined();
  });
});

describe('tokens and comparisons', () => {
  it('creates URL-safe random tokens', () => {
    const token = randomToken(32);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken(32)).not.toBe(token);
  });
  it('compares strings safely', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});

describe('password policy', () => {
  it('accepts strong passphrases', () => {
    expect(passwordSchema.safeParse('Correct-Horse-Battery-9').success).toBe(true);
    expect(passwordStrength('Correct-Horse-Battery-9')).toBeGreaterThanOrEqual(3);
  });
  it('rejects short, common and low-diversity passwords', () => {
    expect(passwordSchema.safeParse('short').success).toBe(false);
    expect(passwordSchema.safeParse('passwordpassword').success).toBe(false);
    expect(passwordSchema.safeParse('aaaaaaaaaaaaaa').success).toBe(false);
  });
  it('maps zod issues to field errors', () => {
    const schema = z.object({ email: z.string().email('Bad email') });
    const result = schema.safeParse({ email: 'nope' });
    expect(result.success).toBe(false);
    if (!result.success) expect(fieldErrors(result.error).email).toBe('Bad email');
  });
});

describe('content schema', () => {
  const raw = parse(readFileSync('tests/fixtures/program.yaml', 'utf8'));
  it('accepts the template program with three levels', () => {
    const parsed = contentProgramSchema.parse(raw);
    expect(parsed.levels.map((level) => level.level)).toEqual(['beginner', 'intermediate', 'expert']);
    expect(validateProgramContent(parsed)).toEqual([]);
  });
  it('rejects duplicate levels', () => {
    const copy = structuredClone(raw);
    copy.levels[1].level = 'beginner';
    const parsed = contentProgramSchema.parse(copy);
    expect(validateProgramContent(parsed).join(' ')).toMatch(/Duplicate level/);
  });
  it('requires exactly one correct option for single-choice questions', () => {
    const copy = structuredClone(raw);
    copy.levels[0].modules[0].quiz.questions[0].options = [
      { label: 'a', correct: true },
      { label: 'b', correct: true },
      { label: 'c', correct: false },
    ];
    expect(contentProgramSchema.safeParse(copy).success).toBe(false);
  });
  it('rejects too-short lesson content', () => {
    const copy = structuredClone(raw);
    copy.levels[0].modules[0].lessons[0].content_md = 'Too short.';
    expect(contentProgramSchema.safeParse(copy).success).toBe(false);
  });
});

describe('email templates', () => {
  it('escapes user-supplied names in HTML', () => {
    const mail = templates.verifyEmail('<script>alert(1)</script>', 'https://academy.test/verify?token=abc');
    expect(mail.html).not.toContain('<script>alert');
    expect(mail.html).toContain('&lt;script&gt;');
    expect(mail.text).toContain('https://academy.test/verify?token=abc');
  });
  it('builds mail messages with html and text parts', () => {
    const message = templates.toMailMessage(
      'a@example.com',
      templates.welcomeEmail('Ada', 'https://academy.test/dashboard'),
      'https://academy.test',
    );
    expect(message.to).toBe('a@example.com');
    expect(message.html).toContain('<!doctype html>');
    expect(message.text.length).toBeGreaterThan(20);
  });
});

describe('config validation', () => {
  it('rejects production without database, secret or https origin', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow();
    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://x',
        APP_SECRET: 'short',
        APP_ORIGIN: 'http://insecure.test',
      }),
    ).toThrow();
  });
  it('forbids test hooks in production', () => {
    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://x',
        APP_SECRET: 'x'.repeat(40),
        APP_ORIGIN: 'https://academy.test',
        TEST_HOOKS_TOKEN: 'nope',
      }),
    ).toThrow(/TEST_HOOKS_TOKEN/);
  });
  it('defaults to a safe development configuration', () => {
    const config = loadConfig({});
    expect(config.isProd).toBe(false);
    expect(config.mail.driver).toBe('console');
    expect(config.pgSslMode).toBe('disable');
  });
});

describe('badge artwork', () => {
  it('generates deterministic, escaped SVG', () => {
    const svg = badgeSvg({ name: 'First <Script>', kind: 'module', slug: 'first-script' });
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).not.toContain('<Script>');
    expect(svg).toContain('&lt;Script&gt;');
    expect(badgeSvg({ name: 'First <Script>', kind: 'module', slug: 'first-script' })).toBe(svg);
  });
});

describe('safeNextPath', () => {
  it('allows same-site paths and blocks redirect tricks', async () => {
    const { safeNextPath } = await import('../src/shared/validation');
    expect(safeNextPath('/programs/python-programming')).toBe('/programs/python-programming');
    expect(safeNextPath('/admin?tab=users')).toBe('/admin?tab=users');
    for (const bad of [
      'https://evil.example',
      '//evil.example',
      '/\\evil.example',
      '/\\\\evil.example',
      'javascript:alert(1)',
      ' /x',
      '',
      null,
      undefined,
    ]) {
      expect(safeNextPath(bad as string | null | undefined)).toBe('/dashboard');
    }
  });
});

describe('loadConfig', () => {
  it('treats empty-string variables as unset (Render clears vars by saving blank)', () => {
    const config = loadConfig({
      NODE_ENV: 'production',
      APP_ORIGIN: 'https://academy.example.org',
      APP_SECRET: 'x'.repeat(40),
      DATABASE_URL: 'postgres://u:p@h/db',
      BOOTSTRAP_OWNER_EMAIL: '',
      BOOTSTRAP_OWNER_PASSWORD: '',
      RESEND_API_KEY: '',
      TRUST_PROXY: '',
    } as NodeJS.ProcessEnv);
    expect(config.bootstrapOwnerEmail).toBeUndefined();
    expect(config.bootstrapOwnerPassword).toBeUndefined();
    expect(config.mail.resendApiKey).toBeUndefined();
    expect(config.trustProxy).toBe(true);
    expect(config.appOrigin).toBe('https://academy.example.org');
  });
});
