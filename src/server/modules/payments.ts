import type { FastifyInstance } from 'fastify';
import Stripe from 'stripe';
import { checkoutSchema } from '../../shared/api';
import { audit } from '../audit';
import { badRequest, forbidden, notFound, serviceUnavailable } from '../lib/errors';
import { iso } from '../mappers';
import { requireVerified } from '../security/sessions';

interface ProgramForCheckout {
  id: string;
  slug: string;
  title: string;
  price_cents: number;
  currency: string;
  status: string;
}

/** Creates a Stripe Checkout session for a paid program. Exposed for tests (inject a stub Stripe client). */
export async function createCheckoutSession(
  app: FastifyInstance,
  userId: string,
  program: ProgramForCheckout,
): Promise<{ url: string; id: string }> {
  const stripe = app.ctx.stripe;
  if (!stripe) throw serviceUnavailable('Payments are not configured yet.');
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    client_reference_id: userId,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: program.currency.toLowerCase(),
          unit_amount: program.price_cents,
          product_data: { name: `${program.title} — Intelligence Systems Academy` },
        },
      },
    ],
    success_url: `${app.ctx.config.appOrigin}/programs/${program.slug}?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${app.ctx.config.appOrigin}/programs/${program.slug}?checkout=cancelled`,
    metadata: { userId, programId: program.id, programSlug: program.slug },
  });
  if (!session.url) throw serviceUnavailable('Stripe did not return a checkout URL.');
  return { url: session.url, id: session.id };
}

export async function paymentsRoutes(app: FastifyInstance): Promise<void> {
  const { db, config } = app.ctx;

  app.post('/checkout', async (req) => {
    const user = await requireVerified(req);
    const input = checkoutSchema.parse(req.body ?? {});
    const program = await db.one<ProgramForCheckout>(
      "SELECT id, slug, title, price_cents, currency, status FROM programs WHERE slug = $1 AND status = 'published'",
      [input.programSlug],
    );
    if (!program) throw notFound('Program not found.');
    if (program.price_cents <= 0)
      throw badRequest('This program is free. Enrol directly instead of checking out.');
    if (!config.stripe.enabled) throw serviceUnavailable('Payments are not configured yet.');
    const enrolled = await db.one(
      "SELECT 1 FROM enrollments WHERE user_id = $1 AND program_id = $2 AND status <> 'revoked'",
      [user.id, program.id],
    );
    if (enrolled) throw forbidden('You are already enrolled in this program.');
    const { url, id: sessionId } = await createCheckoutSession(app, user.id, program);
    await db.query(
      `INSERT INTO orders (user_id, program_id, provider_session_id, amount_cents, currency, status) VALUES ($1,$2,$3,$4,$5,'pending') ON CONFLICT (provider_session_id) DO NOTHING`,
      [user.id, program.id, sessionId, program.price_cents, program.currency],
    );
    await audit(db, {
      actorId: user.id,
      action: 'payment.checkout_created',
      entityType: 'program',
      entityId: program.id,
      ipHash: req.clientIpHash,
    });
    return { url };
  });

  app.get('/me/orders', async (req) => {
    const user = await requireVerified(req);
    const rows = await db.many<{
      id: string;
      program_slug: string;
      program_title: string;
      amount_cents: number;
      currency: string;
      status: string;
      created_at: Date;
      paid_at: Date | null;
    }>(
      'SELECT o.id, p.slug AS program_slug, p.title AS program_title, o.amount_cents, o.currency, o.status, o.created_at, o.paid_at FROM orders o JOIN programs p ON p.id = o.program_id WHERE o.user_id = $1 ORDER BY o.created_at DESC',
      [user.id],
    );
    return {
      items: rows.map((row) => ({
        id: row.id,
        programSlug: row.program_slug,
        programTitle: row.program_title,
        amountCents: row.amount_cents,
        currency: row.currency,
        status: row.status,
        createdAt: row.created_at.toISOString(),
        paidAt: iso(row.paid_at),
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
        const fresh = await db.query(
          'INSERT INTO stripe_events (id, type, payload) VALUES ($1,$2,$3) ON CONFLICT (id) DO NOTHING RETURNING id',
          [event.id, event.type, JSON.stringify(event)],
        );
        if (!fresh.rowCount) return { received: true, duplicate: true };
        try {
          if (event.type === 'checkout.session.completed') {
            const session = event.data.object as Stripe.Checkout.Session;
            const userId = session.metadata?.userId;
            const programId = session.metadata?.programId;
            if (userId && programId) {
              await db.withTx(async (client) => {
                const paid = await client.query(
                  "UPDATE orders SET status = 'paid', paid_at = now(), provider_payment_intent = $2 WHERE provider_session_id = $1 AND status <> 'paid' RETURNING id, user_id, program_id",
                  [
                    session.id,
                    typeof session.payment_intent === 'string'
                      ? session.payment_intent
                      : (session.payment_intent?.id ?? null),
                  ],
                );
                if (!paid.rowCount) {
                  await client.query(
                    "INSERT INTO orders (user_id, program_id, provider_session_id, amount_cents, currency, status, paid_at) VALUES ($1,$2,$3,$4,$5,'paid', now()) ON CONFLICT (provider_session_id) DO NOTHING",
                    [
                      userId,
                      programId,
                      session.id,
                      session.amount_total ?? 0,
                      (session.currency ?? 'usd').toUpperCase(),
                    ],
                  );
                }
                await client.query(
                  "INSERT INTO enrollments (user_id, program_id, source) VALUES ($1,$2,'purchase') ON CONFLICT (user_id, program_id) DO UPDATE SET status = CASE WHEN enrollments.status = 'revoked' THEN 'active' ELSE enrollments.status END",
                  [userId, programId],
                );
              });
              await audit(db, {
                actorId: null,
                action: 'payment.completed',
                entityType: 'program',
                entityId: programId,
                data: { userId },
              });
            }
          } else if (event.type === 'checkout.session.expired') {
            const session = event.data.object as Stripe.Checkout.Session;
            await db.query(
              "UPDATE orders SET status = 'cancelled' WHERE provider_session_id = $1 AND status = 'pending'",
              [session.id],
            );
          }
          await db.query('UPDATE stripe_events SET processed_at = now() WHERE id = $1', [event.id]);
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
