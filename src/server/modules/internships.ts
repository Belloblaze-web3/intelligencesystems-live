import type { FastifyInstance } from 'fastify';
import { applySchema } from '../../shared/api';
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
      const role = await db.one<{ id: string; title: string; status: string }>(
        'SELECT id, title, status FROM internship_roles WHERE slug = $1',
        [slug],
      );
      if (!role || role.status !== 'open') throw notFound('This internship is not accepting applications.');
      const row = await db.one<{ id: string; submitted_at: Date }>(
        `INSERT INTO internship_applications (role_id, user_id, name, email, phone, portfolio_url, linkedin_url, message, ip_hash)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, submitted_at`,
        [
          role.id,
          req.user?.id ?? null,
          input.name,
          input.email,
          input.phone ?? '',
          input.portfolioUrl ?? '',
          input.linkedinUrl ?? '',
          input.message,
          req.clientIpHash,
        ],
      );
      const id = row!.id;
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
