import type { FastifyInstance } from 'fastify';
import {
  mfaDisableSchema,
  mfaSetupSchema,
  mfaVerifySchema,
  type MfaSetupDto,
  type MfaStatusDto,
} from '../../shared/api';
import { auditFromRequest } from '../audit';
import { decryptSecret, encryptSecret, hmacHex, randomToken, sha256Hex, verifyPassword } from '../lib/crypto';
import { badRequest, HttpError, unauthorized } from '../lib/errors';
import { isStaff } from '../security/sessions';
import { ISSUER_NAME } from '../../shared/constants';
import {
  generateRecoveryCodes,
  generateTotpSecret,
  normalizeRecoveryCode,
  otpauthUrl,
  verifyTotp,
} from '../lib/totp';
import { destroyOtherSessions, requireAuth, requireVerified } from '../security/sessions';
import { EVENTS, recordEvent } from '../lib/analytics';
import type { AppContext, UserRow } from '../types';
import { iso } from '../mappers';

interface MfaRow {
  user_id: string;
  secret_enc: string;
  enabled_at: Date | null;
  recovery_hashes: string[];
  last_step: string | number;
}

const CHALLENGE_TTL_SECONDS = 300;
const MAX_CHALLENGE_ATTEMPTS = 5;

export async function mfaRow(ctx: Pick<AppContext, 'db'>, userId: string): Promise<MfaRow | null> {
  return ctx.db.one<MfaRow>(
    'SELECT user_id, secret_enc, enabled_at, recovery_hashes, last_step FROM staff_mfa WHERE user_id = $1',
    [userId],
  );
}

export async function mfaEnabled(ctx: Pick<AppContext, 'db'>, userId: string): Promise<boolean> {
  const row = await mfaRow(ctx, userId);
  return Boolean(row?.enabled_at);
}

export async function staffMfaRequired(
  ctx: AppContext,
  user: Pick<UserRow, 'role' | 'id'>,
): Promise<boolean> {
  return ctx.config.requireStaffMfa && isStaff(user.role) && !(await mfaEnabled(ctx, user.id));
}

function hashRecovery(ctx: AppContext, code: string): string {
  return hmacHex(ctx.config.appSecret, `recovery:${normalizeRecoveryCode(code)}`);
}

async function consumeRecoveryCode(ctx: AppContext, row: MfaRow, code: string): Promise<boolean> {
  if (normalizeRecoveryCode(code).length < 6) return false;
  const hash = hashRecovery(ctx, code);
  const remaining = row.recovery_hashes.filter((stored) => stored !== hash);
  if (remaining.length === row.recovery_hashes.length) return false;
  await ctx.db.query('UPDATE staff_mfa SET recovery_hashes = $2, updated_at = now() WHERE user_id = $1', [
    row.user_id,
    JSON.stringify(remaining),
  ]);
  return true;
}

/** Checks a TOTP code (with replay protection) or a single-use recovery code. */
export async function verifySecondFactor(ctx: AppContext, userId: string, code: string): Promise<boolean> {
  const row = await mfaRow(ctx, userId);
  if (!row?.enabled_at) return false;
  const secret = decryptSecret(row.secret_enc, ctx.config.appSecret);
  if (!secret) return false;
  const step = verifyTotp(secret, code, { lastUsedStep: Number(row.last_step) });
  if (step !== null) {
    await ctx.db.query('UPDATE staff_mfa SET last_step = $2, updated_at = now() WHERE user_id = $1', [
      userId,
      step,
    ]);
    return true;
  }
  return consumeRecoveryCode(ctx, row, code);
}

export async function createMfaChallenge(
  ctx: AppContext,
  userId: string,
): Promise<{ token: string; expiresInSeconds: number }> {
  const token = randomToken(32);
  await ctx.db.query(
    "INSERT INTO mfa_challenges (user_id, token_hash, expires_at) VALUES ($1,$2, now() + ($3 * interval '1 second'))",
    [userId, sha256Hex(token), CHALLENGE_TTL_SECONDS],
  );
  return { token, expiresInSeconds: CHALLENGE_TTL_SECONDS };
}

export async function completeMfaChallenge(
  ctx: AppContext,
  challengeToken: string,
  code: string,
): Promise<UserRow> {
  const row = await ctx.db.one<{ id: string; user_id: string; attempts: number; expires_at: Date }>(
    'SELECT id, user_id, attempts, expires_at FROM mfa_challenges WHERE token_hash = $1',
    [sha256Hex(challengeToken)],
  );
  if (!row || row.expires_at.getTime() < Date.now())
    throw unauthorized('This sign-in request has expired. Sign in again.');
  if (row.attempts >= MAX_CHALLENGE_ATTEMPTS) {
    await ctx.db.query('DELETE FROM mfa_challenges WHERE id = $1', [row.id]);
    throw unauthorized('Too many incorrect codes. Sign in again.');
  }
  await ctx.db.query('UPDATE mfa_challenges SET attempts = attempts + 1 WHERE id = $1', [row.id]);
  const user = await ctx.db.one<UserRow>("SELECT * FROM users WHERE id = $1 AND status = 'active'", [
    row.user_id,
  ]);
  if (!user) throw unauthorized();
  if (!(await verifySecondFactor(ctx, user.id, code)))
    throw unauthorized('That authentication code is not valid.');
  await ctx.db.query('DELETE FROM mfa_challenges WHERE id = $1', [row.id]);
  return user;
}

export async function mfaRoutes(app: FastifyInstance): Promise<void> {
  const { db, config } = app.ctx;

  app.get('/status', async (req): Promise<MfaStatusDto> => {
    const user = await requireAuth(req);
    const row = await mfaRow(app.ctx, user.id);
    return {
      enabled: Boolean(row?.enabled_at),
      enabledAt: iso(row?.enabled_at ?? null),
      requiredForStaff: config.requireStaffMfa,
      recoveryCodesLeft: row?.enabled_at ? row.recovery_hashes.length : 0,
    };
  });

  app.post(
    '/setup',
    { config: { rateLimit: { max: 10, timeWindow: 60_000 } } },
    async (req): Promise<MfaSetupDto> => {
      const user = await requireVerified(req);
      const input = mfaSetupSchema.parse(req.body ?? {});
      if (!(await verifyPassword(input.password, user.password_hash)))
        throw unauthorized('Your password is incorrect.');
      const existing = await mfaRow(app.ctx, user.id);
      if (existing?.enabled_at)
        throw badRequest('Multi-factor authentication is already enabled. Disable it first to start again.');
      const secret = generateTotpSecret();
      await db.query(
        `INSERT INTO staff_mfa (user_id, secret_enc, recovery_hashes) VALUES ($1,$2,'[]'::jsonb)
       ON CONFLICT (user_id) DO UPDATE SET secret_enc = EXCLUDED.secret_enc, recovery_hashes = '[]'::jsonb, last_step = 0, updated_at = now()`,
        [user.id, encryptSecret(secret, config.appSecret)],
      );
      await auditFromRequest(db, req, 'security.mfa_setup_started', 'user', user.id);
      return {
        secret,
        otpauthUrl: otpauthUrl({ issuer: ISSUER_NAME, account: user.email, secret }),
        issuer: ISSUER_NAME,
        account: user.email,
      };
    },
  );

  app.post('/verify', { config: { rateLimit: { max: 10, timeWindow: 60_000 } } }, async (req) => {
    const user = await requireVerified(req);
    const { code } = mfaVerifySchema.parse(req.body ?? {});
    const row = await mfaRow(app.ctx, user.id);
    if (!row) throw badRequest('Start multi-factor setup first.');
    if (row.enabled_at) throw badRequest('Multi-factor authentication is already enabled.');
    const secret = decryptSecret(row.secret_enc, config.appSecret);
    const step = secret ? verifyTotp(secret, code, { lastUsedStep: 0 }) : null;
    if (step === null)
      throw badRequest('That code is not valid. Check your authenticator app and try again.');
    const recoveryCodes = generateRecoveryCodes();
    await db.query(
      'UPDATE staff_mfa SET enabled_at = now(), last_step = $2, recovery_hashes = $3, updated_at = now() WHERE user_id = $1',
      [user.id, step, JSON.stringify(recoveryCodes.map((item) => hashRecovery(app.ctx, item)))],
    );
    if (req.sessionRow) await destroyOtherSessions(db, user.id, req.sessionRow.token_hash);
    await auditFromRequest(db, req, 'security.mfa_enabled', 'user', user.id);
    recordEvent(db, EVENTS.mfaEnabled, { userId: user.id, metadata: { role: user.role } });
    return { enabled: true, recoveryCodes };
  });

  app.post('/recovery-codes', async (req) => {
    const user = await requireVerified(req);
    const { code } = mfaVerifySchema.parse(req.body ?? {});
    if (!(await verifySecondFactor(app.ctx, user.id, code))) throw unauthorized('That code is not valid.');
    const recoveryCodes = generateRecoveryCodes();
    await db.query('UPDATE staff_mfa SET recovery_hashes = $2, updated_at = now() WHERE user_id = $1', [
      user.id,
      JSON.stringify(recoveryCodes.map((item) => hashRecovery(app.ctx, item))),
    ]);
    await auditFromRequest(db, req, 'security.mfa_recovery_regenerated', 'user', user.id);
    return { recoveryCodes };
  });

  app.post('/disable', async (req) => {
    const user = await requireVerified(req);
    const input = mfaDisableSchema.parse(req.body ?? {});
    if (!(await verifyPassword(input.password, user.password_hash)))
      throw unauthorized('Your password is incorrect.');
    if (config.requireStaffMfa && isStaff(user.role))
      throw new HttpError(403, 'mfa_required', 'Staff must keep multi-factor authentication enabled.');
    if (!(await verifySecondFactor(app.ctx, user.id, input.code)))
      throw unauthorized('That code is not valid.');
    await db.query('DELETE FROM staff_mfa WHERE user_id = $1', [user.id]);
    if (req.sessionRow) await destroyOtherSessions(db, user.id, req.sessionRow.token_hash);
    await auditFromRequest(db, req, 'security.mfa_disabled', 'user', user.id);
    return { enabled: false };
  });
}
