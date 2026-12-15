import type { FastifyInstance } from 'fastify';
import { deleteAccountSchema, updateMeSchema } from '../../shared/api';
import { auditFromRequest } from '../audit';
import { verifyPassword } from '../lib/crypto';
import { conflict, forbidden, unauthorized } from '../lib/errors';
import { toUserDto } from '../mappers';
import { clearSessionCookie, requireAuth } from '../security/sessions';
import { destroyOtherSessions } from '../security/sessions';
import type { UserRow } from '../types';

export async function meRoutes(app: FastifyInstance): Promise<void> {
  const { db, config } = app.ctx;

  app.get('/me', async (req) => toUserDto(await requireAuth(req)));

  app.patch('/me', async (req) => {
    const user = await requireAuth(req);
    const input = updateMeSchema.parse(req.body ?? {});
    if (input.publicProfile && !input.handle && !user.handle)
      throw forbidden('Choose a public handle before enabling your public profile.');
    try {
      const row = await db.query<UserRow>(
        `UPDATE users SET name = COALESCE($2, name), handle = CASE WHEN $3::boolean THEN $4 ELSE handle END, public_profile = COALESCE($5, public_profile) WHERE id = $1 RETURNING *`,
        [
          user.id,
          input.name ?? null,
          input.handle !== undefined,
          input.handle ?? null,
          input.publicProfile ?? null,
        ],
      );
      await auditFromRequest(db, req, 'me.updated', 'user', user.id, { fields: Object.keys(input) });
      return toUserDto(row.rows[0]!);
    } catch (error) {
      if ((error as { code?: string }).code === '23505')
        throw conflict('That handle is already taken.', { handle: 'That handle is already taken.' });
      throw error;
    }
  });

  app.delete('/me', async (req, reply) => {
    const user = await requireAuth(req);
    const input = deleteAccountSchema.parse(req.body ?? {});
    if (!(await verifyPassword(input.password, user.password_hash)))
      throw unauthorized('Your password is incorrect.');
    await db.withTx(async (client) => {
      // Certificates are erased; only serial-level revocation records remain (no personal data).
      await client.query(
        "INSERT INTO revoked_credentials (serial, reason) SELECT serial, 'account deleted' FROM certificates WHERE user_id = $1 ON CONFLICT (serial) DO NOTHING",
        [user.id],
      );
      await client.query('DELETE FROM certificates WHERE user_id = $1', [user.id]);
      await client.query('DELETE FROM badge_awards WHERE user_id = $1', [user.id]);
      await client.query('DELETE FROM xapi_statements WHERE user_id = $1', [user.id]);
      await client.query('DELETE FROM lesson_progress WHERE user_id = $1', [user.id]);
      await client.query('DELETE FROM project_submissions WHERE user_id = $1', [user.id]);
      await client.query('DELETE FROM enrollments WHERE user_id = $1', [user.id]);
      await client.query('DELETE FROM quiz_attempts WHERE user_id = $1', [user.id]);
      await client.query('DELETE FROM feedback WHERE user_id = $1', [user.id]);
      await client.query('DELETE FROM sessions WHERE user_id = $1', [user.id]);
      await client.query('DELETE FROM email_tokens WHERE user_id = $1', [user.id]);
      await client.query(
        `UPDATE internship_applications SET name = 'Deleted applicant', email = 'deleted@invalid', phone = '', portfolio_url = '', linkedin_url = '', message = '[removed at the applicant''s request]', user_id = NULL WHERE user_id = $1`,
        [user.id],
      );
      await client.query(
        `UPDATE users SET status = 'deleted', email = 'deleted-' || id || '@deleted.invalid', name = 'Deleted user', password_hash = NULL, handle = NULL, public_profile = false, email_verified_at = NULL WHERE id = $1`,
        [user.id],
      );
    });
    await auditFromRequest(db, req, 'me.deleted', 'user', user.id);
    clearSessionCookie(reply, config);
    reply.code(204);
  });

  app.get('/me/export', async (req, reply) => {
    const user = await requireAuth(req);
    const [consents, enrollments, progress, attempts, badges, certificates, statements, applications] =
      await Promise.all([
        db.many('SELECT kind, version, granted, granted_at FROM consents WHERE user_id = $1', [user.id]),
        db.many(
          'SELECT program_id, source, status, created_at, completed_at FROM enrollments WHERE user_id = $1',
          [user.id],
        ),
        db.many('SELECT lesson_id, completed_at, seconds_spent FROM lesson_progress WHERE user_id = $1', [
          user.id,
        ]),
        db.many(
          'SELECT quiz_id, attempt_no, score, max_score, passed, started_at, submitted_at FROM quiz_attempts WHERE user_id = $1',
          [user.id],
        ),
        db.many('SELECT badge_id, awarded_at FROM badge_awards WHERE user_id = $1 AND revoked_at IS NULL', [
          user.id,
        ]),
        db.many(
          'SELECT serial, kind, program_id, issued_at, expires_at FROM certificates WHERE user_id = $1',
          [user.id],
        ),
        db.many(
          'SELECT verb_id, object_id, object_name, result, stored_at FROM xapi_statements WHERE user_id = $1',
          [user.id],
        ),
        db.many(
          'SELECT id, name, email, phone, status, submitted_at FROM internship_applications WHERE user_id = $1 OR email = $2',
          [user.id, user.email],
        ),
      ]);
    await auditFromRequest(db, req, 'me.export', 'user', user.id);
    reply.header('content-disposition', `attachment; filename="academy-data-${user.id.slice(0, 8)}.json"`);
    reply.header('content-type', 'application/json; charset=utf-8');
    reply.header('cache-control', 'no-store');
    return {
      exportedAt: new Date().toISOString(),
      user: toUserDto(user),
      consents,
      enrollments,
      lessonProgress: progress,
      quizAttempts: attempts,
      badges,
      certificates,
      xapiStatements: statements,
      internshipApplications: applications,
    };
  });

  app.get('/me/sessions', async (req) => {
    const user = await requireAuth(req);
    const rows = await db.many(
      'SELECT token_hash, created_at, expires_at, last_seen_at, ip_hash, user_agent FROM sessions WHERE user_id = $1 ORDER BY last_seen_at DESC',
      [user.id],
    );
    return {
      items: rows.map((row) => ({
        current: row.token_hash === req.sessionRow?.token_hash,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
        lastSeenAt: row.last_seen_at,
        userAgent: row.user_agent,
      })),
    };
  });

  app.post('/me/sessions/revoke-others', async (req) => {
    const user = await requireAuth(req);
    if (req.sessionRow) await destroyOtherSessions(db, user.id, req.sessionRow.token_hash);
    return { ok: true };
  });
}
