import type { FastifyInstance } from 'fastify';
import { applySchema } from '../../shared/api';
import { LEGAL_VERSIONS } from '../../shared/constants';
import { EVENTS, recordEvent } from '../lib/analytics';
import { audit } from '../audit';
import { notFound } from '../lib/errors';
import { sendApplicationNotification, sendApplicationReceived } from '../notify';

export async function internshipRoutes(app: FastifyInstance): Promise<void> {
  const { db } = app.ctx;

  app.post(
    '/internships/:slug/apply',
    { config: { rateLimit: { max: 5, timeWindow: 60 * 60 * 1000 } } },
    async (req, reply) => {
      const input = applySchema.parse(req.body ?? {});
      if (input.website) {
        reply.code(201);
        return { id: 'ok' }; // honeypot: silently accept bots without storing data
      }
      const { slug } = req.params as { slug: string };
      const role = await db.one<{
        id: string;
        title: string;
        status: string;
        organization_id: string | null;
      }>('SELECT id, title, status, organization_id FROM internship_roles WHERE slug = $1', [slug]);
      if (!role || role.status !== 'open') throw notFound('This internship is not accepting applications.');
      const row = await db.one<{ id: string; submitted_at: Date }>(
        `INSERT INTO internship_applications (role_id, organization_id, user_id, name, email, phone, portfolio_url, linkedin_url, message, ip_hash, shared_with_org_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id, submitted_at`,
        [
          role.id,
          role.organization_id,
          req.user?.id ?? null,
          input.name,
          input.email,
          input.phone ?? '',
          input.portfolioUrl ?? '',
          input.linkedinUrl ?? '',
          input.message,
          req.clientIpHash,
          input.shareWithEmployer && role.organization_id ? new Date() : null,
        ],
      );
      const id = row!.id;
      if (input.shareWithEmployer && req.user) {
        await db.query(
          'INSERT INTO consents (user_id, kind, version, granted, ip_hash) VALUES ($1,$2,$3,true,$4) ON CONFLICT DO NOTHING',
          [req.user.id, 'recruitment_share', LEGAL_VERSIONS.privacy, req.clientIpHash],
        );
      }
      recordEvent(db, EVENTS.internshipApplied, {
        userId: req.user?.id ?? null,
        metadata: { programSlug: slug, status: role.organization_id ? 'partner_role' : 'academy_role' },
      });
      await sendApplicationNotification(app.ctx, {
        id,
        role: role.title,
        name: input.name,
        email: input.email,
        phone: input.phone ?? '',
        portfolio: input.portfolioUrl ?? '',
        linkedin: input.linkedinUrl ?? '',
        message: input.message,
      });
      await sendApplicationReceived(app.ctx, { name: input.name, email: input.email }, role.title);
      await audit(db, {
        actorId: req.user?.id ?? null,
        action: 'internship.applied',
        entityType: 'application',
        entityId: id,
        ipHash: req.clientIpHash,
        data: { role: role.title },
      });
      reply.code(201);
      return { id, submittedAt: row!.submitted_at.toISOString() };
    },
  );
}
