import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppConfig } from '../config';
import type { Database } from '../db/pool';
import { hmacHex, randomToken, safeEqual, sha256Hex } from '../lib/crypto';
import { forbidden, HttpError, unauthorized } from '../lib/errors';
import type { SessionRow, UserRow } from '../types';
import { ADMIN_ROLES, STAFF_ROLES, type Role } from '../../shared/constants';

export const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;
export const SESSION_REMEMBER_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function sessionCookieName(config: AppConfig): string {
  return config.isProd ? '__Host-isa_sid' : 'isa_sid';
}

function cookies(req: FastifyRequest): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    try {
      out[key] = decodeURIComponent(part.slice(index + 1).trim());
    } catch {
      out[key] = part.slice(index + 1).trim();
    }
  }
  return out;
}

export interface CreatedSession {
  token: string;
  csrfToken: string;
  expiresAt: Date;
}

export async function createSession(
  db: Database,
  userId: string,
  options: { remember?: boolean; ipHash?: string; userAgent?: string },
): Promise<CreatedSession> {
  const token = randomToken(32);
  const csrfToken = randomToken(32);
  const ttl = options.remember ? SESSION_REMEMBER_TTL_MS : SESSION_TTL_MS;
  const expiresAt = new Date(Date.now() + ttl);
  await db.query(
    `INSERT INTO sessions (token_hash, user_id, csrf_token, expires_at, ip_hash, user_agent) VALUES ($1,$2,$3,$4,$5,$6)`,
    [
      sha256Hex(token),
      userId,
      csrfToken,
      expiresAt,
      options.ipHash ?? null,
      (options.userAgent ?? '').slice(0, 400) || null,
    ],
  );
  return { token, csrfToken, expiresAt };
}

export async function findSession(
  db: Database,
  token: string,
): Promise<{ user: UserRow; session: SessionRow } | null> {
  const tokenHash = sha256Hex(token);
  const row = await db.one<
    UserRow & {
      session_csrf: string;
      session_created: Date;
      session_expires: Date;
      session_last_seen: Date;
      session_ip: string | null;
      session_ua: string | null;
    }
  >(
    `SELECT u.*, s.csrf_token AS session_csrf, s.created_at AS session_created, s.expires_at AS session_expires,
            s.last_seen_at AS session_last_seen, s.ip_hash AS session_ip, s.user_agent AS session_ua
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now() AND u.status = 'active'`,
    [tokenHash],
  );
  if (!row) return null;
  const session: SessionRow = {
    token_hash: tokenHash,
    user_id: row.id,
    csrf_token: row.session_csrf,
    created_at: row.session_created,
    expires_at: row.session_expires,
    last_seen_at: row.session_last_seen,
    ip_hash: row.session_ip,
    user_agent: row.session_ua,
  };
  const {
    session_csrf: _a,
    session_created: _b,
    session_expires: _c,
    session_last_seen: _d,
    session_ip: _e,
    session_ua: _f,
    ...user
  } = row;
  if (Date.now() - session.last_seen_at.getTime() > 60 * 60 * 1000) {
    db.query('UPDATE sessions SET last_seen_at = now() WHERE token_hash = $1', [tokenHash]).catch(
      () => undefined,
    );
  }
  return { user, session };
}

export async function destroySession(db: Database, tokenHash: string): Promise<void> {
  await db.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
}

export async function destroyOtherSessions(
  db: Database,
  userId: string,
  keepTokenHash?: string,
): Promise<void> {
  if (keepTokenHash)
    await db.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [userId, keepTokenHash]);
  else await db.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
}

export function setSessionCookie(reply: FastifyReply, config: AppConfig, token: string, ttlMs: number): void {
  const parts = [
    `${sessionCookieName(config)}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(ttlMs / 1000)}`,
  ];
  if (config.isProd) parts.push('Secure');
  reply.header('set-cookie', parts.join('; '));
}

export function clearSessionCookie(reply: FastifyReply, config: AppConfig): void {
  const parts = [`${sessionCookieName(config)}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (config.isProd) parts.push('Secure');
  reply.header('set-cookie', parts.join('; '));
}

export function clientIp(req: FastifyRequest): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export function hashIp(config: AppConfig, req: FastifyRequest): string {
  return hmacHex(config.appSecret, clientIp(req)).slice(0, 32);
}

/* ------------------------------------------------------------------ role guards */

export function roleAtLeast(role: Role, minimum: Role): boolean {
  return STAFF_ROLES.indexOf(role) >= STAFF_ROLES.indexOf(minimum) && STAFF_ROLES.includes(role);
}

export function isStaff(role: Role): boolean {
  return STAFF_ROLES.includes(role);
}

export function isAdmin(role: Role): boolean {
  return ADMIN_ROLES.includes(role);
}

export async function requireAuth(req: FastifyRequest): Promise<UserRow> {
  if (!req.user) throw unauthorized();
  return req.user;
}

export async function requireVerified(req: FastifyRequest): Promise<UserRow> {
  const user = await requireAuth(req);
  if (!user.email_verified_at)
    throw forbidden('Verify your email address to continue. Check your inbox for the verification link.');
  return user;
}

export function requireRole(minimum: Role) {
  return async (req: FastifyRequest): Promise<UserRow> => {
    const user = await requireAuth(req);
    if (!isStaff(minimum) || !roleAtLeast(user.role, minimum)) throw forbidden();
    // Rollout switch: once staff have enrolled in MFA, REQUIRE_STAFF_MFA blocks unenrolled accounts.
    if (req.server.ctx.config.requireStaffMfa) {
      const mfa = await req.server.ctx.db.one('SELECT enabled_at FROM staff_mfa WHERE user_id = $1', [
        user.id,
      ]);
      if (!mfa?.enabled_at)
        throw new HttpError(
          403,
          'mfa_required',
          'Enable multi-factor authentication in your account settings to access staff tools.',
        );
    }
    return user;
  };
}

export const requireStaff = requireRole('instructor');
export const requireAdmin = requireRole('admin');

/* ------------------------------------------------------------------ plugin */

/**
 * Registers request helpers, loads the session for every request (cheap, indexed lookup),
 * and enforces CSRF protection for state-changing requests that carry a session cookie.
 */
export function registerSecurity(app: FastifyInstance, db: Database, config: AppConfig): void {
  app.decorateRequest('user', null);
  app.decorateRequest('sessionRow', null);
  app.decorateRequest('clientIpHash', '');
  app.decorateRequest('loadSession', async function loadSession(this: FastifyRequest) {
    const token = cookies(this)[sessionCookieName(config)];
    if (!token) return null;
    return findSession(db, token);
  });

  app.addHook('onRequest', async (req) => {
    req.clientIpHash = hashIp(config, req);
  });

  app.addHook('preHandler', async (req) => {
    req.user = null;
    req.sessionRow = null;
    const token = cookies(req)[sessionCookieName(config)];
    if (!token) return;
    const found = await req.loadSession();
    if (!found) return;
    req.user = found.user;
    req.sessionRow = found.session;
  });

  app.addHook('preHandler', async (req) => {
    const method = req.method.toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return;
    const origin = req.headers.origin;
    if (origin) {
      let originHost: string;
      try {
        originHost = new URL(origin).host;
      } catch {
        throw forbidden('Request origin is invalid.');
      }
      if (originHost !== config.appHost) throw forbidden('Request origin is not allowed.');
    }
    const hasSessionCookie = Boolean(cookies(req)[sessionCookieName(config)]);
    if (!hasSessionCookie) return; // unauthenticated endpoints rely on rate limits, honeypots and same-site origin checks
    const header = req.headers['x-csrf-token'];
    const csrf = Array.isArray(header) ? header[0] : header;
    if (!csrf || !req.sessionRow || !safeEqual(csrf, req.sessionRow.csrf_token)) {
      throw forbidden('Your session security token is missing or invalid. Refresh the page and try again.');
    }
  });
}
