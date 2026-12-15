import type { FastifyInstance } from 'fastify';
import Stripe from 'stripe';
import { checkoutRequestSchema, checkoutSchema } from '../../shared/api';
import { auditFromRequest } from '../audit';
import { badRequest, conflict, forbidden, notFound, serviceUnavailable } from '../lib/errors';
import { requireVerified } from '../security/sessions';
import { EVENTS, recordEvent } from '../lib/analytics';
import {
  startCohortCheckout,
  createProgramCheckout,
  createProCheckout,
  handleStripeEvent,
  paymentsAvailable,
  type ProgramForCheckout,
} from './commerce';
import { activeSubscription } from './entitlements';

type CheckoutInput =
  | { kind: 'program'; programSlug: string; coupon?: string }
  | { kind: 'pro'; plan: 'pro_monthly' | 'pro_annual' }
  | { kind: 'cohort'; cohortSlug: string; coupon?: string };

export async function paymentsRoutes(app: FastifyInstance): Promise<void> {
  const { db, config } = app.ctx;

  app.post('/checkout', { config: { rateLimit: { max: 20, timeWindow: 60_000 } } }, async (req) => {
    const user = await requireVerified(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    // Backwards compatible: older clients send `{ programSlug }` without `kind`.
    const input: CheckoutInput = (
      body.kind ? checkoutRequestSchema.parse(body) : { kind: 'program', ...checkoutSchema.parse(body) }
    ) as CheckoutInput;
    if (!paymentsAvailable(app.ctx)) throw serviceUnavailable('Payments are not configured yet.');

    if (input.kind === 'pro') {
      if (await activeSubscription(app.ctx, user.id))
        throw conflict('You already have an active Pro plan. Manage it from your account.');
      const { url, id } = await createProCheckout(app.ctx, user, input.plan);
      recordEvent(db, EVENTS.checkoutStarted, { userId: user.id, metadata: { plan: input.plan } });
      await auditFromRequest(db, req, 'billing.checkout_created', 'user', user.id, {
        plan: input.plan,
        sessionId: id,
      });
      return { url };
    }

    if (input.kind === 'cohort') return startCohortCheckout(app.ctx, user, input.cohortSlug, input.coupon);

    const program = await db.one<ProgramForCheckout>(
      "SELECT id, slug, title, price_cents, currency, status FROM programs WHERE slug = $1 AND status = 'published'",
      [input.programSlug],
    );
    if (!program) throw notFound('Program not found.');
    if (program.price_cents <= 0)
      throw badRequest('This program is free. Enrol directly instead of checking out.');
    const enrolled = await db.one(
      "SELECT 1 FROM enrollments WHERE user_id = $1 AND program_id = $2 AND status <> 'revoked'",
      [user.id, program.id],
    );
    if (enrolled) throw forbidden('You are already enrolled in this program.');
    const { url, id } = await createProgramCheckout(app.ctx, user, program, { coupon: input.coupon });
    await db.query(
      `INSERT INTO orders (user_id, program_id, kind, description, provider_session_id, amount_cents, currency, status)
       VALUES ($1,$2,'program',$3,$4,$5,$6,'pending') ON CONFLICT (provider_session_id) DO NOTHING`,
      [user.id, program.id, program.title, id, program.price_cents, program.currency],
    );
    recordEvent(db, EVENTS.checkoutStarted, {
      userId: user.id,
      metadata: { programSlug: program.slug, amountCents: program.price_cents },
    });
    await auditFromRequest(db, req, 'payment.checkout_created', 'program', program.id, { sessionId: id });
    return { url };
  });

  app.get('/me/orders', async (req) => {
    const user = await requireVerified(req);
    const rows = await db.many<{
      id: string;
      program_slug: string | null;
      program_title: string | null;
      description: string;
      kind: 'program' | 'cohort';
      amount_cents: number;
      refunded_cents: number;
      currency: string;
      status: string;
      created_at: Date;
      paid_at: Date | null;
    }>(
      `SELECT o.id, p.slug AS program_slug, p.title AS program_title, o.description, o.kind, o.amount_cents, o.refunded_cents, o.currency, o.status, o.created_at, o.paid_at
       FROM orders o LEFT JOIN programs p ON p.id = o.program_id WHERE o.user_id = $1 ORDER BY o.created_at DESC LIMIT 100`,
      [user.id],
    );
    return {
      items: rows.map((row) => ({
        id: row.id,
        programSlug: row.program_slug,
        programTitle: row.program_title ?? row.description,
        description: row.description,
        kind: row.kind,
        amountCents: row.amount_cents,
        refundedCents: row.refunded_cents,
        currency: row.currency,
        status: row.status,
        createdAt: row.created_at.toISOString(),
        paidAt: row.paid_at ? row.paid_at.toISOString() : null,
      })),
    };
  });

  // Raw body is required to verify the Stripe signature; the parser is scoped to this plugin.
  await app.register(
    async (scope) => {
      scope.addContentTypeParser(
        'application/json',
        { parseAs: 'buffer', bodyLimit: 1_048_576 },
        (_req, body, done) => done(null, body),
      );
      scope.post('/stripe/webhook', async (req, reply) => {
        if (!config.stripe.webhookSecret || !app.ctx.stripe)
          return reply.code(503).send({ error: 'Webhook not configured.' });
        const signature = req.headers['stripe-signature'];
        if (!signature || typeof signature !== 'string')
          return reply.code(400).send({ error: 'Missing signature.' });
        let event: Stripe.Event;
        try {
          event = app.ctx.stripe.webhooks.constructEvent(
            req.body as Buffer,
            signature,
            config.stripe.webhookSecret,
          );
        } catch (error) {
          req.log.warn({ err: error }, 'Rejected Stripe webhook with invalid signature');
          return reply.code(400).send({ error: 'Invalid signature.' });
        }
        // Idempotent: a delivered event is processed once. Failed events are retried on Stripe's next attempt.
        const existing = await db.one<{ processed_at: Date | null }>(
          'SELECT processed_at FROM stripe_events WHERE id = $1',
          [event.id],
        );
        if (existing?.processed_at) return { received: true, duplicate: true };
        if (!existing) {
          await db.query(
            'INSERT INTO stripe_events (id, type, payload) VALUES ($1,$2,$3) ON CONFLICT (id) DO NOTHING',
            [event.id, event.type, JSON.stringify(event)],
          );
        }
        try {
          await handleStripeEvent(app.ctx, event);
          await db.query('UPDATE stripe_events SET processed_at = now(), error = NULL WHERE id = $1', [
            event.id,
          ]);
          return { received: true };
        } catch (error) {
          await db.query('UPDATE stripe_events SET error = $2 WHERE id = $1', [
            event.id,
            String((error as Error).message).slice(0, 500),
          ]);
          req.log.error({ err: error }, 'Stripe webhook handling failed');
          return reply.code(500).send({ error: 'Webhook handling failed.' });
        }
      });
    },
    { prefix: '/webhooks' },
  );
}
