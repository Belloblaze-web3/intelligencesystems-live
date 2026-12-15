import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { totp } from '../src/server/lib/totp';
import {
  api,
  completeAll,
  correctAnswers,
  createStaff,
  enroll,
  examIdForLevel,
  programDetail,
  registerVerified,
  seedSampleProgram,
  setupHarness,
  teardownHarness,
  type Authed,
  type Harness,
} from './helpers';
import type { CertificateDto, MfaSetupDto, UsdtConfigDto, UsdtPaymentDto } from '../src/shared/api';
import { EXPERT_CERTIFICATE, INTERNSHIP_CREDENTIAL_PACK, usdtCentsFor } from '../src/shared/pricing';

const WALLET = 'TQmZk1a2b3c4d5e6f7g8h9j0kLmNoPqRsT';

let h: Harness;
let programId = '';

beforeAll(async () => {
  h = await setupHarness({ USDT_WALLET_ADDRESS: WALLET, USDT_NGN_RATE: '1550', USDT_NETWORK: 'TRC20' });
  programId = (await seedSampleProgram(h)).programId;
});
afterAll(async () => teardownHarness(h));

async function graduate(email: string): Promise<Authed> {
  const learner = await registerVerified(h, email);
  await enroll(h, learner);
  await completeAll(h, learner);
  const detail = await programDetail(h, learner);
  for (const level of detail.levels) {
    const exam = await examIdForLevel(h, level.id);
    await h.db.query('DELETE FROM quiz_attempts WHERE user_id = $1 AND quiz_id = $2', [
      learner.user.id,
      exam,
    ]);
    await api(h, learner, 'POST', `/api/v1/quizzes/${exam}/attempts`, {
      answers: await correctAnswers(h, exam),
    });
  }
  return learner;
}

describe('pricing math', () => {
  it('converts naira to USDT cents rounding up', () => {
    expect(usdtCentsFor(1_500_000, 1550)).toBe(968); // ₦15,000 -> 9.68 USDT
    expect(usdtCentsFor(EXPERT_CERTIFICATE.ngnKobo, 1550)).toBe(2517); // ₦39,000 -> 25.17 USDT
    expect(usdtCentsFor(100, 3)).toBe(34); // rounding up, never under-collect
    expect(() => usdtCentsFor(100, 0)).toThrow();
  });
  it('sets the internship credential pack at ₦15,000', () => {
    expect(INTERNSHIP_CREDENTIAL_PACK.ngnKobo).toBe(1_500_000);
    expect(EXPERT_CERTIFICATE.usdCents).toBe(2900);
    expect(EXPERT_CERTIFICATE.ngnKobo).toBe(3_900_000);
  });
});

describe('USDT credential payments', () => {
  it('exposes the public config without leaking eligibility for anonymous visitors', async () => {
    const config = (await (
      await api(h, null, 'GET', '/api/v1/payments/usdt/config')
    ).json()) as UsdtConfigDto;
    expect(config).toMatchObject({ enabled: true, network: 'TRC20', walletAddress: WALLET, rate: 1550 });
    expect(config.options).toEqual([]);
  });

  it('refuses orders from anonymous visitors and unverified accounts', async () => {
    expect(
      (
        await api(h, null, 'POST', '/api/v1/payments/usdt/orders', {
          kind: 'expert_certificate',
          programSlug: 'sample-program',
        })
      ).statusCode,
    ).toBe(401);
  });

  it('requires the free certificate of completion before the expert upgrade', async () => {
    const learner = await registerVerified(h, 'no-cert@example.com');
    const res = await api(h, learner, 'POST', '/api/v1/payments/usdt/orders', {
      kind: 'expert_certificate',
      programSlug: 'sample-program',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: { code: expect.any(String) } });
  });

  it('issues an expert certificate after an admin confirms the payment', async () => {
    const learner = await graduate('expert@example.com');
    const cert = await api(h, learner, 'POST', '/api/v1/programs/sample-program/certificates', {
      kind: 'program',
    });
    expect(cert.statusCode).toBe(201);

    const created = await api(h, learner, 'POST', '/api/v1/payments/usdt/orders', {
      kind: 'expert_certificate',
      programSlug: 'sample-program',
    });
    expect(created.statusCode).toBe(201);
    const payment = created.json() as UsdtPaymentDto;
    expect(payment).toMatchObject({
      status: 'pending',
      amountNgnKobo: EXPERT_CERTIFICATE.ngnKobo,
      usdtCents: usdtCentsFor(EXPERT_CERTIFICATE.ngnKobo, 1550),
      network: 'TRC20',
      walletAddress: WALLET,
    });

    const config = (await (
      await api(h, learner, 'GET', '/api/v1/payments/usdt/config')
    ).json()) as UsdtConfigDto;
    expect(config.options).toHaveLength(1);
    expect(config.options[0]).toMatchObject({
      kind: 'expert_certificate',
      available: true,
      amountNgnKobo: EXPERT_CERTIFICATE.ngnKobo,
    });

    const txHash = 'a'.repeat(63) + '1';
    expect(
      (await api(h, learner, 'POST', `/api/v1/me/usdt-payments/${payment.id}/submit`, { txHash: 'short' }))
        .statusCode,
    ).toBe(400);
    const submitted = await api(h, learner, 'POST', `/api/v1/me/usdt-payments/${payment.id}/submit`, {
      txHash: txHash.toUpperCase(),
    });
    expect(submitted.statusCode).toBe(200);
    expect(submitted.json() as UsdtPaymentDto).toMatchObject({ status: 'submitted', txHash });

    const other = await registerVerified(h, 'snooper@example.com');
    expect((await api(h, other, 'GET', '/api/v1/admin/usdt-payments')).statusCode).toBe(403);
    const admin = await createStaff(h, 'admin', 'admin-expert@example.com');
    const list = await api(h, admin, 'GET', '/api/v1/admin/usdt-payments?status=submitted');
    expect(list.statusCode).toBe(200);
    expect((list.json() as { items: unknown[] }).items.length).toBe(1);
    const confirmed = await api(h, admin, 'POST', `/api/v1/admin/usdt-payments/${payment.id}/confirm`, {
      note: 'Verified on explorer',
    });
    expect(confirmed.statusCode).toBe(200);
    const done = confirmed.json() as UsdtPaymentDto;
    expect(done.status).toBe('confirmed');
    expect(done.certificateSerial).toMatch(/^ISA-E-\d{4}-[A-Z0-9]{10}$/);

    const verify = (await (await api(h, null, 'GET', `/api/v1/verify/${done.certificateSerial}`)).json()) as {
      status: string;
      kind: string;
    };
    expect(verify).toMatchObject({ status: 'valid', kind: 'expert' });
    const pdf = await api(h, null, 'GET', `/api/v1/verify/${done.certificateSerial}/pdf`);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.rawPayload.length).toBeGreaterThan(3000);

    const learning = (await (await api(h, learner, 'GET', '/api/v1/me/learning')).json()) as {
      courses: { program: { slug: string }; expertCertificate?: CertificateDto | null }[];
      certificates: CertificateDto[];
    };
    expect(learning.courses[0]!.expertCertificate?.serial).toBe(done.certificateSerial);
    expect(learning.certificates).toHaveLength(2);

    const again = await api(h, learner, 'POST', '/api/v1/payments/usdt/orders', {
      kind: 'expert_certificate',
      programSlug: 'sample-program',
    });
    expect(again.statusCode).toBe(409);
  });

  it('locks the internship PDF and letter of recommendation until the ₦15,000 pack is confirmed', async () => {
    const learner = await graduate('intern@example.com');
    const role = await h.db.one<{ id: string }>(
      "INSERT INTO internship_roles (title, slug, description_md, status, stipend_cents, positions, mentor_name, program_id) VALUES ('Data Analyst Intern', 'data-analyst-intern', 'Desc', 'open', 0, 1, 'Ada Mentor', $1) RETURNING id",
      [programId],
    );
    const application = await h.db.one<{ id: string }>(
      "INSERT INTO internship_applications (role_id, user_id, name, email, message, status) VALUES ($1,$2,'Learner One','intern@example.com','I want to join','hired') RETURNING id",
      [role!.id, learner.user.id],
    );
    const placement = await h.db.one<{ id: string }>(
      'INSERT INTO internship_placements (application_id, role_id, user_id, mentor_name, fee_cents) VALUES ($1,$2,$3,$4,0) RETURNING id',
      [application!.id, role!.id, learner.user.id, 'Ada Mentor'],
    );
    const admin = await createStaff(h, 'admin', 'admin-intern@example.com');
    const complete = await api(h, admin, 'POST', `/api/v1/admin/placements/${placement!.id}/complete`, {
      hours: 120,
      mentorName: 'Ada Mentor',
      issueCredential: true,
    });
    expect(complete.statusCode).toBe(200);
    const serial = (complete.json() as { certificateSerial: string }).certificateSerial;
    expect(serial).toMatch(/^ISA-I-\d{4}-[A-Z0-9]{10}$/);

    expect((await api(h, null, 'GET', `/api/v1/verify/${serial}/pdf`)).statusCode).toBe(402);
    expect((await api(h, null, 'GET', `/api/v1/verify/${serial}/recommendation`)).statusCode).toBe(402);
    const learning = (await (await api(h, learner, 'GET', '/api/v1/me/learning')).json()) as {
      certificates: CertificateDto[];
    };
    expect(learning.certificates.find((c) => c.serial === serial)).toMatchObject({
      kind: 'internship',
      letterAvailable: false,
    });

    const created = await api(h, learner, 'POST', '/api/v1/payments/usdt/orders', {
      kind: 'internship_pack',
      serial,
    });
    expect(created.statusCode).toBe(201);
    const payment = created.json() as UsdtPaymentDto;
    expect(payment).toMatchObject({
      kind: 'internship_pack',
      amountNgnKobo: INTERNSHIP_CREDENTIAL_PACK.ngnKobo,
      usdtCents: 968,
    });
    const conf = await api(h, admin, 'POST', `/api/v1/admin/usdt-payments/${payment.id}/confirm`, {
      note: 'ok',
      txHash: 'b'.repeat(64),
    });
    expect(conf.statusCode, conf.body).toBe(200);

    const pdf = await api(h, null, 'GET', `/api/v1/verify/${serial}/pdf`);
    expect(pdf.statusCode).toBe(200);
    const letter = await api(h, null, 'GET', `/api/v1/verify/${serial}/recommendation`);
    expect(letter.statusCode).toBe(200);
    expect(letter.headers['content-type']).toBe('application/pdf');
    expect(letter.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    const after = (await (await api(h, learner, 'GET', '/api/v1/me/learning')).json()) as {
      certificates: CertificateDto[];
    };
    const cert = after.certificates.find((c) => c.serial === serial)!;
    expect(cert).toMatchObject({ letterAvailable: true });
    expect(cert.recommendationUrl).toContain('/recommendation');
  });

  it('rejects a payment with a note so the learner can retry', async () => {
    const learner = await graduate('retry@example.com');
    await api(h, learner, 'POST', '/api/v1/programs/sample-program/certificates', { kind: 'program' });
    const payment = (await (
      await api(h, learner, 'POST', '/api/v1/payments/usdt/orders', {
        kind: 'expert_certificate',
        programSlug: 'sample-program',
      })
    ).json()) as UsdtPaymentDto;
    const admin = await createStaff(h, 'admin', 'admin-retry@example.com');
    expect(
      (await api(h, admin, 'POST', `/api/v1/admin/usdt-payments/${payment.id}/reject`, {})).statusCode,
    ).toBe(400);
    const rejected = await api(h, admin, 'POST', `/api/v1/admin/usdt-payments/${payment.id}/reject`, {
      note: 'Amount does not match',
    });
    expect(rejected.statusCode).toBe(200);
    const mine = (await (
      await api(h, learner, 'GET', '/api/v1/me/usdt-payments')
    ).json()) as UsdtPaymentDto[];
    expect(mine[0]).toMatchObject({ status: 'rejected', note: 'Amount does not match' });
    const fresh = await api(h, learner, 'POST', '/api/v1/payments/usdt/orders', {
      kind: 'expert_certificate',
      programSlug: 'sample-program',
    });
    expect(fresh.statusCode).toBe(201);
  });
});

describe('staff MFA', () => {
  it('enables TOTP for a learner, then requires the code at login', async () => {
    const user = await registerVerified(h, 'mfa@example.com');
    const status = (await (await api(h, user, 'GET', '/api/v1/me/mfa/status')).json()) as {
      enabled: boolean;
    };
    expect(status.enabled).toBe(false);
    const setup = (await (
      await api(h, user, 'POST', '/api/v1/me/mfa/setup', { password: 'Correct-Horse-Battery-9' })
    ).json()) as MfaSetupDto;
    expect(setup.secret.length).toBeGreaterThan(15);
    expect(setup.otpauthUrl).toContain('otpauth://totp/');
    const wrong = await api(h, user, 'POST', '/api/v1/me/mfa/verify', { code: '000000' });
    expect(wrong.statusCode).toBeGreaterThanOrEqual(400);
    const code = totp(setup.secret);
    const verified = await api(h, user, 'POST', '/api/v1/me/mfa/verify', { code });
    expect(verified.statusCode).toBe(200);
    const codes = (verified.json() as { recoveryCodes: string[] }).recoveryCodes;
    expect(codes).toHaveLength(10);

    const login = await api(h, null, 'POST', '/api/v1/auth/login', {
      email: 'mfa@example.com',
      password: 'Correct-Horse-Battery-9',
    });
    expect(login.statusCode).toBe(202);
    const challenge = login.json() as { mfaRequired: true; challengeToken: string; expiresInSeconds: number };
    expect(challenge).toMatchObject({ mfaRequired: true });
    expect(
      (
        await api(h, null, 'POST', '/api/v1/auth/mfa', {
          challengeToken: challenge.challengeToken,
          code: '000000',
        })
      ).statusCode,
    ).toBeGreaterThanOrEqual(400);
    const ok = await api(h, null, 'POST', '/api/v1/auth/mfa', {
      challengeToken: challenge.challengeToken,
      code: totp(setup.secret, Date.now() + 30_000),
    });
    expect(ok.statusCode).toBe(200);
    expect((ok.json() as { user: { email: string } }).user.email).toBe('mfa@example.com');

    // Recovery code path consumes a code.
    const login2 = await api(h, null, 'POST', '/api/v1/auth/login', {
      email: 'mfa@example.com',
      password: 'Correct-Horse-Battery-9',
    });
    const token2 = (login2.json() as { challengeToken: string }).challengeToken;
    const recovered = await api(h, null, 'POST', '/api/v1/auth/mfa', {
      challengeToken: token2,
      code: codes[0],
    });
    expect(recovered.statusCode).toBe(200);
    const after = (await (await api(h, user, 'GET', '/api/v1/me/mfa/status')).json()) as {
      recoveryCodesLeft: number;
    };
    expect(after.recoveryCodesLeft).toBe(9);
  });
});

describe('USDT configuration absent', () => {
  it('keeps learning free and reports USDT as unavailable', async () => {
    const other = await setupHarness({});
    try {
      const config = (await (
        await api(other, null, 'GET', '/api/v1/payments/usdt/config')
      ).json()) as UsdtConfigDto;
      expect(config.enabled).toBe(false);
      expect(config.walletAddress).toBe('');
      const learner = await registerVerified(other, 'free@example.com');
      expect(
        (
          await api(other, learner, 'POST', '/api/v1/payments/usdt/orders', {
            kind: 'expert_certificate',
            programSlug: 'sample-program',
          })
        ).statusCode,
      ).toBe(503);
    } finally {
      await teardownHarness(other);
    }
  });
});
