import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  api,
  createStaff,
  flushMail,
  register,
  seedSampleProgram,
  setupHarness,
  teardownHarness,
  type Authed,
  type Harness,
} from './helpers';
import type { AdminStatsDto, OutboxEntryDto, UserDto } from '../src/shared/api';

let h: Harness;

beforeAll(async () => {
  h = await setupHarness();
  await seedSampleProgram(h);
});
afterAll(async () => teardownHarness(h));

interface PageOf<T> {
  items: T[];
  total: number;
}

describe('email verification without a working mail provider', () => {
  it('lets staff copy the verification link from the outbox and the learner verify with it', async () => {
    const admin = await createStaff(h, 'admin', 'staff-verify@example.com');
    const learner = await register(h, 'copy-link@example.com', 'Correct-Horse-Battery-9', 'Copy Link');
    await flushMail(h);

    const list = (await (
      await api(h, admin, 'GET', '/api/v1/admin/outbox?pageSize=50')
    ).json()) as PageOf<OutboxEntryDto>;
    const entry = list.items.find((item) => item.recipient === learner.user.email);
    expect(entry).toBeDefined();

    const detail = await api(h, admin, 'GET', `/api/v1/admin/outbox/${entry!.id}`);
    expect(detail.statusCode).toBe(200);
    const body = detail.json() as OutboxEntryDto;
    expect(body.actionUrl).toMatch(/\/verify-email\?token=/);
    expect(body.bodyText).toContain('verify-email');

    // The same link a learner would receive in their inbox works without any mail delivery.
    const token = new URL(body.actionUrl!).searchParams.get('token')!;
    const verified = await api(h, learner, 'POST', '/api/v1/auth/verify-email', { token });
    expect(verified.statusCode).toBe(200);
    expect((verified.json() as { user: UserDto }).user.emailVerified).toBe(true);
  });

  it('lets staff resend a verification email and mark an address verified', async () => {
    const admin = await createStaff(h, 'admin', 'staff-resend@example.com');
    const learner = await register(h, 'resend@example.com', 'Correct-Horse-Battery-9', 'Resend Me');
    expect(learner.user.emailVerified).toBe(false);

    const resent = await api(h, admin, 'POST', `/api/v1/admin/users/${learner.user.id}/resend-verification`);
    expect(resent.statusCode).toBe(200);
    expect((resent.json() as { ok: boolean }).ok).toBe(true);

    const marked = await api(h, admin, 'PATCH', `/api/v1/admin/users/${learner.user.id}`, {
      verifyEmail: true,
    });
    expect(marked.statusCode).toBe(200);
    const me = await api(h, learner, 'GET', '/api/v1/me');
    expect((me.json() as UserDto).emailVerified).toBe(true);

    // Verified learners can enrol.
    const enrolled = await api(h, learner, 'POST', '/api/v1/programs/sample-program/enroll');
    expect(enrolled.statusCode).toBe(201);

    // A learner cannot verify themselves through the admin route.
    const other = await register(h, 'self-verify@example.com', 'Correct-Horse-Battery-9', 'Self Verify');
    const denied = await api(h, other, 'PATCH', `/api/v1/admin/users/${other.user.id}`, {
      verifyEmail: true,
    });
    expect([401, 403]).toContain(denied.statusCode);
  });

  it('reports the mail driver in admin stats so the dashboard can warn about undelivered email', async () => {
    const admin = await createStaff(h, 'admin', 'staff-stats@example.com');
    const stats = (await (await api(h, admin, 'GET', '/api/v1/admin/stats')).json()) as AdminStatsDto;
    expect(stats.mail.driver).toBe('memory');
    expect(stats.mail.delivering).toBe(false);
  });

  it('only lets staff read outbox details', async () => {
    const learner: Authed = await register(h, 'nobody@example.com', 'Correct-Horse-Battery-9', 'Nobody');
    await flushMail(h);
    const list = await (await api(h, null, 'GET', '/api/v1/admin/outbox')).statusCode;
    expect(list).toBe(401);
    expect(
      (await api(h, learner, 'GET', '/api/v1/admin/outbox/00000000-0000-4000-8000-000000000000')).statusCode,
    ).toBe(403);
  });
});

describe('credential tiers', () => {
  it('returns a credential tier for every program and respects updates', async () => {
    const list = (await (await api(h, null, 'GET', '/api/v1/programs')).json()) as {
      items: { slug: string; credentialTier: string }[];
    };
    const program = list.items.find((item) => item.slug === 'sample-program');
    expect(program?.credentialTier).toBe('certificate');

    await h.db.query("UPDATE programs SET credential_tier = 'expert' WHERE slug = 'sample-program'");
    const again = (await (await api(h, null, 'GET', '/api/v1/programs')).json()) as {
      items: { slug: string; credentialTier: string }[];
    };
    expect(again.items.find((item) => item.slug === 'sample-program')?.credentialTier).toBe('expert');
  });

  it('rejects an unknown tier in the admin program API', async () => {
    const admin = await createStaff(h, 'admin', 'staff-tier@example.com');
    const program = (await (await api(h, null, 'GET', '/api/v1/programs')).json()) as {
      items: { id: string }[];
    };
    const id = program.items.find(Boolean)!.id;
    const bad = await api(h, admin, 'PATCH', `/api/v1/admin/programs/${id}`, { credentialTier: 'platinum' });
    expect(bad.statusCode).toBe(400);
  });
});
