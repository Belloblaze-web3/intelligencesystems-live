import type { FastifyInstance, FastifyReply } from 'fastify';
import {
  acceptInviteSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  mfaChallengeSchema,
  registerSchema,
  resetPasswordSchema,
  tokenSchema,
  type AuthResultDto,
  type SessionDto,
} from '../../shared/api';
import { LEGAL_VERSIONS } from '../../shared/constants';
import { auditFromRequest } from '../audit';
import { dummyVerify, hashPassword, safeEqual, verifyPassword } from '../lib/crypto';
import { badRequest, HttpError, unauthorized } from '../lib/errors';
import { toUserDto } from '../mappers';
import * as notify from '../notify';
import {
  clearSessionCookie,
  createSession,
  destroyOtherSessions,
  destroySession,
  requireAuth,
  SESSION_REMEMBER_TTL_MS,
  SESSION_TTL_MS,
  setSessionCookie,
} from '../security/sessions';
import { findToken, issueToken } from '../security/tokens';
import { EVENTS, recordEvent } from '../lib/analytics';
import { getUserByEmail, getUserById } from './users';
import { completeMfaChallenge, createMfaChallenge, mfaEnabled } from './mfa';
import type { UserRow } from '../types';

const LOCK_AFTER = 5;
const LOCK_MINUTES = 15;

function rateLimit(max: number, timeWindowMinutes: number) {
  return { config: { rateLimit: { max, timeWindow: timeWindowMinutes * 60 * 1000 } } };
}

function locked(message: string): HttpError {
  return new HttpError(423, 'locked', message);
}

async function startSession(
  app: FastifyInstance,
  reply: FastifyReply,
  user: UserRow,
  options: { remember?: boolean } = {},
): Promise<AuthResultDto> {
  const created = await createSession(app.ctx.db, user.id, {
    remember: options.remember,
    ipHash: reply.request.clientIpHash,
    userAgent: reply.request.headers['user-agent'],
  });
  setSessionCookie(
    reply,
    app.ctx.config,
    created.token,
    options.remember ? SESSION_REMEMBER_TTL_MS : SESSION_TTL_MS,
  );
  reply.header('cache-control', 'no-store');
  return { user: toUserDto(user), csrfToken: created.csrfToken };
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  const { db, config } = app.ctx;

  app.post('/register', rateLimit(10, 60), async (req, reply) => {
    if (!config.enableRegistrations)
      throw new HttpError(403, 'registrations_closed', 'New registrations are closed at the moment.');
    const input = registerSchema.parse(req.body ?? {});
    if (input.website) return reply.code(201).send({ user: null, csrfToken: null } satisfies SessionDto);

    if (await getUserByEmail(db, input.email)) {
      throw new HttpError(
        409,
        'conflict',
        'An account with this email already exists. Sign in or reset your password.',
        { email: 'An account with this email already exists.' },
      );
    }
    const passwordHash = await hashPassword(input.password);
    let user: UserRow;
    try {
      user = await db.withTx(async (client) => {
        const result = await client.query<UserRow>(
          'INSERT INTO users (email, name, password_hash) VALUES ($1,$2,$3) RETURNING *',
          [input.email, input.name, passwordHash],
        );
        const created = result.rows[0]!;
        await client.query(
          'INSERT INTO consents (user_id, kind, version, granted, ip_hash) VALUES ($1,$2,$3,true,$4), ($1,$5,$6,true,$4)',
          [created.id, 'terms', LEGAL_VERSIONS.terms, req.clientIpHash, 'privacy', LEGAL_VERSIONS.privacy],
        );
        if (input.marketing) {
          await client.query(
            'INSERT INTO consents (user_id, kind, version, granted, ip_hash) VALUES ($1,$2,$3,true,$4)',
            [created.id, 'marketing', LEGAL_VERSIONS.privacy, req.clientIpHash],
          );
        }
        return created;
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23505')
        throw new HttpError(409, 'conflict', 'An account with this email already exists.');
      throw error;
    }
    const token = await issueToken(db, user.id, 'verify_email');
    await notify.sendVerificationEmail(app.ctx, user, token);
    await auditFromRequest(db, req, 'auth.register', 'user', user.id);
    recordEvent(db, EVENTS.register, { userId: user.id });
    req.user = user;
    reply.code(201);
    return startSession(app, reply, user);
  });

  app.post('/login', rateLimit(15, 15), async (req, reply) => {
    const input = loginSchema.parse(req.body ?? {});
    const user = await getUserByEmail(db, input.email);
    if (!user) {
      await dummyVerify();
      throw unauthorized('Email or password is incorrect.');
    }
    if (user.status !== 'active')
      throw new HttpError(
        403,
        'forbidden',
        'This account is suspended. Contact support if you think this is a mistake.',
      );
    if (user.locked_until && user.locked_until.getTime() > Date.now()) {
      const minutes = Math.max(1, Math.ceil((user.locked_until.getTime() - Date.now()) / 60000));
      throw locked(
        `Too many failed sign-in attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
      );
    }
    const valid = await verifyPassword(input.password, user.password_hash);
    if (!valid) {
      await db.query(
        `UPDATE users SET
           failed_login_count = CASE WHEN failed_login_count + 1 >= $2 THEN 0 ELSE failed_login_count + 1 END,
           locked_until = CASE WHEN failed_login_count + 1 >= $2 THEN now() + ($3 * interval '1 minute') ELSE locked_until END
         WHERE id = $1`,
        [user.id, LOCK_AFTER, LOCK_MINUTES],
      );
      await auditFromRequest(db, req, 'auth.login_failed', 'user', user.id);
      throw unauthorized('Email or password is incorrect.');
    }
    // Prevent session fixation: discard the pre-login session, if any.
    const existing = await req.loadSession();
    if (existing) await destroySession(db, existing.session.token_hash);
    const updated = (
      await db.query<UserRow>(
        'UPDATE users SET failed_login_count = 0, locked_until = NULL, last_login_at = now() WHERE id = $1 RETURNING *',
        [user.id],
      )
    ).rows[0]!;
    // Second factor for accounts that enabled MFA: return a short-lived challenge instead of a session.
    if (await mfaEnabled(app.ctx, updated.id)) {
      const challenge = await createMfaChallenge(app.ctx, updated.id);
      reply.code(202);
      return {
        mfaRequired: true as const,
        challengeToken: challenge.token,
        expiresInSeconds: challenge.expiresInSeconds,
      };
    }
    await auditFromRequest(db, req, 'auth.login', 'user', user.id);
    recordEvent(db, EVENTS.login, { userId: user.id });
    return startSession(app, reply, updated, { remember: input.remember });
  });

  app.post('/mfa', rateLimit(10, 15), async (req, reply) => {
    const input = mfaChallengeSchema.parse(req.body ?? {});
    const user = await completeMfaChallenge(app.ctx, input.challengeToken, input.code);
    const existing = await req.loadSession();
    if (existing) await destroySession(db, existing.session.token_hash);
    await db.query(
      'UPDATE users SET failed_login_count = 0, locked_until = NULL, last_login_at = now() WHERE id = $1',
      [user.id],
    );
    await auditFromRequest(db, req, 'auth.login_mfa', 'user', user.id);
    return startSession(app, reply, user, { remember: input.remember });
  });

  app.get('/session', async (req, reply) => {
    reply.header('cache-control', 'no-store');
    const result: SessionDto = {
      user: req.user ? toUserDto(req.user) : null,
      csrfToken: req.sessionRow?.csrf_token ?? null,
    };
    return result;
  });

  app.post('/logout', async (req, reply) => {
    if (req.sessionRow) await destroySession(db, req.sessionRow.token_hash);
    clearSessionCookie(reply, config);
    reply.code(204);
  });

  app.post('/verify-email', rateLimit(20, 15), async (req) => {
    const { token } = tokenSchema.parse(req.body ?? {});
    const found = await findToken(db, token, 'verify_email');
    if (!found)
      throw badRequest('This verification link is invalid or has expired. Sign in and request a new one.');
    await db.withTx(async (client) => {
      await client.query('UPDATE email_tokens SET used_at = now() WHERE id = $1', [found.id]);
      await client.query(
        'UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1',
        [found.userId],
      );
    });
    const user = await getUserById(db, found.userId);
    if (!user) throw badRequest('This verification link is no longer valid.');
    await notify.sendWelcomeEmail(app.ctx, user);
    await auditFromRequest(db, req, 'auth.email_verified', 'user', user.id);
    return { ok: true, user: toUserDto(user) };
  });

  app.post('/resend-verification', rateLimit(5, 60), async (req, reply) => {
    const user = await requireAuth(req);
    if (user.email_verified_at) return reply.code(204).send();
    const token = await issueToken(db, user.id, 'verify_email');
    await notify.sendVerificationEmail(app.ctx, user, token);
    reply.code(202);
    return { ok: true };
  });

  app.post('/forgot-password', rateLimit(8, 60), async (req, reply) => {
    const { email } = forgotPasswordSchema.parse(req.body ?? {});
    const user = await getUserByEmail(db, email);
    if (user && user.status === 'active' && user.password_hash) {
      const token = await issueToken(db, user.id, 'reset_password');
      await notify.sendResetEmail(app.ctx, user, token);
    }
    // Identical response whether or not the account exists (no user enumeration).
    reply.code(202);
    return { ok: true };
  });

  app.post('/reset-password', rateLimit(10, 15), async (req, reply) => {
    const input = resetPasswordSchema.parse(req.body ?? {});
    const found = await findToken(db, input.token, 'reset_password');
    if (!found) throw badRequest('This reset link is invalid or has expired. Request a new one.');
    const passwordHash = await hashPassword(input.password);
    const user = await db.withTx(async (client) => {
      await client.query('UPDATE email_tokens SET used_at = now() WHERE id = $1', [found.id]);
      const result = await client.query<UserRow>(
        'UPDATE users SET password_hash = $2, failed_login_count = 0, locked_until = NULL WHERE id = $1 RETURNING *',
        [found.userId, passwordHash],
      );
      return result.rows[0] ?? null;
    });
    if (!user) throw badRequest('This reset link is no longer valid.');
    await destroyOtherSessions(db, user.id);
    await notify.sendPasswordChangedEmail(app.ctx, user);
    await auditFromRequest(db, req, 'auth.password_reset', 'user', user.id);
    clearSessionCookie(reply, config);
    return { ok: true };
  });

  app.post('/change-password', async (req) => {
    const user = await requireAuth(req);
    const input = changePasswordSchema.parse(req.body ?? {});
    if (!(await verifyPassword(input.currentPassword, user.password_hash)))
      throw unauthorized('Your current password is incorrect.');
    if (safeEqual(input.currentPassword, input.newPassword))
      throw badRequest('Choose a password you have not used before.', {
        newPassword: 'Choose a different password.',
      });
    const passwordHash = await hashPassword(input.newPassword);
    await db.query('UPDATE users SET password_hash = $2 WHERE id = $1', [user.id, passwordHash]);
    if (req.sessionRow) await destroyOtherSessions(db, user.id, req.sessionRow.token_hash);
    else await destroyOtherSessions(db, user.id);
    await notify.sendPasswordChangedEmail(app.ctx, user);
    await auditFromRequest(db, req, 'auth.password_changed', 'user', user.id);
    return { ok: true };
  });

  app.post('/accept-invite', rateLimit(20, 15), async (req, reply) => {
    const input = acceptInviteSchema.parse(req.body ?? {});
    const found = await findToken(db, input.token, 'invite');
    if (!found) throw badRequest('This invitation is invalid or has expired.');
    const passwordHash = await hashPassword(input.password);
    const user = await db.withTx(async (client) => {
      await client.query('UPDATE email_tokens SET used_at = now() WHERE id = $1', [found.id]);
      const result = await client.query<UserRow>(
        "UPDATE users SET password_hash = $2, name = COALESCE($3, name), email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1 AND status = 'active' RETURNING *",
        [found.userId, passwordHash, input.name ?? null],
      );
      return result.rows[0] ?? null;
    });
    if (!user) throw badRequest('This invitation is no longer valid.');
    await auditFromRequest(db, req, 'auth.invite_accepted', 'user', user.id);
    return startSession(app, reply, user);
  });
}
