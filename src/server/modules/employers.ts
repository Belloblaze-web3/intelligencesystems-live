import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  adminInternshipRoleSchema,
  adminOrganizationCreateSchema,
  apiKeyCreateSchema,
  employerApplicationUpdateSchema,
  offerResponseSchema,
  orgMemberInviteSchema,
  orgMemberUpdateSchema,
  organizationCreateSchema,
  organizationStatusSchema,
  organizationUpdateSchema,
  orgRoleUpsertSchema,
  placementCompleteSchema,
  placementCreateSchema,
  invoiceCreateSchema,
  verificationBatchSchema,
  type ApiKeyDto,
  type AdminOrganizationDto,
  type B2bInvoiceDto,
  type EmployerApplicationDto,
  type OrganizationDetailDto,
  type OrganizationSummaryDto,
  type OrgRoleDto,
  type PageDto,
  type PlacementDto,
  type VerificationResultDto,
} from '../../shared/api';
import { LEGAL_VERSIONS } from '../../shared/constants';
import { audit, auditFromRequest } from '../audit';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { randomToken, sha256Hex } from '../lib/crypto';
import { EVENTS, recordEvent } from '../lib/analytics';
import { escapeLike, iso, isoRequired, queryOf } from '../mappers';
import { isAdmin, requireAdmin, requireAuth, requireVerified } from '../security/sessions';
import { issueToken } from '../security/tokens';
import { issueInternshipCertificate } from './certificates';
import { getUserByEmail } from './users';
import {
  sendAdminAlert,
  sendInternshipOfferEmail,
  sendInviteEmail,
  sendPartnerApprovedEmail,
} from '../notify';
import type { AppContext } from '../types';

const pagination = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

interface OrganizationRow {
  id: string;
  slug: string;
  name: string;
  kind: 'employer' | 'sponsor' | 'corporate';
  website: string;
  contact_email: string;
  country: string | null;
  description_md: string;
  plan: 'free' | 'posting' | 'talent' | 'corporate';
  status: 'pending' | 'approved' | 'suspended';
  owner_user_id: string | null;
  stripe_customer_id: string | null;
  notes: string;
  approved_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

type OrgRole = 'owner' | 'admin' | 'recruiter';

async function uniqueSlug(ctx: AppContext, base: string): Promise<string> {
  const clean =
    base
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'partner';
  for (let suffix = 0; suffix < 50; suffix += 1) {
    const candidate = suffix === 0 ? clean : `${clean.slice(0, 55)}-${suffix + 1}`;
    const exists = await ctx.db.one('SELECT 1 FROM organizations WHERE slug = $1', [candidate]);
    if (!exists) return candidate;
  }
  throw conflict('Could not generate a unique partner address. Choose a different name.');
}

async function membership(ctx: AppContext, orgId: string, userId: string): Promise<OrgRole | null> {
  const row = await ctx.db.one<{ role: OrgRole }>(
    'SELECT role FROM organization_members WHERE organization_id = $1 AND user_id = $2',
    [orgId, userId],
  );
  return row?.role ?? null;
}

async function loadOrganization(ctx: AppContext, idOrSlug: string): Promise<OrganizationRow | null> {
  const uuid = /^[0-9a-f-]{36}$/i.test(idOrSlug);
  return ctx.db.one<OrganizationRow>(`SELECT * FROM organizations WHERE ${uuid ? 'id = $1' : 'slug = $1'}`, [
    idOrSlug,
  ]);
}

async function orgForMember(
  ctx: AppContext,
  userId: string,
  idOrSlug: string,
  options: { allowStaff?: boolean } = {},
) {
  const org = await loadOrganization(ctx, idOrSlug);
  if (!org) throw notFound('Partner organisation not found.');
  const role = await membership(ctx, org.id, userId);
  const viewer = options.allowStaff
    ? await ctx.db.one<{ role: 'learner' | 'instructor' | 'admin' | 'owner' }>(
        'SELECT role FROM users WHERE id = $1',
        [userId],
      )
    : null;
  const staff = Boolean(options.allowStaff && viewer && isAdmin(viewer.role));
  if (!role && !staff) throw forbidden('You are not a member of this partner organisation.');
  return { org, role: role ?? ('admin' as OrgRole), staff };
}

function canManage(role: OrgRole | null): boolean {
  return role === 'owner' || role === 'admin';
}

/* ------------------------------------------------------------------ serializers */

function roleDto(row: {
  id: string;
  slug: string;
  title: string;
  location: string;
  work_type: 'remote' | 'hybrid' | 'onsite';
  status: 'draft' | 'open' | 'closed';
  funding_type: 'sponsored' | 'employer' | 'unpaid';
  positions: number;
  stipend_cents: number;
  stipend_currency: string;
  description_md: string;
  requirements_md: string;
  created_at: Date;
  applicants?: string;
}): OrgRoleDto {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    location: row.location,
    workType: row.work_type,
    status: row.status,
    fundingType: row.funding_type,
    positions: row.positions,
    stipendCents: row.stipend_cents,
    stipendCurrency: row.stipend_currency,
    applicants: Number(row.applicants ?? 0),
    descriptionMd: row.description_md,
    requirementsMd: row.requirements_md,
    createdAt: isoRequired(row.created_at),
  };
}

interface PlacementRow {
  id: string;
  application_id: string;
  role_id: string;
  organization_id: string | null;
  user_id: string | null;
  starts_on: Date | null;
  ends_on: Date | null;
  hours: number;
  mentor_name: string;
  status: 'active' | 'completed' | 'terminated';
  fee_cents: number;
  fee_paid_at: Date | null;
  certificate_serial: string | null;
  created_at: Date;
  completed_at: Date | null;
  role_title: string;
  role_slug: string;
  candidate_name: string | null;
  candidate_email: string | null;
}

const PLACEMENT_SELECT = `SELECT pl.*, r.title AS role_title, r.slug AS role_slug, u.name AS candidate_name, u.email AS candidate_email
  FROM internship_placements pl JOIN internship_roles r ON r.id = pl.role_id LEFT JOIN users u ON u.id = pl.user_id`;

function placementDto(row: PlacementRow): PlacementDto {
  return {
    id: row.id,
    applicationId: row.application_id,
    role: { id: row.role_id, slug: row.role_slug, title: row.role_title },
    organizationId: row.organization_id,
    candidate: row.candidate_email ? { name: row.candidate_name ?? '', email: row.candidate_email } : null,
    status: row.status,
    startsOn: row.starts_on ? row.starts_on.toISOString().slice(0, 10) : null,
    endsOn: row.ends_on ? row.ends_on.toISOString().slice(0, 10) : null,
    hours: row.hours,
    mentorName: row.mentor_name,
    feeCents: row.fee_cents,
    feePaid: Boolean(row.fee_paid_at),
    certificateSerial: row.certificate_serial,
    createdAt: isoRequired(row.created_at),
    completedAt: iso(row.completed_at),
  };
}

function invoiceDto(row: {
  id: string;
  organization_id: string;
  description: string;
  amount_cents: number;
  currency: string;
  status: 'draft' | 'open' | 'paid' | 'void' | 'uncollectible';
  hosted_url: string | null;
  due_date: Date | null;
  paid_at: Date | null;
  created_at: Date;
}): B2bInvoiceDto {
  return {
    id: row.id,
    organizationId: row.organization_id,
    description: row.description,
    amountCents: row.amount_cents,
    currency: row.currency,
    status: row.status,
    hostedUrl: row.hosted_url,
    dueDate: row.due_date ? row.due_date.toISOString().slice(0, 10) : null,
    paidAt: iso(row.paid_at),
    createdAt: isoRequired(row.created_at),
  };
}

async function organizationDetail(
  ctx: AppContext,
  org: OrganizationRow,
  myRole: OrgRole,
): Promise<OrganizationDetailDto> {
  const members = await ctx.db.many<{
    user_id: string;
    name: string;
    email: string;
    role: OrgRole;
    created_at: Date;
  }>(
    'SELECT m.user_id, u.name, u.email, m.role, m.created_at FROM organization_members m JOIN users u ON u.id = m.user_id WHERE m.organization_id = $1 ORDER BY m.created_at',
    [org.id],
  );
  const roles = await ctx.db.many<Parameters<typeof roleDto>[0]>(
    `SELECT r.*, count(a.id) FILTER (WHERE a.status NOT IN ('rejected','declined','withdrawn'))::text AS applicants
     FROM internship_roles r LEFT JOIN internship_applications a ON a.role_id = r.id
     WHERE r.organization_id = $1 GROUP BY r.id ORDER BY r.created_at DESC`,
    [org.id],
  );
  const placements = await ctx.db.many<PlacementRow>(
    `${PLACEMENT_SELECT} WHERE pl.organization_id = $1 ORDER BY pl.created_at DESC LIMIT 200`,
    [org.id],
  );
  const invoices = await ctx.db.many<Parameters<typeof invoiceDto>[0]>(
    'SELECT * FROM b2b_invoices WHERE organization_id = $1 ORDER BY created_at DESC LIMIT 100',
    [org.id],
  );
  const impactRow = await ctx.db.one<{
    hires: string;
    completions: string;
    credentials: string;
    stipends: string;
  }>(
    `SELECT (SELECT count(*) FROM internship_placements WHERE organization_id = $1)::text AS hires,
            (SELECT count(*) FROM internship_placements WHERE organization_id = $1 AND status = 'completed')::text AS completions,
            (SELECT count(*) FROM internship_placements WHERE organization_id = $1 AND certificate_serial IS NOT NULL)::text AS credentials,
            (SELECT COALESCE(sum(stipend_cents * positions),0) FROM internship_roles WHERE organization_id = $1)::text AS stipends`,
    [org.id],
  );
  return {
    id: org.id,
    slug: org.slug,
    name: org.name,
    kind: org.kind,
    status: org.status,
    plan: org.plan,
    website: org.website,
    contactEmail: org.contact_email,
    country: org.country,
    descriptionMd: org.description_md,
    ownerUserId: org.owner_user_id,
    createdAt: isoRequired(org.created_at),
    myRole,
    members: members.map((row) => ({
      userId: row.user_id,
      name: row.name,
      email: row.email,
      role: row.role,
      createdAt: isoRequired(row.created_at),
    })),
    roles: roles.map(roleDto),
    placements: placements.map(placementDto),
    invoices: invoices.map(invoiceDto),
    impact: {
      fundedRoles: roles.length,
      stipendsCommittedCents: Number(impactRow?.stipends ?? 0),
      hires: Number(impactRow?.hires ?? 0),
      completions: Number(impactRow?.completions ?? 0),
      credentialsIssued: Number(impactRow?.credentials ?? 0),
    },
  };
}

async function applicationDto(row: Record<string, unknown>): Promise<EmployerApplicationDto> {
  return {
    id: String(row.id),
    role: { id: String(row.role_id), slug: String(row.role_slug), title: String(row.role_title) },
    candidate: {
      name: String(row.name),
      email: String(row.email),
      phone: String(row.phone ?? ''),
      portfolioUrl: String(row.portfolio_url ?? ''),
      linkedinUrl: String(row.linkedin_url ?? ''),
      message: String(row.message ?? ''),
    },
    status: row.status as EmployerApplicationDto['status'],
    recruiterNotes: String(row.recruiter_notes ?? ''),
    offerCents: row.offer_cents === null || row.offer_cents === undefined ? null : Number(row.offer_cents),
    sharedWithOrgAt: iso(row.shared_with_org_at as Date | null),
    submittedAt: isoRequired(row.submitted_at as Date),
    updatedAt: isoRequired(row.updated_at as Date),
  };
}

/* ------------------------------------------------------------------ shared helpers */

async function createPartnerOrganization(
  ctx: AppContext,
  input: {
    name: string;
    kind: 'employer' | 'sponsor' | 'corporate';
    contactEmail: string;
    website?: string;
    country?: string;
    descriptionMd: string;
    notes?: string;
  },
  ownerId: string | null,
): Promise<OrganizationRow> {
  const slug = await uniqueSlug(ctx, input.name);
  const row = await ctx.db.one<OrganizationRow>(
    `INSERT INTO organizations (slug, name, kind, contact_email, website, country, description_md, owner_user_id, notes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [
      slug,
      input.name,
      input.kind,
      input.contactEmail,
      input.website ?? '',
      input.country ?? null,
      input.descriptionMd,
      ownerId,
      input.notes ?? '',
    ],
  );
  if (!row) throw conflict('Could not create the organisation.');
  if (ownerId)
    await ctx.db.query(
      "INSERT INTO organization_members (organization_id, user_id, role) VALUES ($1,$2,'owner') ON CONFLICT DO NOTHING",
      [row.id, ownerId],
    );
  return row;
}

/** Creates an invited user (no password yet) and an invite token; used for partner team members. */
async function inviteUserToOrganization(
  ctx: AppContext,
  org: OrganizationRow,
  email: string,
  role: 'admin' | 'recruiter',
): Promise<{ userId: string; invited: boolean }> {
  let user = await getUserByEmail(ctx.db, email);
  let invited = false;
  if (!user) {
    const local = email.split('@')[0] ?? 'Partner';
    const name = local.length >= 2 ? local.replace(/[._-]+/g, ' ').slice(0, 60) : 'Partner member';
    user = await ctx.db.one<import('../types').UserRow>(
      'INSERT INTO users (email, name) VALUES ($1,$2) ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email RETURNING *',
      [email, name],
    );
    invited = true;
  }
  if (!user) throw conflict('Could not create the invitation.');
  const existing = await membership(ctx, org.id, user.id);
  if (existing) throw conflict('That person is already a member of this organisation.');
  await ctx.db.query('INSERT INTO organization_members (organization_id, user_id, role) VALUES ($1,$2,$3)', [
    org.id,
    user.id,
    role,
  ]);
  if (invited) {
    const token = await issueToken(ctx.db, user.id, 'invite');
    await sendInviteEmail(ctx, user, role === 'admin' ? 'partner admin' : 'partner recruiter', token);
  } else {
    await sendAdminAlert(
      ctx,
      'Added to a partner organisation',
      `${user.email} was added to ${org.name} as ${role}.`,
    ).catch(() => undefined);
  }
  return { userId: user.id, invited };
}

function apiKeyDto(row: {
  id: string;
  name: string;
  prefix: string;
  created_at: Date;
  last_used_at: Date | null;
  revoked_at: Date | null;
}): ApiKeyDto {
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    createdAt: isoRequired(row.created_at),
    lastUsedAt: iso(row.last_used_at),
    revokedAt: iso(row.revoked_at),
  };
}

async function createApiKey(
  ctx: AppContext,
  orgId: string,
  name: string,
  actorId: string,
): Promise<{ key: string; dto: ApiKeyDto }> {
  const token = `isa_live_${randomToken(24)}`;
  const prefix = token.slice(0, 16);
  const row = await ctx.db.one<{
    id: string;
    name: string;
    prefix: string;
    created_at: Date;
    last_used_at: Date | null;
    revoked_at: Date | null;
  }>(
    'INSERT INTO api_keys (organization_id, name, prefix, key_hash, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id, name, prefix, created_at, last_used_at, revoked_at',
    [orgId, name, prefix, sha256Hex(token), actorId],
  );
  if (!row) throw conflict('Could not create the API key.');
  return { key: token, dto: apiKeyDto(row) };
}

async function listApiKeys(ctx: AppContext, orgId: string): Promise<ApiKeyDto[]> {
  const rows = await ctx.db.many<{
    id: string;
    name: string;
    prefix: string;
    created_at: Date;
    last_used_at: Date | null;
    revoked_at: Date | null;
  }>(
    'SELECT id, name, prefix, created_at, last_used_at, revoked_at FROM api_keys WHERE organization_id = $1 ORDER BY created_at DESC',
    [orgId],
  );
  return rows.map(apiKeyDto);
}

/* ------------------------------------------------------------------ routes */

export async function employerRoutes(app: FastifyInstance): Promise<void> {
  const { db, config } = app.ctx;

  app.get('/me/organizations', async (req): Promise<OrganizationSummaryDto[]> => {
    const user = await requireAuth(req);
    const rows = await db.many<{
      id: string;
      slug: string;
      name: string;
      kind: OrganizationRow['kind'];
      status: OrganizationRow['status'];
      plan: OrganizationRow['plan'];
      role: OrgRole;
      open_roles: string;
      open_apps: string;
    }>(
      `SELECT o.id, o.slug, o.name, o.kind, o.status, o.plan, m.role,
              (SELECT count(*) FROM internship_roles r WHERE r.organization_id = o.id AND r.status = 'open')::text AS open_roles,
              (SELECT count(*) FROM internship_applications a WHERE a.organization_id = o.id AND a.status IN ('new','reviewing','shortlisted','offered','accepted'))::text AS open_apps
       FROM organization_members m JOIN organizations o ON o.id = m.organization_id WHERE m.user_id = $1 ORDER BY o.name`,
      [user.id],
    );
    return rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      name: row.name,
      kind: row.kind,
      status: row.status,
      plan: row.plan,
      role: row.role,
      openRoles: Number(row.open_roles),
      openApplications: Number(row.open_apps),
    }));
  });

  app.post(
    '/employer/organizations',
    { config: { rateLimit: { max: 5, timeWindow: 60 * 60 * 1000 } } },
    async (req, reply) => {
      const user = await requireVerified(req);
      const input = organizationCreateSchema.parse(req.body ?? {});
      if (input.websiteHoneypot) {
        reply.code(201);
        return { id: 'ok' };
      }
      const org = await createPartnerOrganization(app.ctx, input, user.id);
      recordEvent(db, EVENTS.orgRegistered, { userId: user.id, metadata: { organizationKind: org.kind } });
      await auditFromRequest(db, req, 'partner.registered', 'organization', org.id, { kind: org.kind });
      await sendAdminAlert(
        app.ctx,
        'New partner application',
        `${org.name} (${org.kind}) applied as an academy partner. Review it in Staff → Partners.`,
      ).catch(() => undefined);
      reply.code(201);
      return organizationDetail(app.ctx, org, 'owner');
    },
  );

  app.get('/employer/organizations/:slug', async (req): Promise<OrganizationDetailDto> => {
    const user = await requireAuth(req);
    const { slug } = req.params as { slug: string };
    const { org, role } = await orgForMember(app.ctx, user.id, slug, { allowStaff: true });
    return organizationDetail(app.ctx, org, role);
  });

  app.patch('/employer/organizations/:id', async (req) => {
    const user = await requireAuth(req);
    const { id } = req.params as { id: string };
    const { org, role } = await orgForMember(app.ctx, user.id, id);
    if (!canManage(role)) throw forbidden('Only organisation owners and admins can update the profile.');
    const input = organizationUpdateSchema.parse(req.body ?? {});
    const updated = await db.one<OrganizationRow>(
      `UPDATE organizations SET name = COALESCE($2, name), website = COALESCE($3, website), contact_email = COALESCE($4, contact_email),
         description_md = COALESCE($5, description_md), updated_at = now() WHERE id = $1 RETURNING *`,
      [
        org.id,
        input.name ?? null,
        input.website ?? null,
        input.contactEmail ?? null,
        input.descriptionMd ?? null,
      ],
    );
    await auditFromRequest(db, req, 'partner.updated', 'organization', org.id);
    return organizationDetail(app.ctx, updated!, role);
  });

  app.post(
    '/employer/organizations/:id/members',
    { config: { rateLimit: { max: 20, timeWindow: 60 * 60 * 1000 } } },
    async (req) => {
      const user = await requireAuth(req);
      const { id } = req.params as { id: string };
      const { org, role } = await orgForMember(app.ctx, user.id, id);
      if (!canManage(role)) throw forbidden('Only organisation owners and admins can invite teammates.');
      const input = orgMemberInviteSchema.parse(req.body ?? {});
      const members = await db.count('SELECT count(*) FROM organization_members WHERE organization_id = $1', [
        org.id,
      ]);
      if (members >= 20) throw badRequest('An organisation can have at most 20 members.');
      const result = await inviteUserToOrganization(app.ctx, org, input.email, input.role);
      await auditFromRequest(db, req, 'partner.member_invited', 'organization', org.id, {
        userId: result.userId,
        role: input.role,
      });
      return { ...result };
    },
  );

  app.patch('/employer/organizations/:id/members/:userId', async (req) => {
    const user = await requireAuth(req);
    const { id, userId } = req.params as { id: string; userId: string };
    const { org, role } = await orgForMember(app.ctx, user.id, id);
    if (role !== 'owner') throw forbidden('Only the owner can change teammate roles.');
    if (userId === org.owner_user_id)
      throw badRequest('Transfer ownership instead of changing the owner’s role.');
    const input = orgMemberUpdateSchema.parse(req.body ?? {});
    await db.query('UPDATE organization_members SET role = $3 WHERE organization_id = $1 AND user_id = $2', [
      org.id,
      userId,
      input.role,
    ]);
    await auditFromRequest(db, req, 'partner.member_role_changed', 'organization', org.id, {
      userId,
      role: input.role,
    });
    return { ok: true };
  });

  app.delete('/employer/organizations/:id/members/:userId', async (req) => {
    const user = await requireAuth(req);
    const { id, userId } = req.params as { id: string; userId: string };
    const { org, role } = await orgForMember(app.ctx, user.id, id);
    if (!canManage(role) && userId !== user.id) throw forbidden();
    if (userId === org.owner_user_id) throw badRequest('The owner cannot leave; transfer ownership first.');
    await db.query('DELETE FROM organization_members WHERE organization_id = $1 AND user_id = $2', [
      org.id,
      userId,
    ]);
    await auditFromRequest(db, req, 'partner.member_removed', 'organization', org.id, { userId });
    return { ok: true };
  });

  app.post('/employer/organizations/:id/roles', async (req, reply) => {
    const user = await requireVerified(req);
    const { id } = req.params as { id: string };
    const { org, role } = await orgForMember(app.ctx, user.id, id);
    if (!canManage(role)) throw forbidden('Only owners and admins can post roles.');
    if (org.status !== 'approved')
      throw forbidden('Your organisation must be approved by academy staff before posting roles.');
    if (org.kind !== 'employer')
      throw badRequest('Sponsor partners fund academy roles; they do not post their own.');
    const input = orgRoleUpsertSchema.parse(req.body ?? {});
    const program = input.programSlug
      ? await db.one<{ id: string }>("SELECT id FROM programs WHERE slug = $1 AND status = 'published'", [
          input.programSlug,
        ])
      : null;
    const slug = await uniqueRoleSlug(app.ctx, input.slug ?? input.title);
    const fee = config.employer.feesEnabled ? config.employer.placementFeeCents : 0;
    const row = await db.one<{ id: string }>(
      `INSERT INTO internship_roles (slug, title, team, program_id, location, work_type, duration, stipend, stipend_cents, stipend_currency, positions, description_md, requirements_md, status, organization_id, funding_type, fee_cents, mentor_name)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'draft',$14,'employer',$15,$16) RETURNING id`,
      [
        slug,
        input.title,
        org.name,
        program?.id ?? null,
        input.location,
        input.workType,
        input.duration,
        formatStipend(input.stipendCents, input.stipendCurrency),
        input.stipendCents,
        input.stipendCurrency,
        input.positions,
        input.descriptionMd,
        input.requirementsMd,
        org.id,
        fee,
        input.mentorName,
      ],
    );
    recordEvent(db, EVENTS.rolePosted, { userId: user.id });
    await auditFromRequest(db, req, 'partner.role_posted', 'internship_role', row!.id, {
      organizationId: org.id,
    });
    reply.code(201);
    return { id: row!.id, status: 'draft', slug };
  });

  app.patch('/employer/roles/:id', async (req) => {
    const user = await requireVerified(req);
    const { id } = req.params as { id: string };
    const roleRow = await db.one<{ id: string; organization_id: string; status: string }>(
      'SELECT id, organization_id, status FROM internship_roles WHERE id = $1',
      [id],
    );
    if (!roleRow || !roleRow.organization_id) throw notFound('Role not found.');
    const { role, org } = await orgForMember(app.ctx, user.id, roleRow.organization_id);
    if (!canManage(role)) throw forbidden('Only owners and admins can edit roles.');
    if (roleRow.status === 'closed') throw badRequest('This role is closed.');
    const input = orgRoleUpsertSchema.partial().parse(req.body ?? {});
    const program = input.programSlug
      ? await db.one<{ id: string }>("SELECT id FROM programs WHERE slug = $1 AND status = 'published'", [
          input.programSlug,
        ])
      : null;
    await db.query(
      `UPDATE internship_roles SET title = COALESCE($2, title), location = COALESCE($3, location), work_type = COALESCE($4, work_type),
         duration = COALESCE($5, duration), stipend_cents = COALESCE($6, stipend_cents), positions = COALESCE($7, positions),
         description_md = COALESCE($8, description_md), requirements_md = COALESCE($9, requirements_md), program_id = COALESCE($10, program_id),
         mentor_name = COALESCE($11, mentor_name), team = $12,
         stipend = CASE WHEN $6::int IS NULL THEN stipend ELSE $13 END, updated_at = now()
       WHERE id = $1`,
      [
        roleRow.id,
        input.title ?? null,
        input.location ?? null,
        input.workType ?? null,
        input.duration ?? null,
        input.stipendCents ?? null,
        input.positions ?? null,
        input.descriptionMd ?? null,
        input.requirementsMd ?? null,
        program?.id ?? null,
        input.mentorName ?? null,
        org.name,
        formatStipend(input.stipendCents ?? 0, 'USD'),
      ],
    );
    await auditFromRequest(db, req, 'partner.role_updated', 'internship_role', roleRow.id);
    return { ok: true };
  });

  app.delete('/employer/roles/:id', async (req) => {
    const user = await requireVerified(req);
    const { id } = req.params as { id: string };
    const roleRow = await db.one<{ organization_id: string }>(
      'SELECT organization_id FROM internship_roles WHERE id = $1',
      [id],
    );
    if (!roleRow?.organization_id) throw notFound('Role not found.');
    const { role } = await orgForMember(app.ctx, user.id, roleRow.organization_id);
    if (!canManage(role)) throw forbidden();
    await db.query("UPDATE internship_roles SET status = 'closed', updated_at = now() WHERE id = $1", [id]);
    await auditFromRequest(db, req, 'partner.role_closed', 'internship_role', id);
    return { ok: true };
  });

  app.get(
    '/employer/organizations/:id/applications',
    async (req): Promise<PageDto<EmployerApplicationDto>> => {
      const user = await requireAuth(req);
      const { id } = req.params as { id: string };
      const { org } = await orgForMember(app.ctx, user.id, id);
      if (org.kind === 'sponsor')
        throw forbidden('Sponsor partners receive aggregate reports, not candidate personal data.');
      if (org.status !== 'approved')
        throw forbidden('Your organisation must be approved before reviewing applications.');
      const query = queryOf(req.query);
      const { page, pageSize } = pagination.parse(query);
      const params: unknown[] = [org.id];
      let where = 'WHERE a.organization_id = $1 AND a.shared_with_org_at IS NOT NULL AND a.archived = false';
      if (
        query.status &&
        ['new', 'reviewing', 'shortlisted', 'offered', 'accepted', 'hired', 'completed', 'rejected'].includes(
          query.status,
        )
      ) {
        params.push(query.status);
        where += ` AND a.status = $${params.length}`;
      }
      if (query.roleId) {
        params.push(query.roleId);
        where += ` AND a.role_id = $${params.length}`;
      }
      const total = await db.count(`SELECT count(*) FROM internship_applications a ${where}`, params);
      const rows = await db.many<Record<string, unknown>>(
        `SELECT a.*, r.title AS role_title, r.slug AS role_slug FROM internship_applications a JOIN internship_roles r ON r.id = a.role_id ${where}
       ORDER BY a.submitted_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, pageSize, (page - 1) * pageSize],
      );
      return { total, page, pageSize, items: await Promise.all(rows.map(applicationDto)) };
    },
  );

  app.patch('/employer/applications/:id', async (req) => {
    const user = await requireVerified(req);
    const { id } = req.params as { id: string };
    const appRow = await db.one<{
      id: string;
      organization_id: string;
      user_id: string | null;
      role_title: string;
      stipend_cents: number;
      stipend_currency: string;
      shared_with_org_at: Date | null;
    }>(
      `SELECT a.id, a.organization_id, a.user_id, r.title AS role_title, r.stipend_cents, r.stipend_currency, a.shared_with_org_at
       FROM internship_applications a JOIN internship_roles r ON r.id = a.role_id WHERE a.id = $1`,
      [id],
    );
    if (!appRow?.organization_id) throw notFound('Application not found.');
    const { org, role } = await orgForMember(app.ctx, user.id, appRow.organization_id);
    if (!appRow.shared_with_org_at)
      throw forbidden('The candidate has not consented to share this application with partners.');
    if (org.status !== 'approved') throw forbidden('Your organisation is not approved yet.');
    const input = employerApplicationUpdateSchema.parse(req.body ?? {});
    if (input.status === 'offered') {
      if (!appRow.user_id) throw badRequest('The candidate needs an academy account to receive an offer.');
      const offer = input.offerCents ?? appRow.stipend_cents;
      await db.query(
        "UPDATE internship_applications SET status = 'offered', recruiter_notes = $2, offer_cents = $3, offer_sent_at = now(), decided_at = now(), reviewed_by = $4, updated_at = now() WHERE id = $1",
        [id, input.notes, offer, user.id],
      );
      const candidate = await db.one<{ name: string; email: string }>(
        'SELECT name, email FROM users WHERE id = $1',
        [appRow.user_id],
      );
      if (candidate)
        await sendInternshipOfferEmail(app.ctx, candidate, appRow.role_title, offer, appRow.stipend_currency);
      await sendAdminAlert(
        app.ctx,
        'Internship offer sent',
        `${org.name} sent an offer for ${appRow.role_title}.`,
      ).catch(() => undefined);
      recordEvent(db, EVENTS.offerSent, { userId: user.id });
    } else {
      await db.query(
        "UPDATE internship_applications SET status = $2, recruiter_notes = $3, decided_at = now(), reviewed_by = $4, updated_at = now() WHERE id = $1 AND status NOT IN ('hired','completed')",
        [id, input.status, input.notes, user.id],
      );
    }
    await auditFromRequest(db, req, 'partner.application_updated', 'internship_application', id, {
      status: input.status,
      organizationId: org.id,
      role: role ?? null,
    });
    return { ok: true };
  });

  app.post('/employer/organizations/:id/api-keys', async (req, reply) => {
    const user = await requireVerified(req);
    const { id } = req.params as { id: string };
    const { org, role } = await orgForMember(app.ctx, user.id, id);
    if (!canManage(role)) throw forbidden('Only owners and admins can create API keys.');
    if (org.status !== 'approved') throw forbidden('Your organisation must be approved first.');
    const input = apiKeyCreateSchema.parse(req.body ?? {});
    const result = await createApiKey(app.ctx, org.id, input.name, user.id);
    await auditFromRequest(db, req, 'partner.api_key_created', 'organization', org.id, {
      keyId: result.dto.id,
    });
    reply.code(201);
    return result;
  });

  app.get('/employer/organizations/:id/api-keys', async (req): Promise<ApiKeyDto[]> => {
    const user = await requireVerified(req);
    const { id } = req.params as { id: string };
    const { org, role } = await orgForMember(app.ctx, user.id, id);
    if (!canManage(role)) throw forbidden();
    return listApiKeys(app.ctx, org.id);
  });

  app.delete('/employer/organizations/:id/api-keys/:keyId', async (req) => {
    const user = await requireVerified(req);
    const { id, keyId } = req.params as { id: string; keyId: string };
    const { org, role } = await orgForMember(app.ctx, user.id, id);
    if (!canManage(role)) throw forbidden();
    await db.query(
      'UPDATE api_keys SET revoked_at = now() WHERE id = $1 AND organization_id = $2 AND revoked_at IS NULL',
      [keyId, org.id],
    );
    await auditFromRequest(db, req, 'partner.api_key_revoked', 'organization', org.id, { keyId });
    return { ok: true };
  });

  /* learner offers */
  app.get('/me/internship-offers', async (req) => {
    const user = await requireAuth(req);
    const rows = await db.many<Record<string, unknown>>(
      `SELECT a.id, a.status, a.offer_cents, a.recruiter_notes, a.offer_sent_at, r.title AS role_title, r.slug AS role_slug, r.stipend_cents, r.stipend_currency,
              o.name AS organization_name
       FROM internship_applications a JOIN internship_roles r ON r.id = a.role_id LEFT JOIN organizations o ON o.id = a.organization_id
       WHERE a.user_id = $1 AND a.status IN ('offered','accepted','hired','completed') ORDER BY a.updated_at DESC`,
      [user.id],
    );
    return {
      items: rows.map((row) => ({
        id: String(row.id),
        status: String(row.status),
        offerCents: row.offer_cents === null ? null : Number(row.offer_cents),
        stipendCents: Number(row.stipend_cents),
        stipendCurrency: String(row.stipend_currency),
        role: { title: String(row.role_title), slug: String(row.role_slug) },
        organizationName: row.organization_name ? String(row.organization_name) : null,
        notes: String(row.recruiter_notes ?? ''),
        offerSentAt: iso(row.offer_sent_at as Date | null),
      })),
    };
  });

  app.post('/me/internship-offers/:id/respond', async (req) => {
    const user = await requireVerified(req);
    const { id } = req.params as { id: string };
    const input = offerResponseSchema.parse(req.body ?? {});
    const row = await db.one<{ id: string; user_id: string; status: string }>(
      'SELECT id, user_id, status FROM internship_applications WHERE id = $1',
      [id],
    );
    if (!row || row.user_id !== user.id) throw notFound('Offer not found.');
    if (row.status !== 'offered') throw badRequest('This offer is no longer awaiting your response.');
    await db.query(
      'UPDATE internship_applications SET status = $2, decided_at = now(), updated_at = now() WHERE id = $1',
      [id, input.accept ? 'accepted' : 'declined'],
    );
    if (input.accept) {
      await db.query(
        "INSERT INTO consents (user_id, kind, version, granted, ip_hash) VALUES ($1,'recruitment_share',$2,true,$3) ON CONFLICT DO NOTHING",
        [user.id, LEGAL_VERSIONS.privacy, req.clientIpHash],
      );
      await sendAdminAlert(
        app.ctx,
        'Internship offer accepted',
        `${user.name} accepted an internship offer. Confirm the placement in Staff → Placements.`,
      ).catch(() => undefined);
      recordEvent(db, EVENTS.offerAccepted, { userId: user.id });
    }
    await auditFromRequest(db, req, 'internship.offer_responded', 'internship_application', id, {
      accepted: input.accept,
    });
    return { status: input.accept ? 'accepted' : 'declined' };
  });

  /* public verification API for employer partners (bearer key) */
  app.post(
    '/verification/batch',
    { config: { rateLimit: { max: 120, timeWindow: 60_000 } } },
    async (req, reply) => {
      const auth = String(req.headers.authorization ?? '');
      const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
      if (!token.startsWith('isa_live_'))
        throw reply.code(401).send({
          error: {
            code: 'unauthorized',
            message: 'Use a partner API key: Authorization: Bearer isa_live_…',
          },
        });
      const key = await db.one<{ id: string; organization_id: string; status: string }>(
        'SELECT k.id, k.organization_id, o.status FROM api_keys k JOIN organizations o ON o.id = k.organization_id WHERE k.key_hash = $1 AND k.revoked_at IS NULL',
        [sha256Hex(token)],
      );
      if (!key || key.status !== 'approved')
        throw reply
          .code(401)
          .send({ error: { code: 'unauthorized', message: 'This API key is not valid.' } });
      const input = verificationBatchSchema.parse(req.body ?? {});
      const serials = [...new Set(input.serials)];
      await db.query('UPDATE api_keys SET last_used_at = now() WHERE id = $1', [key.id]);
      const rows = await db.many<{
        serial: string;
        kind: VerificationResultDto['kind'];
        payload: Record<string, unknown>;
        issued_at: Date;
        expires_at: Date | null;
        revoked_at: Date | null;
      }>(
        'SELECT serial, kind, payload, issued_at, expires_at, revoked_at FROM certificates WHERE serial = ANY($1::text[])',
        [serials],
      );
      const revoked = await db.many<{ serial: string }>(
        'SELECT serial FROM revoked_credentials WHERE serial = ANY($1::text[])',
        [serials],
      );
      const revokedSet = new Set(revoked.map((row) => row.serial));
      const bySerial = new Map(rows.map((row) => [row.serial, row]));
      const items: VerificationResultDto[] = serials.map((serial) => {
        const row = bySerial.get(serial);
        if (!row)
          return {
            serial,
            status: revokedSet.has(serial) ? 'revoked' : 'not_found',
            valid: false,
            kind: null,
            title: null,
            issuedAt: null,
            expiresAt: null,
          };
        const expired = Boolean(row.expires_at && row.expires_at.getTime() < Date.now());
        const status = row.revoked_at || revokedSet.has(serial) ? 'revoked' : expired ? 'expired' : 'valid';
        return {
          serial,
          status,
          valid: status === 'valid',
          kind: row.kind,
          title: String(row.payload.title ?? ''),
          issuedAt: isoRequired(row.issued_at),
          expiresAt: iso(row.expires_at),
        };
      });
      await audit(db, {
        actorId: null,
        action: 'verification.batch',
        entityType: 'organization',
        entityId: key.organization_id,
        data: { count: items.length, ipHash: req.clientIpHash },
      });
      return { items };
    },
  );
}

async function uniqueRoleSlug(ctx: AppContext, base: string): Promise<string> {
  const clean =
    base
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'internship-role';
  for (let suffix = 0; suffix < 50; suffix += 1) {
    const candidate = suffix === 0 ? clean : `${clean.slice(0, 55)}-${suffix + 1}`;
    if (!(await ctx.db.one('SELECT 1 FROM internship_roles WHERE slug = $1', [candidate]))) return candidate;
  }
  throw conflict('Could not generate a unique role address.');
}

function formatStipend(cents: number, currency: string): string {
  if (!cents) return 'Discussed during interview';
  return `${new Intl.NumberFormat('en', { style: 'currency', currency }).format(cents / 100)} monthly stipend`;
}

/* ------------------------------------------------------------------ admin partner operations */

export async function adminPartnerRoutes(app: FastifyInstance): Promise<void> {
  const { db, config } = app.ctx;

  app.get('/organizations', async (req): Promise<PageDto<AdminOrganizationDto>> => {
    await requireAdmin(req);
    const query = queryOf(req.query);
    const { page, pageSize } = pagination.parse(query);
    const filters: string[] = [];
    const params: unknown[] = [];
    if (query.status && ['pending', 'approved', 'suspended'].includes(query.status)) {
      params.push(query.status);
      filters.push(`o.status = $${params.length}`);
    }
    if (query.kind && ['employer', 'sponsor', 'corporate'].includes(query.kind)) {
      params.push(query.kind);
      filters.push(`o.kind = $${params.length}`);
    }
    if (query.q) {
      params.push(`%${escapeLike(query.q.trim())}%`);
      filters.push(`(o.name ILIKE $${params.length} OR o.contact_email ILIKE $${params.length})`);
    }
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const total = await db.count(`SELECT count(*) FROM organizations o ${where}`, params);
    const rows = await db.many<OrganizationRow & { open_roles: string; open_apps: string }>(
      `SELECT o.*, (SELECT count(*) FROM internship_roles r WHERE r.organization_id = o.id AND r.status = 'open')::text AS open_roles,
              (SELECT count(*) FROM internship_applications a WHERE a.organization_id = o.id AND a.status IN ('new','reviewing','shortlisted','offered','accepted'))::text AS open_apps
       FROM organizations o ${where} ORDER BY (o.status = 'pending') DESC, o.created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, (page - 1) * pageSize],
    );
    return {
      total,
      page,
      pageSize,
      items: rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        name: row.name,
        kind: row.kind,
        status: row.status,
        plan: row.plan,
        role: 'owner',
        openRoles: Number(row.open_roles),
        openApplications: Number(row.open_apps),
        contactEmail: row.contact_email,
        country: row.country,
        createdAt: isoRequired(row.created_at),
        notes: row.notes,
      })),
    };
  });

  app.post('/organizations', async (req, reply) => {
    const admin = await requireAdmin(req);
    const input = adminOrganizationCreateSchema.parse(req.body ?? {});
    const org = await createPartnerOrganization(app.ctx, input, null);
    if (input.ownerEmail) {
      const result = await inviteUserToOrganization(app.ctx, org, input.ownerEmail, 'admin');
      const ownerId: string | null = result.userId;
      await db.query('UPDATE organizations SET owner_user_id = $2, updated_at = now() WHERE id = $1', [
        org.id,
        ownerId,
      ]);
      await db.query(
        "UPDATE organization_members SET role = 'owner' WHERE organization_id = $1 AND user_id = $2",
        [org.id, ownerId],
      );
    }
    await auditFromRequest(db, req, 'admin.partner_created', 'organization', org.id, {
      kind: org.kind,
      actor: admin.id,
    });
    reply.code(201);
    return { id: org.id, slug: org.slug };
  });

  app.patch('/organizations/:id', async (req) => {
    await requireAdmin(req);
    const { id } = req.params as { id: string };
    const input = organizationStatusSchema.parse(req.body ?? {});
    const org = await db.one<OrganizationRow>('SELECT * FROM organizations WHERE id = $1', [id]);
    if (!org) throw notFound('Partner not found.');
    const updated = await db.one<OrganizationRow>(
      `UPDATE organizations SET status = $2, plan = COALESCE($3, plan), notes = COALESCE($4, notes),
         approved_at = CASE WHEN $2 = 'approved' THEN COALESCE(approved_at, now()) ELSE approved_at END, updated_at = now() WHERE id = $1 RETURNING *`,
      [id, input.status, input.plan ?? null, input.notes ?? null],
    );
    if (input.status === 'approved' && org.status !== 'approved') {
      recordEvent(db, EVENTS.orgApproved, { metadata: { organizationKind: org.kind } });
      const owner = org.owner_user_id
        ? await db.one<{ name: string; email: string }>('SELECT name, email FROM users WHERE id = $1', [
            org.owner_user_id,
          ])
        : null;
      if (owner) await sendPartnerApprovedEmail(app.ctx, owner, org.name, org.slug);
    }
    if (input.status === 'suspended')
      await db.query(
        "UPDATE internship_roles SET status = 'closed', updated_at = now() WHERE organization_id = $1 AND status = 'open'",
        [id],
      );
    await auditFromRequest(db, req, 'admin.partner_status', 'organization', id, { status: input.status });
    return { ok: true, status: updated!.status };
  });

  app.patch('/internship-roles/:id', async (req) => {
    await requireAdmin(req);
    const { id } = req.params as { id: string };
    const input = adminInternshipRoleSchema.parse(req.body ?? {});
    const role = await db.one<{ id: string; organization_id: string | null }>(
      'SELECT id, organization_id FROM internship_roles WHERE id = $1',
      [id],
    );
    if (!role) throw notFound('Role not found.');
    if (input.organizationId) {
      const org = await db.one<{ status: string }>('SELECT status FROM organizations WHERE id = $1', [
        input.organizationId,
      ]);
      if (!org) throw notFound('Partner not found.');
      if (input.status === 'open' && org.status !== 'approved')
        throw badRequest('Approve the partner organisation before publishing its role.');
    }
    await db.query(
      `UPDATE internship_roles SET status = COALESCE($2, status), organization_id = CASE WHEN $3::boolean THEN $4::uuid ELSE organization_id END,
         funding_type = COALESCE($5, funding_type), stipend_cents = COALESCE($6, stipend_cents), positions = COALESCE($7, positions),
         fee_cents = COALESCE($8, fee_cents), mentor_name = COALESCE($9, mentor_name), updated_at = now() WHERE id = $1`,
      [
        id,
        input.status ?? null,
        input.organizationId !== undefined,
        input.organizationId ?? null,
        input.fundingType ?? null,
        input.stipendCents ?? null,
        input.positions ?? null,
        input.feeCents ?? null,
        input.mentorName ?? null,
      ],
    );
    await auditFromRequest(db, req, 'admin.internship_role_updated', 'internship_role', id, {
      status: input.status,
    });
    return { ok: true };
  });

  app.get('/placements', async (req) => {
    await requireAdmin(req);
    const rows = await db.many<PlacementRow>(`${PLACEMENT_SELECT} ORDER BY pl.created_at DESC LIMIT 200`);
    return rows.map(placementDto);
  });

  app.post('/placements', async (req, reply) => {
    const admin = await requireAdmin(req);
    const input = placementCreateSchema.parse(req.body ?? {});
    const application = await db.one<{
      id: string;
      user_id: string | null;
      role_id: string;
      organization_id: string | null;
      status: string;
      fee_cents: number;
    }>(
      `SELECT a.id, a.user_id, a.role_id, a.organization_id, a.status, r.fee_cents FROM internship_applications a JOIN internship_roles r ON r.id = a.role_id WHERE a.id = $1`,
      [input.applicationId],
    );
    if (!application) throw notFound('Application not found.');
    if (['completed', 'rejected', 'declined', 'withdrawn'].includes(application.status))
      throw badRequest('This application is closed.');
    const org = application.organization_id
      ? await db.one<OrganizationRow>('SELECT * FROM organizations WHERE id = $1', [
          application.organization_id,
        ])
      : null;
    if (org && org.status !== 'approved') throw badRequest('The partner organisation is not approved.');
    const fee =
      input.feeCents ??
      (application.fee_cents ||
        (org?.kind === 'employer' && config.employer.feesEnabled ? config.employer.placementFeeCents : 0));
    const placement = await db.one<{ id: string }>(
      `INSERT INTO internship_placements (application_id, role_id, organization_id, user_id, starts_on, ends_on, mentor_name, fee_cents)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (application_id) DO UPDATE SET starts_on = EXCLUDED.starts_on, ends_on = EXCLUDED.ends_on, mentor_name = EXCLUDED.mentor_name, fee_cents = EXCLUDED.fee_cents RETURNING id`,
      [
        application.id,
        application.role_id,
        application.organization_id,
        application.user_id,
        input.startsOn ?? null,
        input.endsOn ?? null,
        input.mentorName,
        fee,
      ],
    );
    await db.query(
      "UPDATE internship_applications SET status = 'hired', decided_at = now(), shared_with_org_at = COALESCE(shared_with_org_at, now()), updated_at = now() WHERE id = $1",
      [application.id],
    );
    recordEvent(db, EVENTS.placementCreated, { metadata: { amountCents: fee } });
    await auditFromRequest(db, req, 'internship.hired', 'internship_placement', placement!.id, {
      applicationId: application.id,
      feeCents: fee,
      admin: admin.id,
    });
    reply.code(201);
    return { id: placement!.id, feeCents: fee };
  });

  app.post('/placements/:id/complete', async (req) => {
    await requireAdmin(req);
    const { id } = req.params as { id: string };
    const input = placementCompleteSchema.parse(req.body ?? {});
    const placement = await db.one<{
      id: string;
      application_id: string;
      user_id: string | null;
      status: string;
    }>('SELECT id, application_id, user_id, status FROM internship_placements WHERE id = $1', [id]);
    if (!placement) throw notFound('Placement not found.');
    if (placement.status === 'completed') throw badRequest('This placement is already completed.');
    await db.query(
      "UPDATE internship_placements SET status = 'completed', hours = $2, mentor_name = $3, ends_on = COALESCE($4, CURRENT_DATE), completed_at = now() WHERE id = $1",
      [id, input.hours, input.mentorName, input.endsOn ?? null],
    );
    await db.query(
      "UPDATE internship_applications SET status = 'completed', updated_at = now() WHERE id = $1",
      [placement.application_id],
    );
    let certificateSerial: string | null = null;
    if (input.issueCredential && placement.user_id) {
      const cert = await issueInternshipCertificate(app.ctx, id);
      certificateSerial = cert.serial;
      await db.query('UPDATE internship_placements SET certificate_serial = $2 WHERE id = $1', [
        id,
        cert.serial,
      ]);
    }
    recordEvent(db, EVENTS.placementCompleted, {});
    await auditFromRequest(db, req, 'internship.completed', 'internship_placement', id, {
      hours: input.hours,
      credential: Boolean(certificateSerial),
    });
    return { ok: true, certificateSerial };
  });

  app.post('/placements/:id/terminate', async (req) => {
    await requireAdmin(req);
    const { id } = req.params as { id: string };
    const placement = await db.one<{ application_id: string }>(
      'SELECT application_id FROM internship_placements WHERE id = $1',
      [id],
    );
    if (!placement) throw notFound('Placement not found.');
    await db.query(
      "UPDATE internship_placements SET status = 'terminated', completed_at = now() WHERE id = $1",
      [id],
    );
    await auditFromRequest(db, req, 'internship.terminated', 'internship_placement', id);
    return { ok: true };
  });

  app.get('/invoices', async (req) => {
    await requireAdmin(req);
    const rows = await db.many<Parameters<typeof invoiceDto>[0]>(
      'SELECT * FROM b2b_invoices ORDER BY created_at DESC LIMIT 200',
    );
    return rows.map(invoiceDto);
  });

  app.post('/organizations/:id/invoices', async (req, reply) => {
    await requireAdmin(req);
    const { id } = req.params as { id: string };
    const input = invoiceCreateSchema.parse(req.body ?? {});
    const org = await db.one<OrganizationRow>('SELECT * FROM organizations WHERE id = $1', [id]);
    if (!org) throw notFound('Partner not found.');
    if (input.amountCents < 0) throw badRequest('Amount must be positive.');
    const due = new Date(Date.now() + input.dueInDays * 86_400_000);
    let invoice = await db.one<Parameters<typeof invoiceDto>[0]>(
      "INSERT INTO b2b_invoices (organization_id, placement_id, description, amount_cents, status, due_date) VALUES ($1,$2,$3,$4,'draft',$5) RETURNING *",
      [
        org.id,
        input.placementId ?? null,
        input.description,
        input.amountCents,
        due.toISOString().slice(0, 10),
      ],
    );
    if (config.stripe.enabled && app.ctx.stripe) {
      try {
        const stripe = app.ctx.stripe;
        let customerId = org.stripe_customer_id;
        if (!customerId) {
          const customer = await stripe.customers.create({
            name: org.name,
            email: org.contact_email,
            metadata: { organizationId: org.id },
          });
          customerId = customer.id;
          await db.query('UPDATE organizations SET stripe_customer_id = $2 WHERE id = $1', [
            org.id,
            customerId,
          ]);
        }
        const inv = await stripe.invoices.create({
          customer: customerId,
          collection_method: 'send_invoice',
          days_until_due: input.dueInDays,
          auto_advance: true,
          description: input.description,
          metadata: { invoiceId: invoice!.id, organizationId: org.id },
        });
        await stripe.invoiceItems.create({
          customer: customerId,
          invoice: inv.id,
          amount: input.amountCents,
          currency: 'usd',
          description: input.description,
        });
        const finalized = await stripe.invoices.finalizeInvoice(inv.id);
        invoice = await db.one<Parameters<typeof invoiceDto>[0]>(
          "UPDATE b2b_invoices SET status = 'open', stripe_invoice_id = $2, hosted_url = $3 WHERE id = $1 RETURNING *",
          [invoice!.id, finalized.id, finalized.hosted_invoice_url ?? null],
        );
      } catch (error) {
        await db.query("UPDATE b2b_invoices SET status = 'draft' WHERE id = $1", [invoice!.id]);
        req.log.warn({ err: error }, 'Stripe invoice creation failed; invoice kept as draft');
        reply.code(201);
        return {
          ...invoiceDto(invoice!),
          warning:
            'Invoice saved as a draft. Stripe could not send it; check Stripe settings or send it manually.',
        };
      }
    } else {
      invoice = await db.one<Parameters<typeof invoiceDto>[0]>(
        "UPDATE b2b_invoices SET status = 'open' WHERE id = $1 RETURNING *",
        [invoice!.id],
      );
    }
    if (input.placementId)
      await db.query('UPDATE internship_placements SET fee_invoice_id = $2 WHERE id = $1', [
        input.placementId,
        invoice!.id,
      ]);
    await auditFromRequest(db, req, 'admin.invoice_created', 'b2b_invoice', invoice!.id, {
      organizationId: org.id,
      amountCents: input.amountCents,
    });
    reply.code(201);
    return invoiceDto(invoice!);
  });

  app.post('/invoices/:id/mark-paid', async (req) => {
    await requireAdmin(req);
    const { id } = req.params as { id: string };
    const invoice = await db.one<Parameters<typeof invoiceDto>[0] & { placement_id: string | null }>(
      'SELECT * FROM b2b_invoices WHERE id = $1',
      [id],
    );
    if (!invoice) throw notFound('Invoice not found.');
    if (invoice.status === 'paid') return invoiceDto(invoice);
    const updated = await db.one<Parameters<typeof invoiceDto>[0]>(
      "UPDATE b2b_invoices SET status = 'paid', paid_at = now() WHERE id = $1 RETURNING *",
      [id],
    );
    if (invoice.placement_id)
      await db.query('UPDATE internship_placements SET fee_paid_at = now() WHERE id = $1', [
        invoice.placement_id,
      ]);
    await auditFromRequest(db, req, 'admin.invoice_paid', 'b2b_invoice', id);
    return invoiceDto(updated!);
  });

  app.post('/invoices/:id/void', async (req) => {
    await requireAdmin(req);
    const { id } = req.params as { id: string };
    const invoice = await db.one<{ id: string; status: string }>(
      'SELECT id, status FROM b2b_invoices WHERE id = $1',
      [id],
    );
    if (!invoice) throw notFound('Invoice not found.');
    if (invoice.status === 'paid') throw badRequest('Paid invoices cannot be voided.');
    await db.query("UPDATE b2b_invoices SET status = 'void' WHERE id = $1", [id]);
    await auditFromRequest(db, req, 'admin.invoice_voided', 'b2b_invoice', id);
    return { ok: true };
  });

  app.post('/organizations/:id/api-keys', async (req, reply) => {
    const admin = await requireAdmin(req);
    const { id } = req.params as { id: string };
    const input = apiKeyCreateSchema.parse(req.body ?? {});
    const org = await db.one<OrganizationRow>('SELECT * FROM organizations WHERE id = $1', [id]);
    if (!org) throw notFound('Partner not found.');
    const result = await createApiKey(app.ctx, org.id, input.name, admin.id);
    await auditFromRequest(db, req, 'admin.partner_api_key_created', 'organization', org.id, {
      keyId: result.dto.id,
    });
    reply.code(201);
    return result;
  });
}
