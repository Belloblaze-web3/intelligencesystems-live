import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import type { FastifyInstance, InjectOptions } from 'fastify';
import { buildApp } from '../src/server/app';
import { loadConfig } from '../src/server/config';
import { Database } from '../src/server/db/pool';
import { migrate } from '../src/server/db/migrate';
import { importProgram } from '../src/server/content/import';
import { MemoryMailDriver } from '../src/server/mail/mailer';
import type { UserDto } from '../src/shared/api';

export const ORIGIN = 'http://localhost:5173';
export const TEST_DB_URL = process.env.TEST_DATABASE_URL ?? 'postgres://isa:isa@localhost:5432/isa_test';

export function testConfig(extra: Record<string, string> = {}) {
  return loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: TEST_DB_URL,
    // Local and CI (postgres:16-alpine) test databases usually have no TLS;
    // production mode would otherwise default PG_SSL_MODE to `require`.
    PG_SSL_MODE: process.env.TEST_PG_SSL_MODE ?? 'disable',
    APP_SECRET: 'test-secret-0123456789-abcdefghijklmnop',
    APP_ORIGIN: ORIGIN,
    MAIL_DRIVER: 'memory',
    RATE_LIMIT_DISABLED: 'true',
    TEST_HOOKS_TOKEN: 'test-hooks-token',
    ...extra,
  });
}

export interface Harness {
  app: FastifyInstance;
  db: Database;
  config: ReturnType<typeof testConfig>;
  mailer: MemoryMailDriver;
}

export async function setupHarness(extra: Record<string, string> = {}): Promise<Harness> {
  const config = testConfig(extra);
  const db = new Database(config);
  await db.query('DROP SCHEMA public CASCADE');
  await db.query('CREATE SCHEMA public');
  await migrate(db, path.resolve('migrations'));
  const app = await buildApp({ config, db, webDistDir: null });
  await app.ctx.credentials.init();
  return { app, db, config, mailer: app.ctx.mailer as MemoryMailDriver };
}

export async function teardownHarness(h: Harness): Promise<void> {
  await h?.app?.close();
  await h?.db?.close();
}

export async function seedSampleProgram(
  h: Harness,
  options: { status?: 'published' | 'draft' | 'review'; reviewed?: boolean } = {},
) {
  const content = parse(readFileSync(path.resolve('tests/fixtures/program.yaml'), 'utf8'));
  return importProgram(h.db, content, {
    status: options.status ?? 'published',
    reviewed: options.reviewed ?? false,
  });
}

export interface Authed {
  cookie: string;
  csrf: string;
  user: UserDto;
}

export function cookieOf(res: { headers: Record<string, unknown> }): string {
  const raw = res.headers['set-cookie'];
  const header = Array.isArray(raw) ? String(raw[0]) : String(raw ?? '');
  return header.split(';')[0] ?? '';
}

export function authHeaders(auth?: Pick<Authed, 'cookie' | 'csrf'> | null): Record<string, string> {
  const headers: Record<string, string> = { origin: ORIGIN };
  if (auth) {
    headers.cookie = auth.cookie;
    headers['x-csrf-token'] = auth.csrf;
  }
  return headers;
}

export function api(
  h: Harness,
  auth: Pick<Authed, 'cookie' | 'csrf'> | null,
  method: InjectOptions['method'],
  url: string,
  payload?: unknown,
  extraHeaders: Record<string, string> = {},
) {
  const options: InjectOptions = { method, url, headers: { ...authHeaders(auth), ...extraHeaders } };
  if (payload !== undefined) options.payload = payload as InjectOptions['payload'];
  return h.app.inject(options);
}

export const PASSWORD = 'Correct-Horse-Battery-9';
export const NEW_PASSWORD = 'Another-Str0ng-Passphrase';

export async function register(
  h: Harness,
  email = 'learner@example.com',
  password = PASSWORD,
  name = 'Learner One',
): Promise<Authed> {
  const res = await api(h, null, 'POST', '/api/v1/auth/register', {
    name,
    email,
    password,
    acceptTerms: true,
    acceptPrivacy: true,
  });
  assert.equal(res.statusCode, 201, res.body);
  const body = res.json() as { user: UserDto; csrfToken: string };
  return { cookie: cookieOf(res), csrf: body.csrfToken, user: body.user };
}

export async function flushMail(h: Harness): Promise<void> {
  await h.app.ctx.outbox.processDue(100);
}

export function tokenFromText(text: string): string | null {
  const match = /[?&]token=([A-Za-z0-9_\-%]+)/.exec(text);
  return match ? decodeURIComponent(match[1]!) : null;
}

export async function lastMailToken(h: Harness, email: string): Promise<string> {
  await flushMail(h);
  const mail = h.mailer.lastTo(email);
  assert.ok(mail, `expected an e-mail for ${email}`);
  const token = tokenFromText(mail.text);
  assert.ok(token, 'expected a token in the e-mail');
  return token;
}

export async function verify(h: Harness, auth: Authed): Promise<Authed> {
  const token = await lastMailToken(h, auth.user.email);
  const res = await api(h, auth, 'POST', '/api/v1/auth/verify-email', { token });
  assert.equal(res.statusCode, 200, res.body);
  return { ...auth, user: (res.json() as { user: UserDto }).user };
}

export async function login(h: Harness, email = 'learner@example.com', password = PASSWORD): Promise<Authed> {
  const res = await api(h, null, 'POST', '/api/v1/auth/login', { email, password });
  assert.equal(res.statusCode, 200, res.body);
  const body = res.json() as { user: UserDto; csrfToken: string };
  return { cookie: cookieOf(res), csrf: body.csrfToken, user: body.user };
}

export async function registerVerified(
  h: Harness,
  email = 'learner@example.com',
  name = 'Learner One',
): Promise<Authed> {
  const auth = await register(h, email, PASSWORD, name);
  return verify(h, auth);
}

export async function createStaff(
  h: Harness,
  role: 'admin' | 'instructor' | 'owner' = 'admin',
  email = `${role}@example.com`,
): Promise<Authed> {
  const auth = await registerVerified(h, email, `${role} user`);
  await h.db.query('UPDATE users SET role = $2 WHERE id = $1', [auth.user.id, role]);
  return auth;
}

export async function enroll(h: Harness, auth: Authed, slug = 'sample-program') {
  const res = await api(h, auth, 'POST', `/api/v1/programs/${slug}/enroll`);
  assert.equal(res.statusCode, 201, res.body);
  return res.json();
}

export async function programDetail(h: Harness, auth: Authed | null, slug = 'sample-program') {
  const res = await api(h, auth, 'GET', `/api/v1/programs/${slug}`);
  assert.equal(res.statusCode, 200, res.body);
  return res.json() as import('../src/shared/api').ProgramDetailDto;
}

export async function lessonIds(
  h: Harness,
  programSlug = 'sample-program',
  level?: string,
): Promise<{ id: string; slug: string; kind: string; level: string; moduleId: string }[]> {
  const rows = await h.db.many<{ id: string; slug: string; kind: string; level: string; module_id: string }>(
    'SELECT l.id, l.slug, l.kind, lv.level, l.module_id FROM lessons l JOIN modules m ON m.id = l.module_id JOIN levels lv ON lv.id = m.level_id JOIN programs p ON p.id = lv.program_id WHERE p.slug = $1 AND ($2::text IS NULL OR lv.level = $2) ORDER BY lv.level, m.sort_order, l.sort_order',
    [programSlug, level ?? null],
  );
  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    kind: row.kind,
    level: row.level,
    moduleId: row.module_id,
  }));
}

/** Passes every quiz, test and exam in a level (or the whole program when no level is given). */
export async function passAllQuizzes(h: Harness, auth: Authed, level?: string): Promise<void> {
  const quizzes = level
    ? await h.db.many<{ id: string }>(
        `SELECT q.id FROM quizzes q WHERE q.level_id IN (SELECT id FROM levels WHERE program_id = (SELECT id FROM programs WHERE slug = 'sample-program') AND level = $1)
           OR q.module_id IN (SELECT m.id FROM modules m JOIN levels lv ON lv.id = m.level_id WHERE lv.program_id = (SELECT id FROM programs WHERE slug = 'sample-program') AND lv.level = $1)`,
        [level],
      )
    : await h.db.many<{ id: string }>(
        `SELECT q.id FROM quizzes q WHERE q.program_id = (SELECT id FROM programs WHERE slug = 'sample-program')
           OR q.level_id IN (SELECT id FROM levels WHERE program_id = (SELECT id FROM programs WHERE slug = 'sample-program'))
           OR q.module_id IN (SELECT m.id FROM modules m JOIN levels lv ON lv.id = m.level_id WHERE lv.program_id = (SELECT id FROM programs WHERE slug = 'sample-program'))`,
      );
  for (const quiz of quizzes) {
    const res = await api(h, auth, 'POST', `/api/v1/quizzes/${quiz.id}/attempts`, {
      answers: await correctAnswers(h, quiz.id),
    });
    if (res.statusCode === 400) {
      // Attempts already used: fine as long as the assessment was already passed.
      const passed = await h.db.one(
        'SELECT 1 FROM quiz_attempts WHERE user_id = $1 AND quiz_id = $2 AND passed = true',
        [auth.user.id, quiz.id],
      );
      assert.ok(passed, res.body);
      continue;
    }
    assert.equal(res.statusCode, 201, res.body);
    assert.equal((res.json() as { passed: boolean }).passed, true, res.body);
  }
}

/** 100% completion: every lesson completed and every quiz, test and exam passed. */
export async function completeAll(h: Harness, auth: Authed, level?: string): Promise<void> {
  for (const lesson of await lessonIds(h, 'sample-program', level)) {
    const res = await api(h, auth, 'POST', `/api/v1/lessons/${lesson.id}/complete`, {});
    assert.equal(res.statusCode, 200, res.body);
  }
  await passAllQuizzes(h, auth, level);
}

export async function correctAnswers(h: Harness, quizId: string): Promise<Record<string, string[]>> {
  const rows = await h.db.many<{ question_id: string; id: string }>(
    'SELECT qo.question_id, qo.id FROM question_options qo JOIN questions q ON q.id = qo.question_id WHERE q.quiz_id = $1 AND qo.is_correct = true',
    [quizId],
  );
  const answers: Record<string, string[]> = {};
  for (const row of rows) (answers[row.question_id] ??= []).push(row.id);
  return answers;
}

export async function examIdForLevel(h: Harness, levelId: string): Promise<string> {
  const row = await h.db.one<{ id: string }>('SELECT id FROM quizzes WHERE level_id = $1', [levelId]);
  assert.ok(row, 'expected a level exam');
  return row.id;
}
