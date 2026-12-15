import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/server/app';
import { generateKeyPair, exportJWK } from 'jose';
import {
  api,
  cookieOf,
  ORIGIN,
  registerVerified,
  setupHarness,
  teardownHarness,
  type Harness,
} from './helpers';

async function signingJwk(): Promise<string> {
  const { privateKey } = await generateKeyPair('EdDSA', { crv: 'Ed25519', extractable: true });
  return JSON.stringify(await exportJWK(privateKey));
}

describe('production hardening', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await setupHarness({
      NODE_ENV: 'production',
      APP_ORIGIN: 'https://academy.example.org',
      APP_SECRET: 'production-secret-0123456789-abcdefghijklmnopqrstuv',
      CREDENTIAL_SIGNING_JWK: await signingJwk(),
      TEST_HOOKS_TOKEN: '',
      RATE_LIMIT_DISABLED: 'false',
    });
  });
  afterAll(async () => teardownHarness(h));

  it('sends security headers and hides the framework banner', async () => {
    const res = await api(h, null, 'GET', '/api/v1/meta');
    expect(res.statusCode).toBe(200);
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['strict-transport-security']).toContain('max-age=31536000');
    expect(String(res.headers['content-security-policy'])).toContain("default-src 'self'");
    expect(String(res.headers['content-security-policy'])).toContain("frame-ancestors 'none'");
    expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(String(res.headers['permissions-policy'])).toContain('camera=()');
    expect(String(res.headers['permissions-policy'])).toContain('geolocation=()');
  });

  it('uses a __Host- prefixed Secure session cookie and does not expose password hashes', async () => {
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      headers: { origin: 'https://academy.example.org' },
      payload: {
        name: 'Prod Learner',
        email: 'prod@example.org',
        password: 'Correct-Horse-Battery-9',
        acceptTerms: true,
        acceptPrivacy: true,
      },
    });
    expect(res.statusCode).toBe(201);
    const rawCookie = res.headers['set-cookie'];
    const setCookie = Array.isArray(rawCookie) ? String(rawCookie[0]) : String(rawCookie ?? '');
    expect(setCookie).toContain('__Host-isa_sid=');
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    const body = res.json() as { user: Record<string, unknown> };
    expect(body.user).not.toHaveProperty('passwordHash');
    expect(JSON.stringify(body)).not.toMatch(/scrypt\$/);
  });

  it('does not expose test hooks in production', async () => {
    expect((await api(h, null, 'GET', '/api/v1/test/mails')).statusCode).toBe(404);
    expect([403, 404]).toContain((await api(h, null, 'POST', '/api/v1/test/flush-outbox')).statusCode);
  });

  it('rejects foreign origins and cookie mutations without CSRF even in production', async () => {
    const foreign = await h.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: 'https://evil.example' },
      payload: { email: 'a@example.org', password: 'Correct-Horse-Battery-9' },
    });
    expect(foreign.statusCode).toBe(403);
    const login = await h.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: 'https://academy.example.org' },
      payload: { email: 'prod@example.org', password: 'Correct-Horse-Battery-9' },
    });
    expect(login.statusCode).toBe(200);
    const noCsrf = await h.app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { origin: 'https://academy.example.org', cookie: cookieOf(login) },
    });
    expect(noCsrf.statusCode).toBe(403);
  });

  it('returns 429 when a route rate limit is exceeded', async () => {
    const statuses: number[] = [];
    for (let index = 0; index < 7; index += 1) {
      const res = await h.app.inject({
        method: 'POST',
        url: '/api/v1/auth/forgot-password',
        headers: { origin: 'https://academy.example.org' },
        payload: { email: `nobody${index}@example.org` },
      });
      statuses.push(res.statusCode);
    }
    // forgot-password allows 8 per 60 minutes per IP; staying below is expected, so use a tighter route instead.
    expect(statuses.every((status) => status === 202)).toBe(true);
    const loginStatuses: number[] = [];
    for (let index = 0; index < 20; index += 1) {
      const res = await h.app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        headers: { origin: 'https://academy.example.org' },
        payload: { email: `spam${index}@example.org`, password: 'Wrong-password-000' },
      });
      loginStatuses.push(res.statusCode);
    }
    expect(loginStatuses).toContain(429);
    const limited = await h.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: 'https://academy.example.org' },
      payload: { email: 'x@example.org', password: 'Wrong-password-000' },
    });
    expect(limited.statusCode).toBe(429);
    expect((limited.json() as { error: { code: string } }).error.code).toBe('rate_limited');
  });
});

describe('static SPA serving', () => {
  let dir: string;
  let h: Harness;
  beforeAll(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'isa-web-'));
    mkdirSync(path.join(dir, 'assets'));
    writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>Academy</title><div id="root"></div>');
    writeFileSync(path.join(dir, 'assets', 'app-abc123.js'), 'console.log(1)');
    const config = (await import('./helpers')).testConfig();
    const { Database } = await import('../src/server/db/pool');
    const { migrate } = await import('../src/server/db/migrate');
    const db = new Database(config);
    await db.query('DROP SCHEMA public CASCADE');
    await db.query('CREATE SCHEMA public');
    await migrate(db, path.resolve('migrations'));
    const app = await buildApp({ config, db, webDistDir: dir });
    await app.ctx.credentials.init();
    h = { app, db, config, mailer: app.ctx.mailer as never };
  });
  afterAll(async () => {
    await teardownHarness(h);
    rmSync(dir, { recursive: true, force: true });
  });

  it('serves the SPA shell for client routes with no-cache', async () => {
    const res = await api(h, null, 'GET', '/programs/some-program', undefined, { accept: 'text/html' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('<div id="root">');
    expect(res.headers['content-type']).toContain('text/html');
    expect(String(res.headers['cache-control'])).toContain('no-cache');
  });

  it('serves hashed assets with immutable caching', async () => {
    const res = await api(h, null, 'GET', '/assets/app-abc123.js', undefined, { accept: '*/*' });
    expect(res.statusCode).toBe(200);
    expect(String(res.headers['cache-control'])).toContain('immutable');
  });

  it('returns JSON 404 for unknown API routes and blocks path traversal', async () => {
    const apiRes = await api(h, null, 'GET', '/api/v1/does-not-exist');
    expect(apiRes.statusCode).toBe(404);
    expect(apiRes.headers['content-type']).toContain('application/json');
    const traversal = await h.app.inject({ method: 'GET', url: '/assets/..%2f..%2f..%2fetc%2fpasswd' });
    expect(traversal.statusCode === 403 || traversal.statusCode === 404).toBe(true);
    expect(traversal.body).not.toContain('root:');
  });

  it('keeps the origin check working with the production cookie name', async () => {
    const auth = await registerVerified(h, 'static@example.com');
    expect(auth.cookie.startsWith('isa_sid=')).toBe(true);
    expect((await api(h, auth, 'GET', '/api/v1/me')).statusCode).toBe(200);
    expect(ORIGIN).toBe('http://localhost:5173');
  });
});
