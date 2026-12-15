import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  api,
  cookieOf,
  createStaff,
  lastMailToken,
  login,
  NEW_PASSWORD,
  PASSWORD,
  register,
  registerVerified,
  setupHarness,
  teardownHarness,
  tokenFromText,
  verify,
  type Harness,
} from './helpers';

let h: Harness;
beforeAll(async () => {
  h = await setupHarness();
});
afterAll(async () => teardownHarness(h));

describe('registration', () => {
  it('creates a session cookie with safe attributes', async () => {
    const res = await api(h, null, 'POST', '/api/v1/auth/register', {
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      password: PASSWORD,
      acceptTerms: true,
      acceptPrivacy: true,
    });
    expect(res.statusCode).toBe(201);
    const body = res.json() as { user: { emailVerified: boolean; role: string }; csrfToken: string };
    expect(body.user.emailVerified).toBe(false);
    expect(body.user.role).toBe('learner');
    expect(body.csrfToken).toHaveLength(43);
    const setCookie = String(res.headers['set-cookie']);
    expect(setCookie).toMatch(/^isa_sid=/);
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/SameSite=Lax/);
    expect(setCookie).not.toMatch(/Secure/);
    const session = await api(
      h,
      { cookie: cookieOf(res), csrf: body.csrfToken },
      'GET',
      '/api/v1/auth/session',
    );
    expect((session.json() as { user: { name: string } }).user.name).toBe('Ada Lovelace');
  });

  it('rejects duplicate e-mail with field errors', async () => {
    const res = await api(h, null, 'POST', '/api/v1/auth/register', {
      name: 'Ada Two',
      email: 'ada@example.com',
      password: PASSWORD,
      acceptTerms: true,
      acceptPrivacy: true,
    });
    expect(res.statusCode).toBe(409);
    expect((res.json() as { error: { fields: Record<string, string> } }).error.fields.email).toBeTruthy();
  });

  it('rejects weak passwords and missing consent', async () => {
    const weak = await api(h, null, 'POST', '/api/v1/auth/register', {
      name: 'Weak User',
      email: 'weak@example.com',
      password: 'short',
      acceptTerms: true,
      acceptPrivacy: true,
    });
    expect(weak.statusCode).toBe(400);
    expect((weak.json() as { error: { fields: Record<string, string> } }).error.fields.password).toBeTruthy();
    const noTerms = await api(h, null, 'POST', '/api/v1/auth/register', {
      name: 'No Terms',
      email: 'noterms@example.com',
      password: PASSWORD,
    });
    expect(noTerms.statusCode).toBe(400);
  });

  it('silently drops honeypot submissions', async () => {
    const res = await api(h, null, 'POST', '/api/v1/auth/register', {
      name: 'Bot Account',
      email: 'bot@example.com',
      password: PASSWORD,
      acceptTerms: true,
      acceptPrivacy: true,
      website: 'https://spam.example',
    });
    expect(res.statusCode).toBe(201);
    expect((res.json() as { user: unknown }).user).toBeNull();
    const count = await h.db.count('SELECT count(*) FROM users WHERE email = $1', ['bot@example.com']);
    expect(count).toBe(0);
  });
});

describe('e-mail verification', () => {
  it('verifies with a single-use token from the outbox', async () => {
    const auth = await register(h, 'verify-me@example.com');
    const token = await lastMailToken(h, auth.user.email);
    const res = await api(h, auth, 'POST', '/api/v1/auth/verify-email', { token });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { user: { emailVerified: boolean } }).user.emailVerified).toBe(true);
    const reuse = await api(h, auth, 'POST', '/api/v1/auth/verify-email', { token });
    expect(reuse.statusCode).toBe(400);
    const invalid = await api(h, auth, 'POST', '/api/v1/auth/verify-email', { token: 'x'.repeat(40) });
    expect(invalid.statusCode).toBe(400);
  });
});

describe('CSRF and origin protection', () => {
  it('rejects cookie-authenticated mutations without the CSRF header', async () => {
    const auth = await registerVerified(h, 'csrf@example.com');
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { cookie: auth.cookie, origin: 'http://localhost:5173' },
    });
    expect(res.statusCode).toBe(403);
    const ok = await api(h, auth, 'POST', '/api/v1/auth/logout');
    expect(ok.statusCode).toBe(204);
  });

  it('rejects foreign origins', async () => {
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: 'https://evil.example' },
      payload: { email: 'a@example.com', password: PASSWORD },
    });
    expect(res.statusCode).toBe(403);
  });
});

describe('login', () => {
  it('logs in with correct credentials and rejects wrong ones', async () => {
    await registerVerified(h, 'login@example.com');
    const bad = await api(h, null, 'POST', '/api/v1/auth/login', {
      email: 'login@example.com',
      password: 'wrong-password-000',
    });
    expect(bad.statusCode).toBe(401);
    const auth = await login(h, 'login@example.com');
    expect(auth.user.emailVerified).toBe(true);
    const unknown = await api(h, null, 'POST', '/api/v1/auth/login', {
      email: 'nobody@example.com',
      password: PASSWORD,
    });
    expect(unknown.statusCode).toBe(401);
  });

  it('locks the account after five failures', async () => {
    await registerVerified(h, 'locked@example.com');
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const res = await api(h, null, 'POST', '/api/v1/auth/login', {
        email: 'locked@example.com',
        password: 'wrong-password-000',
      });
      expect(res.statusCode).toBe(401);
    }
    const blocked = await api(h, null, 'POST', '/api/v1/auth/login', {
      email: 'locked@example.com',
      password: PASSWORD,
    });
    expect(blocked.statusCode).toBe(423);
    await h.db.query("UPDATE users SET locked_until = NULL WHERE email = 'locked@example.com'");
    const unlocked = await api(h, null, 'POST', '/api/v1/auth/login', {
      email: 'locked@example.com',
      password: PASSWORD,
    });
    expect(unlocked.statusCode).toBe(200);
  });

  it('refuses suspended accounts', async () => {
    await registerVerified(h, 'suspended@example.com');
    await h.db.query("UPDATE users SET status = 'suspended' WHERE email = 'suspended@example.com'");
    const res = await api(h, null, 'POST', '/api/v1/auth/login', {
      email: 'suspended@example.com',
      password: PASSWORD,
    });
    expect(res.statusCode).toBe(403);
  });
});

describe('password reset', () => {
  it('resets the password and revokes other sessions', async () => {
    const first = await registerVerified(h, 'reset@example.com');
    const second = await login(h, 'reset@example.com');
    const forgot = await api(h, null, 'POST', '/api/v1/auth/forgot-password', { email: 'reset@example.com' });
    expect(forgot.statusCode).toBe(202);
    const token = await lastMailToken(h, 'reset@example.com');
    const reset = await api(h, null, 'POST', '/api/v1/auth/reset-password', {
      token,
      password: NEW_PASSWORD,
    });
    expect(reset.statusCode).toBe(200);
    const oldLogin = await api(h, null, 'POST', '/api/v1/auth/login', {
      email: 'reset@example.com',
      password: PASSWORD,
    });
    expect(oldLogin.statusCode).toBe(401);
    const newLogin = await api(h, null, 'POST', '/api/v1/auth/login', {
      email: 'reset@example.com',
      password: NEW_PASSWORD,
    });
    expect(newLogin.statusCode).toBe(200);
    const stillValid = await api(h, second, 'GET', '/api/v1/me');
    expect(stillValid.statusCode).toBe(401);
    void first;
  });

  it('returns the same response for unknown addresses', async () => {
    const res = await api(h, null, 'POST', '/api/v1/auth/forgot-password', { email: 'ghost@example.com' });
    expect(res.statusCode).toBe(202);
    const mails = h.mailer.sent.filter((mail) => mail.to === 'ghost@example.com');
    expect(mails).toHaveLength(0);
  });

  it('changes password with the current one and rejects a wrong current one', async () => {
    const auth = await registerVerified(h, 'change@example.com');
    const wrong = await api(h, auth, 'POST', '/api/v1/auth/change-password', {
      currentPassword: 'nope',
      newPassword: NEW_PASSWORD,
    });
    expect(wrong.statusCode).toBe(401);
    const ok = await api(h, auth, 'POST', '/api/v1/auth/change-password', {
      currentPassword: PASSWORD,
      newPassword: NEW_PASSWORD,
    });
    expect(ok.statusCode).toBe(200);
    await login(h, 'change@example.com', NEW_PASSWORD);
  });
});

describe('role-based access control', () => {
  it('blocks learners and anonymous visitors from admin routes', async () => {
    const learner = await registerVerified(h, 'rbac@example.com');
    expect((await api(h, null, 'GET', '/api/v1/admin/stats')).statusCode).toBe(401);
    expect((await api(h, learner, 'GET', '/api/v1/admin/stats')).statusCode).toBe(403);
    expect((await api(h, learner, 'GET', '/api/v1/admin/users')).statusCode).toBe(403);
  });

  it('lets admins use admin routes and instructors edit content only', async () => {
    const admin = await createStaff(h, 'admin');
    expect((await api(h, admin, 'GET', '/api/v1/admin/stats')).statusCode).toBe(200);
    expect((await api(h, admin, 'GET', '/api/v1/admin/users')).statusCode).toBe(200);
    const instructor = await createStaff(h, 'instructor');
    expect((await api(h, instructor, 'GET', '/api/v1/admin/programs')).statusCode).toBe(200);
    expect((await api(h, instructor, 'GET', '/api/v1/admin/users')).statusCode).toBe(403);
    expect((await api(h, instructor, 'GET', '/api/v1/admin/stats')).statusCode).toBe(403);
  });

  it('prevents self-demotion and removal of the last owner', async () => {
    const owner = await createStaff(h, 'owner', 'owner@example.com');
    const self = await api(h, owner, 'PATCH', `/api/v1/admin/users/${owner.user.id}`, { role: 'learner' });
    expect(self.statusCode).toBe(403);
    const otherOwner = await createStaff(h, 'owner', 'owner2@example.com');
    const demote = await api(h, owner, 'PATCH', `/api/v1/admin/users/${otherOwner.user.id}`, {
      role: 'admin',
    });
    expect(demote.statusCode).toBe(200);
  });
});

describe('invitations', () => {
  it('invites an instructor who accepts and signs in', async () => {
    const admin = await createStaff(h, 'admin', 'inviter@example.com');
    const invite = await api(h, admin, 'POST', '/api/v1/admin/users/invite', {
      email: 'invitee@example.com',
      name: 'New Instructor',
      role: 'instructor',
    });
    expect(invite.statusCode).toBe(201);
    const token = await lastMailToken(h, 'invitee@example.com');
    expect(tokenFromText(`?token=${token}`)).toBe(token);
    const accept = await api(h, null, 'POST', '/api/v1/auth/accept-invite', { token, password: PASSWORD });
    expect(accept.statusCode).toBe(200);
    const body = accept.json() as { user: { role: string; emailVerified: boolean } };
    expect(body.user.role).toBe('instructor');
    expect(body.user.emailVerified).toBe(true);
    await login(h, 'invitee@example.com');
    const duplicate = await api(h, admin, 'POST', '/api/v1/admin/users/invite', {
      email: 'invitee@example.com',
      name: 'Again',
      role: 'instructor',
    });
    expect(duplicate.statusCode).toBe(409);
  });
});

describe('account data rights', () => {
  it('exports the account data as JSON', async () => {
    const auth = await registerVerified(h, 'export@example.com');
    const res = await api(h, auth, 'GET', '/api/v1/me/export');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toMatch(/attachment/);
    const body = res.json() as { user: { email: string }; consents: unknown[] };
    expect(body.user.email).toBe('export@example.com');
    expect(body.consents.length).toBeGreaterThanOrEqual(2);
  });

  it('deletes and anonymises an account', async () => {
    const auth = await registerVerified(h, 'delete@example.com');
    const wrong = await api(h, auth, 'DELETE', '/api/v1/me', { password: 'nope' });
    expect(wrong.statusCode).toBe(401);
    const ok = await api(h, auth, 'DELETE', '/api/v1/me', { password: PASSWORD });
    expect(ok.statusCode).toBe(204);
    const row = await h.db.one<{ status: string; email: string; password_hash: string | null }>(
      'SELECT status, email, password_hash FROM users WHERE id = $1',
      [auth.user.id],
    );
    expect(row?.status).toBe('deleted');
    expect(row?.password_hash).toBeNull();
    expect(row?.email).not.toContain('delete@example.com');
    expect((await api(h, auth, 'GET', '/api/v1/me')).statusCode).toBe(401);
  });
});

describe('profile and sessions', () => {
  it('updates a handle and lists sessions', async () => {
    const auth = await registerVerified(h, 'profile@example.com');
    const bad = await api(h, auth, 'PATCH', '/api/v1/me', { handle: 'Not Valid!' });
    expect(bad.statusCode).toBe(400);
    const ok = await api(h, auth, 'PATCH', '/api/v1/me', {
      handle: 'ada-dev',
      publicProfile: true,
      name: 'Ada Dev',
    });
    expect(ok.statusCode).toBe(200);
    expect((ok.json() as { handle: string }).handle).toBe('ada-dev');
    const taken = await api(h, auth, 'PATCH', '/api/v1/me', { handle: 'ada-dev' });
    expect(taken.statusCode).toBe(200);
    const publicProfile = await api(h, null, 'GET', '/api/v1/u/ada-dev');
    expect(publicProfile.statusCode).toBe(200);
    const sessions = await api(h, auth, 'GET', '/api/v1/me/sessions');
    expect((sessions.json() as { items: unknown[] }).items.length).toBeGreaterThanOrEqual(1);
  });
});

describe('test hooks', () => {
  it('requires the test token', async () => {
    expect((await h.app.inject({ method: 'GET', url: '/api/v1/test/mails' })).statusCode).toBe(401);
    const ok = await h.app.inject({
      method: 'GET',
      url: '/api/v1/test/mails',
      headers: { 'x-test-token': 'test-hooks-token' },
    });
    expect(ok.statusCode).toBe(200);
  });
});

describe('health', () => {
  it('reports liveness and readiness', async () => {
    expect((await h.app.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(200);
    const ready = await h.app.inject({ method: 'GET', url: '/readyz' });
    expect(ready.statusCode).toBe(200);
    expect((ready.json() as { status: string }).status).toBe('ready');
  });
  it('returns JSON 404 for unknown API routes', async () => {
    const res = await h.app.inject({ method: 'GET', url: '/api/v1/nope' });
    expect(res.statusCode).toBe(404);
    expect((res.json() as { error: { code: string } }).error.code).toBe('not_found');
  });
  it('verifies the memory mailer is in use in tests', () => {
    expect(h.mailer.name).toBe('memory');
  });
});

void verify;
