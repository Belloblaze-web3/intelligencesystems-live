import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  applicationUpdateSchema,
  awardBadgeSchema,
  badgeUpsertSchema,
  inviteUserSchema,
  projectReviewSchema,
  revokeCertificateSchema,
  userUpdateSchema,
  type AdminApplicationDto,
  type AdminStatsDto,
  type AdminUserDto,
  type AuditEntryDto,
  type BadgeDto,
  type OutboxEntryDto,
  type PageDto,
} from '../../shared/api';
import { ROLES } from '../../shared/constants';
import { audit, auditFromRequest, recordStatement } from '../audit';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { escapeLike, iso, isoRequired, queryOf } from '../mappers';
import { requireAdmin } from '../security/sessions';
import { issueToken } from '../security/tokens';
import { getUserById } from './users';
import { evaluateBadges } from './badges';
import { sendBadgeEmail, sendInviteEmail, sendVerificationEmail } from '../notify';
import { toUserDto } from '../mappers';

const pagination = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

function csvCell(value: unknown): string {
  const text = String(value ?? '');
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  const { db } = app.ctx;
  app.addHook('preHandler', async (req) => {
    await requireAdmin(req);
  });

  /* ------------------------------------------------------------- stats */

  app.get('/stats', async (): Promise<AdminStatsDto> => {
    const [
      users,
      verified,
      recent,
      programs,
      enrollments,
      completed,
      certs,
      activeCerts,
      badges,
      apps,
      newApps,
      outboxPending,
      outboxFailed,
      signups,
      activity,
    ] = await Promise.all([
      db.count('SELECT count(*) FROM users'),
      db.count('SELECT count(*) FROM users WHERE email_verified_at IS NOT NULL'),
      db.count("SELECT count(*) FROM users WHERE created_at > now() - interval '30 days'"),
      db.many<{ status: string; count: string }>(
        'SELECT status, count(*)::text AS count FROM programs GROUP BY status',
      ),
      db.count('SELECT count(*) FROM enrollments'),
      db.count("SELECT count(*) FROM enrollments WHERE status = 'completed'"),
      db.count('SELECT count(*) FROM certificates'),
      db.count('SELECT count(*) FROM certificates WHERE revoked_at IS NULL'),
      db.count('SELECT count(*) FROM badge_awards WHERE revoked_at IS NULL'),
      db.count('SELECT count(*) FROM internship_applications'),
      db.count("SELECT count(*) FROM internship_applications WHERE status = 'new' AND archived = false"),
      db.count("SELECT count(*) FROM notification_outbox WHERE status = 'pending'"),
      db.count("SELECT count(*) FROM notification_outbox WHERE status = 'failed'"),
      db.many<{ id: string; name: string; email: string; created_at: Date }>(
        'SELECT id, name, email, created_at FROM users ORDER BY created_at DESC LIMIT 10',
      ),
      db.many<{
        id: string;
        action: string;
        entity_type: string | null;
        created_at: Date;
        actor_name: string | null;
      }>(
        'SELECT a.id, a.action, a.entity_type, a.created_at, u.name AS actor_name FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id ORDER BY a.created_at DESC LIMIT 8',
      ),
    ]);
    const programCounts = new Map(programs.map((row) => [row.status, Number(row.count)]));
    return {
      users: { total: users, verified, newLast30Days: recent },
      programs: { published: programCounts.get('published') ?? 0, draft: programCounts.get('draft') ?? 0 },
      enrollments: { total: enrollments, completed },
      certificates: { issued: certs, active: activeCerts },
      badges: { awarded: badges },
      applications: { total: apps, new: newApps },
      outbox: { pending: outboxPending, failed: outboxFailed },
      mail: {
        driver: app.ctx.config.mail.driver,
        delivering: app.ctx.config.mail.driver === 'resend' || app.ctx.config.mail.driver === 'smtp',
      },
      recentSignups: signups.map((row) => ({
        id: row.id,
        name: row.name,
        email: row.email,
        createdAt: row.created_at.toISOString(),
      })),
      recentActivity: activity.map((row) => ({
        id: row.id,
        action: row.action,
        actorName: row.actor_name ?? 'System',
        entityType: row.entity_type,
        createdAt: row.created_at.toISOString(),
      })),
    };
  });

  /* ------------------------------------------------------------- applications */

  app.get('/applications', async (req): Promise<PageDto<AdminApplicationDto>> => {
    const query = queryOf(req.query);
    const { page, pageSize } = pagination.parse(query);
    const params: unknown[] = [];
    let where = 'a.archived = $1';
    params.push(query.archived === 'true');
    if (query.status) {
      params.push(query.status);
      where += ` AND a.status = $${params.length}`;
    }
    if (query.q) {
      params.push(`%${escapeLike(query.q.trim().slice(0, 120))}%`);
      where += ` AND (a.name ILIKE $${params.length} ESCAPE '\\' OR a.email ILIKE $${params.length} ESCAPE '\\' OR r.title ILIKE $${params.length} ESCAPE '\\')`;
    }
    const total = await db.count(
      `SELECT count(*) FROM internship_applications a JOIN internship_roles r ON r.id = a.role_id WHERE ${where}`,
      params,
    );
    params.push(pageSize, (page - 1) * pageSize);
    const rows = await db.many<{
      id: string;
      role_id: string;
      role_slug: string;
      role_title: string;
      user_id: string | null;
      user_name: string | null;
      user_email: string | null;
      name: string;
      email: string;
      phone: string;
      portfolio_url: string;
      linkedin_url: string;
      message: string;
      status: AdminApplicationDto['status'];
      admin_notes: string;
      archived: boolean;
      submitted_at: Date;
      updated_at: Date;
    }>(
      `SELECT a.id, a.role_id, r.slug AS role_slug, r.title AS role_title, a.user_id, u.name AS user_name, u.email AS user_email, a.name, a.email, a.phone, a.portfolio_url, a.linkedin_url, a.message, a.status, a.admin_notes, a.archived, a.submitted_at, a.updated_at
       FROM internship_applications a JOIN internship_roles r ON r.id = a.role_id LEFT JOIN users u ON u.id = a.user_id WHERE ${where} ORDER BY a.submitted_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    return { items: rows.map(toAdminApplication), total, page, pageSize };
  });

  app.get('/applications/export.csv', async (req, reply) => {
    const rows = await db.many<{
      role_title: string;
      name: string;
      email: string;
      phone: string;
      portfolio_url: string;
      linkedin_url: string;
      message: string;
      status: string;
      submitted_at: Date;
    }>(
      'SELECT r.title AS role_title, a.name, a.email, a.phone, a.portfolio_url, a.linkedin_url, a.message, a.status, a.submitted_at FROM internship_applications a JOIN internship_roles r ON r.id = a.role_id WHERE a.archived = false ORDER BY a.submitted_at DESC',
    );
    const header = [
      'Submitted',
      'Role',
      'Name',
      'Email',
      'Phone',
      'Portfolio',
      'LinkedIn',
      'Status',
      'Message',
    ];
    const lines = [
      header.join(','),
      ...rows.map((row) =>
        [
          row.submitted_at.toISOString(),
          row.role_title,
          row.name,
          row.email,
          row.phone,
          row.portfolio_url,
          row.linkedin_url,
          row.status,
          row.message,
        ]
          .map(csvCell)
          .join(','),
      ),
    ];
    await auditFromRequest(db, req, 'admin.applications_exported', 'application', null, {
      rows: rows.length,
    });
    reply.header('content-type', 'text/csv; charset=utf-8');
    reply.header(
      'content-disposition',
      `attachment; filename="internship-applications-${new Date().toISOString().slice(0, 10)}.csv"`,
    );
    return lines.join('\r\n');
  });

  app.get('/applications/:id', async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const row = await db.one<Parameters<typeof toAdminApplication>[0]>(
      'SELECT a.*, r.slug AS role_slug, r.title AS role_title, u.name AS user_name, u.email AS user_email FROM internship_applications a JOIN internship_roles r ON r.id = a.role_id LEFT JOIN users u ON u.id = a.user_id WHERE a.id = $1',
      [id],
    );
    if (!row) throw notFound('Application not found.');
    return toAdminApplication(row);
  });

  app.patch('/applications/:id', async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const input = applicationUpdateSchema.parse(req.body ?? {});
    const fields: string[] = [];
    const params: unknown[] = [];
    if (input.status !== undefined) {
      params.push(input.status);
      fields.push(`status = $${params.length}`);
    }
    if (input.adminNotes !== undefined) {
      params.push(input.adminNotes.trim());
      fields.push(`admin_notes = $${params.length}`);
    }
    if (input.archived !== undefined) {
      params.push(input.archived);
      fields.push(`archived = $${params.length}`);
    }
    if (!fields.length) throw badRequest('Nothing to update.');
    params.push(id);
    const row = await db.query(
      `UPDATE internship_applications SET ${fields.join(', ')} WHERE id = $${params.length} RETURNING id`,
      params,
    );
    if (!row.rowCount) throw notFound('Application not found.');
    await auditFromRequest(db, req, 'admin.application_updated', 'application', id, input);
    return { ok: true };
  });

  /* ------------------------------------------------------------- users */

  app.get('/users', async (req): Promise<PageDto<AdminUserDto>> => {
    const query = queryOf(req.query);
    const { page, pageSize } = pagination.parse(query);
    const params: unknown[] = [];
    let where = 'true';
    if (query.role) {
      params.push(query.role);
      where += ` AND u.role = $${params.length}`;
    }
    if (query.q) {
      params.push(`%${escapeLike(query.q.trim().slice(0, 120))}%`);
      where += ` AND (u.name ILIKE $${params.length} ESCAPE '\\' OR u.email ILIKE $${params.length} ESCAPE '\\')`;
    }
    const total = await db.count(`SELECT count(*) FROM users u WHERE ${where}`, params);
    params.push(pageSize, (page - 1) * pageSize);
    const rows = await db.many<{
      id: string;
      email: string;
      name: string;
      role: AdminUserDto['role'];
      status: AdminUserDto['status'];
      email_verified_at: Date | null;
      handle: string | null;
      public_profile: boolean;
      created_at: Date;
      last_login_at: Date | null;
      enrollments: string;
    }>(
      `SELECT u.*, (SELECT count(*) FROM enrollments e WHERE e.user_id = u.id)::text AS enrollments FROM users u WHERE ${where} ORDER BY u.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    return {
      items: rows.map((row) => ({
        ...toUserDto({
          ...row,
          password_hash: null,
          failed_login_count: 0,
          locked_until: null,
          updated_at: row.created_at,
        }),
        lastLoginAt: iso(row.last_login_at),
        enrollments: Number(row.enrollments),
      })),
      total,
      page,
      pageSize,
    };
  });

  app.patch('/users/:id', async (req) => {
    const actor = req.user!;
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const input = userUpdateSchema.parse(req.body ?? {});
    if (id === actor.id) throw forbidden('You cannot change your own role or status.');
    const target = await getUserById(db, id);
    if (!target) throw notFound('User not found.');
    if (target.role === 'owner' && actor.role !== 'owner')
      throw forbidden('Only an owner can modify another owner.');
    if (input.role === 'owner' && actor.role !== 'owner')
      throw forbidden('Only an owner can grant the owner role.');
    if ((input.role && input.role !== 'owner') || input.status === 'suspended') {
      if (target.role === 'owner') {
        const owners = await db.count(
          "SELECT count(*) FROM users WHERE role = 'owner' AND status = 'active'",
        );
        if (owners <= 1) throw forbidden('There must be at least one active owner.');
      }
    }
    await db.query(
      'UPDATE users SET role = COALESCE($2, role), status = COALESCE($3, status) WHERE id = $1',
      [id, input.role ?? null, input.status ?? null],
    );
    if (input.verifyEmail === true && !target.email_verified_at) {
      await db.query(
        'UPDATE users SET email_verified_at = now() WHERE id = $1 AND email_verified_at IS NULL',
        [id],
      );
      await db.query(
        "UPDATE email_tokens SET used_at = now() WHERE user_id = $1 AND kind = 'verify_email' AND used_at IS NULL",
        [id],
      );
      await auditFromRequest(db, req, 'admin.user_verified', 'user', id);
    }
    await auditFromRequest(db, req, 'admin.user_updated', 'user', id, input);
    return { ok: true };
  });

  app.post('/users/:id/resend-verification', async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const target = await getUserById(db, id);
    if (!target) throw notFound('User not found.');
    if (target.email_verified_at) return { ok: true, alreadyVerified: true };
    const token = await issueToken(db, target.id, 'verify_email');
    await sendVerificationEmail(app.ctx, target, token);
    await auditFromRequest(db, req, 'admin.verification_resent', 'user', id);
    return { ok: true };
  });

  app.post('/users/invite', async (req, reply) => {
    const input = inviteUserSchema.parse(req.body ?? {});
    const existing = await db.one('SELECT id FROM users WHERE email = $1', [input.email]);
    if (existing)
      throw conflict('An account with that email already exists.', { email: 'Already registered.' });
    const row = await db.one<{ id: string }>(
      'INSERT INTO users (email, name, role, password_hash) VALUES ($1,$2,$3,NULL) RETURNING id',
      [input.email, input.name, input.role],
    );
    const user = (await getUserById(db, row!.id))!;
    const token = await issueToken(db, user.id, 'invite');
    await sendInviteEmail(app.ctx, user, user.role, token);
    await auditFromRequest(db, req, 'admin.user_invited', 'user', user.id, { role: user.role });
    reply.code(201);
    return toUserDto(user);
  });

  /* ------------------------------------------------------------- badges */

  app.get('/badges', async (): Promise<{ items: (BadgeDto & { status: string; awards: number })[] }> => {
    const rows = await db.many<{
      id: string;
      slug: string;
      name: string;
      description_md: string;
      criteria_md: string;
      image_url: string;
      kind: BadgeDto['kind'];
      status: string;
      awards: string;
    }>(
      'SELECT b.*, (SELECT count(*) FROM badge_awards a WHERE a.badge_id = b.id AND a.revoked_at IS NULL)::text AS awards FROM badges b ORDER BY b.kind, b.name',
    );
    return {
      items: rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        name: row.name,
        descriptionMd: row.description_md,
        criteriaMd: row.criteria_md,
        imageUrl: row.image_url,
        kind: row.kind,
        earnedAt: null,
        status: row.status,
        awards: Number(row.awards),
      })),
    };
  });

  app.post('/badges', async (req, reply) => {
    const input = badgeUpsertSchema.parse(req.body ?? {});
    try {
      const row = await db.one<{ id: string }>(
        'INSERT INTO badges (slug, name, description_md, criteria_md, image_url, kind, rule, status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',
        [
          input.slug,
          input.name,
          input.descriptionMd,
          input.criteriaMd,
          input.imageUrl || `/badges/${input.slug}.svg`,
          input.kind,
          JSON.stringify(input.rule),
          input.status,
        ],
      );
      await auditFromRequest(db, req, 'admin.badge_created', 'badge', row!.id);
      reply.code(201);
      return { id: row!.id };
    } catch (error) {
      if ((error as { code?: string }).code === '23505')
        throw conflict('A badge with that slug already exists.');
      throw error;
    }
  });

  app.patch('/badges/:id', async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const input = badgeUpsertSchema
      .partial()
      .omit({ slug: true })
      .parse(req.body ?? {});
    const row = await db.query(
      'UPDATE badges SET name=COALESCE($2,name), description_md=COALESCE($3,description_md), criteria_md=COALESCE($4,criteria_md), image_url=COALESCE($5,image_url), kind=COALESCE($6,kind), rule=COALESCE($7,rule), status=COALESCE($8,status) WHERE id=$1',
      [
        id,
        input.name ?? null,
        input.descriptionMd ?? null,
        input.criteriaMd ?? null,
        input.imageUrl ?? null,
        input.kind ?? null,
        input.rule ? JSON.stringify(input.rule) : null,
        input.status ?? null,
      ],
    );
    if (!row.rowCount) throw notFound('Badge not found.');
    return { ok: true };
  });

  app.delete('/badges/:id', async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    await db.query("UPDATE badges SET status = 'archived' WHERE id = $1", [id]);
    reply.code(204);
  });

  app.post('/badges/:id/award', async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const { userId } = awardBadgeSchema.pick({ userId: true }).parse(req.body ?? {});
    const badge = await db.one<{ id: string; name: string; description_md: string }>(
      'SELECT id, name, description_md FROM badges WHERE id = $1',
      [id],
    );
    if (!badge) throw notFound('Badge not found.');
    const user = await getUserById(db, userId);
    if (!user) throw notFound('User not found.');
    const inserted = await db.query(
      'INSERT INTO badge_awards (badge_id, user_id) VALUES ($1,$2) ON CONFLICT (user_id, badge_id) WHERE revoked_at IS NULL DO NOTHING',
      [id, userId],
    );
    if (!inserted.rowCount) throw conflict('That user already has this badge.');
    await sendBadgeEmail(app.ctx, user, badge.name, badge.description_md.slice(0, 300));
    await auditFromRequest(db, req, 'admin.badge_awarded', 'badge', id, { userId });
    return { ok: true };
  });

  app.post('/users/:id/badges/:badgeId/revoke', async (req) => {
    const { id, badgeId } = z.object({ id: z.string().uuid(), badgeId: z.string().uuid() }).parse(req.params);
    await db.query(
      'UPDATE badge_awards SET revoked_at = now() WHERE user_id = $1 AND badge_id = $2 AND revoked_at IS NULL',
      [id, badgeId],
    );
    await auditFromRequest(db, req, 'admin.badge_revoked', 'badge', badgeId, { userId: id });
    return { ok: true };
  });

  /* ------------------------------------------------------------- project review */

  app.get('/project-submissions', async (req) => {
    const status = queryOf(req.query).status ?? 'submitted';
    const rows = await db.many<{
      id: string;
      url: string;
      notes: string;
      status: string;
      submitted_at: Date;
      lesson_title: string;
      user_name: string;
      user_email: string;
      priority: boolean;
    }>(
      `SELECT p.id, p.url, p.notes, p.status, p.submitted_at, l.title AS lesson_title, u.name AS user_name, u.email AS user_email,
        EXISTS (SELECT 1 FROM subscriptions s WHERE s.user_id = p.user_id AND s.status IN ('active','trialing','past_due') AND (s.current_period_end IS NULL OR s.current_period_end > now())) AS priority
       FROM project_submissions p JOIN lessons l ON l.id = p.lesson_id JOIN users u ON u.id = p.user_id WHERE p.status = $1
       ORDER BY priority DESC, p.submitted_at ASC LIMIT 100`,
      [status],
    );
    return {
      items: rows.map((row) => ({
        id: row.id,
        url: row.url,
        notes: row.notes,
        status: row.status,
        submittedAt: row.submitted_at.toISOString(),
        lessonTitle: row.lesson_title,
        priority: row.priority,
        user: { name: row.user_name, email: row.user_email },
      })),
    };
  });

  app.patch('/project-submissions/:id', async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const input = projectReviewSchema.parse(req.body ?? {});
    const row = await db.query<{ user_id: string; lesson_id: string; status: string }>(
      'UPDATE project_submissions SET status = $2, review_notes = $3, reviewer_id = $4, reviewed_at = now() WHERE id = $1 RETURNING user_id, lesson_id, status',
      [id, input.status, input.reviewNotes, req.user!.id],
    );
    const updated = row.rows[0];
    if (!updated) throw notFound('Submission not found.');
    if (updated.status === 'approved') {
      void recordStatement(db, {
        userId: updated.user_id,
        verb: 'completed',
        objectId: `urn:isa:project:${updated.lesson_id}`,
        objectName: 'Project',
        result: { success: true, completion: true },
      });
      const user = await getUserById(db, updated.user_id);
      if (user) await evaluateBadges(app.ctx, user);
    }
    await auditFromRequest(db, req, 'admin.project_reviewed', 'project_submission', id, {
      status: input.status,
    });
    return { ok: true };
  });

  /* ------------------------------------------------------------- outbox and audit */

  app.get('/outbox', async (req): Promise<PageDto<OutboxEntryDto>> => {
    const query = queryOf(req.query);
    const { page, pageSize } = pagination.parse(query);
    const params: unknown[] = [];
    let where = 'true';
    if (query.status) {
      params.push(query.status);
      where += ` AND status = $${params.length}`;
    }
    const total = await db.count(`SELECT count(*) FROM notification_outbox WHERE ${where}`, params);
    params.push(pageSize, (page - 1) * pageSize);
    const rows = await db.many<{
      id: string;
      kind: string;
      recipient: string;
      subject: string;
      status: OutboxEntryDto['status'];
      attempts: number;
      last_error: string | null;
      created_at: Date;
      sent_at: Date | null;
    }>(
      `SELECT id, kind, recipient, subject, status, attempts, last_error, created_at, sent_at FROM notification_outbox WHERE ${where} ORDER BY created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    return {
      items: rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        recipient: row.recipient,
        subject: row.subject,
        status: row.status,
        attempts: row.attempts,
        lastError: row.last_error,
        createdAt: row.created_at.toISOString(),
        sentAt: iso(row.sent_at),
      })),
      total,
      page,
      pageSize,
    };
  });

  app.get('/outbox/:id', async (req): Promise<OutboxEntryDto> => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const row = await db.one<{
      id: string;
      kind: string;
      recipient: string;
      subject: string;
      status: OutboxEntryDto['status'];
      attempts: number;
      last_error: string | null;
      body_text: string;
      created_at: Date;
      sent_at: Date | null;
    }>(
      'SELECT id, kind, recipient, subject, status, attempts, last_error, body_text, created_at, sent_at FROM notification_outbox WHERE id = $1',
      [id],
    );
    if (!row) throw notFound('Message not found.');
    const link = (row.body_text.match(/https?:\/\/[^\s)"'>]+/) ?? [])[0] ?? null;
    return {
      id: row.id,
      kind: row.kind,
      recipient: row.recipient,
      subject: row.subject,
      status: row.status,
      attempts: row.attempts,
      lastError: row.last_error,
      createdAt: row.created_at.toISOString(),
      sentAt: iso(row.sent_at),
      bodyText: row.body_text,
      actionUrl: link,
    };
  });

  app.post('/outbox/:id/retry', async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    await app.ctx.outbox.retry(id);
    await auditFromRequest(db, req, 'admin.outbox_retried', 'outbox', id);
    return { ok: true };
  });

  app.get('/audit', async (req): Promise<PageDto<AuditEntryDto>> => {
    const { page, pageSize } = pagination.parse(queryOf(req.query));
    const total = await db.count('SELECT count(*) FROM audit_log');
    const rows = await db.many<{
      id: string;
      action: string;
      entity_type: string | null;
      entity_id: string | null;
      data: Record<string, unknown>;
      created_at: Date;
      actor_id: string | null;
      actor_name: string | null;
    }>(
      'SELECT a.id, a.action, a.entity_type, a.entity_id, a.data, a.created_at, a.actor_id, u.name AS actor_name FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id ORDER BY a.created_at DESC LIMIT $1 OFFSET $2',
      [pageSize, (page - 1) * pageSize],
    );
    return {
      items: rows.map((row) => ({
        id: row.id,
        actor: row.actor_id ? { id: row.actor_id, name: row.actor_name ?? '' } : null,
        action: row.action,
        entityType: row.entity_type,
        entityId: row.entity_id,
        data: row.data,
        createdAt: row.created_at.toISOString(),
      })),
      total,
      page,
      pageSize,
    };
  });

  /* ------------------------------------------------------------- certificates and feedback */

  app.get('/certificates', async (req) => {
    const { page, pageSize } = pagination.parse(queryOf(req.query));
    const rows = await db.many<{
      serial: string;
      kind: string;
      title: string;
      recipient: string;
      email: string;
      issued_at: Date;
      expires_at: Date | null;
      revoked_at: Date | null;
    }>(
      `SELECT c.serial, c.kind, c.payload->>'title' AS title, u.name AS recipient, u.email, c.issued_at, c.expires_at, c.revoked_at FROM certificates c JOIN users u ON u.id = c.user_id ORDER BY c.issued_at DESC LIMIT $1 OFFSET $2`,
      [pageSize, (page - 1) * pageSize],
    );
    const total = await db.count('SELECT count(*) FROM certificates');
    return {
      items: rows.map((row) => ({
        serial: row.serial,
        kind: row.kind,
        title: row.title,
        recipient: row.recipient,
        email: row.email,
        issuedAt: row.issued_at.toISOString(),
        expiresAt: iso(row.expires_at),
        revokedAt: iso(row.revoked_at),
      })),
      total,
      page,
      pageSize,
    };
  });

  app.post('/certificates/:serial/revoke', async (req) => {
    const { serial } = z.object({ serial: z.string().min(5).max(80) }).parse(req.params);
    const { reason } = revokeCertificateSchema.parse(req.body ?? {});
    const row = await db.query(
      'UPDATE certificates SET revoked_at = now(), revoke_reason = $2 WHERE serial = $1 AND revoked_at IS NULL RETURNING id',
      [serial, reason],
    );
    if (!row.rowCount) throw notFound('Active certificate not found.');
    await db.query(
      'INSERT INTO revoked_credentials (serial, reason) VALUES ($1,$2) ON CONFLICT (serial) DO UPDATE SET reason = EXCLUDED.reason',
      [serial, reason],
    );
    await auditFromRequest(db, req, 'admin.certificate_revoked', 'certificate', serial, { reason });
    return { ok: true };
  });

  app.get('/feedback', async () => {
    const rows = await db.many<{
      id: string;
      rating: number;
      comments: string;
      created_at: Date;
      program_title: string;
      user_name: string;
    }>(
      'SELECT f.id, f.rating, f.comments, f.created_at, p.title AS program_title, u.name AS user_name FROM feedback f JOIN programs p ON p.id = f.program_id JOIN users u ON u.id = f.user_id ORDER BY f.created_at DESC LIMIT 200',
    );
    return {
      items: rows.map((row) => ({
        id: row.id,
        rating: row.rating,
        comments: row.comments,
        createdAt: row.created_at.toISOString(),
        programTitle: row.program_title,
        userName: row.user_name,
      })),
    };
  });

  /* ------------------------------------------------------------- xAPI export */

  app.get('/xapi/export', async (req, reply) => {
    const format = queryOf(req.query).format === 'json' ? 'json' : 'csv';
    const rows = await db.many<{
      user_id: string;
      verb_id: string;
      object_id: string;
      object_name: string;
      result: Record<string, unknown>;
      stored_at: Date;
    }>(
      'SELECT user_id, verb_id, object_id, object_name, result, stored_at FROM xapi_statements ORDER BY stored_at DESC LIMIT 5000',
    );
    await auditFromRequest(db, req, 'admin.xapi_exported', 'xapi', null, { rows: rows.length, format });
    reply.header('content-disposition', `attachment; filename="xapi-statements.${format}"`);
    if (format === 'json') {
      reply.header('content-type', 'application/json; charset=utf-8');
      return rows.map((row) => ({
        actor: { account: { homePage: app.ctx.config.appOrigin, name: row.user_id } },
        verb: { id: row.verb_id },
        object: { id: row.object_id, definition: { name: { 'en-US': row.object_name } } },
        result: row.result,
        timestamp: row.stored_at.toISOString(),
      }));
    }
    const lines = [
      'userId,verb,objectId,objectName,result,storedAt',
      ...rows.map((row) =>
        [
          row.user_id,
          row.verb_id,
          row.object_id,
          row.object_name,
          JSON.stringify(row.result),
          row.stored_at.toISOString(),
        ]
          .map(csvCell)
          .join(','),
      ),
    ];
    reply.header('content-type', 'text/csv; charset=utf-8');
    return lines.join('\r\n');
  });
  void ROLES;
}

function toAdminApplication(row: {
  id: string;
  role_id: string;
  role_slug: string;
  role_title: string;
  user_id: string | null;
  user_name: string | null;
  user_email: string | null;
  name: string;
  email: string;
  phone: string;
  portfolio_url: string;
  linkedin_url: string;
  message: string;
  status: AdminApplicationDto['status'];
  admin_notes: string;
  archived: boolean;
  submitted_at: Date;
  updated_at: Date;
}): AdminApplicationDto {
  return {
    id: row.id,
    role: { id: row.role_id, slug: row.role_slug, title: row.role_title },
    user: row.user_id ? { id: row.user_id, name: row.user_name ?? '', email: row.user_email ?? '' } : null,
    name: row.name,
    email: row.email,
    phone: row.phone,
    portfolioUrl: row.portfolio_url,
    linkedinUrl: row.linkedin_url,
    message: row.message,
    status: row.status,
    adminNotes: row.admin_notes,
    archived: row.archived,
    submittedAt: isoRequired(row.submitted_at),
    updatedAt: isoRequired(row.updated_at),
  };
}
void audit;
