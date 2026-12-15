import Stripe from 'stripe';
import type { AppContext } from '../types';
import type { UserRow } from '../types';
import type { ProPlanCode } from '../../shared/pricing';
import { PRO_PLANS } from '../../shared/pricing';
import { EVENTS, recordEvent } from '../lib/analytics';
import { audit } from '../audit';
import { badRequest, conflict, notFound, serviceUnavailable } from '../lib/errors';
import type { Database } from '../db/pool';
import { sendAdminAlert, sendRefundEmail } from '../notify';

export interface ProgramForCheckout {
  id: string;
  slug: string;
  title: string;
  price_cents: number;
  currency: string;
  status: string;
}

export interface CohortForCheckout {
  id: string;
  slug: string;
  title: string;
  price_cents: number;
  currency: string;
  status: string;
}

function requireStripe(ctx: AppContext): Stripe {
  if (!ctx.stripe || !ctx.config.stripe.enabled)
    throw serviceUnavailable('Payments are not configured yet. Please try again later.');
  return ctx.stripe;
}

export function paymentsAvailable(ctx: Pick<AppContext, 'config' | 'stripe'>): boolean {
  return Boolean(ctx.config.stripe.enabled && ctx.stripe);
}

/* ------------------------------------------------------------------ customers */

export async function ensureStripeCustomer(
  ctx: AppContext,
  user: Pick<UserRow, 'id' | 'email' | 'name'>,
): Promise<string> {
  const stripe = requireStripe(ctx);
  const existing = await ctx.db.one<{ stripe_customer_id: string }>(
    'SELECT stripe_customer_id FROM billing_customers WHERE user_id = $1',
    [user.id],
  );
  if (existing) return existing.stripe_customer_id;
  const customer = await stripe.customers.create({
    email: user.email,
    name: user.name,
    metadata: { userId: user.id },
  });
  await ctx.db.query(
    'INSERT INTO billing_customers (user_id, stripe_customer_id) VALUES ($1,$2) ON CONFLICT (user_id) DO UPDATE SET stripe_customer_id = EXCLUDED.stripe_customer_id',
    [user.id, customer.id],
  );
  return customer.id;
}

/** Resolves a human-friendly promotion code (e.g. a PPP discount) to a Stripe discount entry. */
async function discountFor(
  ctx: AppContext,
  coupon?: string,
): Promise<Stripe.Checkout.SessionCreateParams['discounts'] | undefined> {
  if (!coupon) return undefined;
  const stripe = requireStripe(ctx);
  const list = await stripe.promotionCodes.list({
    code: coupon.trim().toUpperCase(),
    active: true,
    limit: 1,
  });
  const promo = list.data[0];
  if (!promo)
    throw badRequest('That discount code is not valid.', {
      coupon: 'This code is not valid or has expired.',
    });
  return [{ promotion_code: promo.id }];
}

function commonCheckout(ctx: AppContext, user: UserRow, customerId: string) {
  return {
    customer: customerId,
    client_reference_id: user.id,
    metadata: { userId: user.id },
    automatic_tax: { enabled: ctx.config.stripe.taxEnabled },
    ...(ctx.config.stripe.taxEnabled
      ? { customer_update: { address: 'auto' as const, name: 'auto' as const } }
      : {}),
    expires_at: Math.floor(Date.now() / 1000) + 2 * 60 * 60,
  };
}

export async function createProgramCheckout(
  ctx: AppContext,
  user: UserRow,
  program: ProgramForCheckout,
  options: { coupon?: string } = {},
): Promise<{ url: string; id: string }> {
  const stripe = requireStripe(ctx);
  const customer = await ensureStripeCustomer(ctx, user);
  const discounts = await discountFor(ctx, options.coupon);
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    ...commonCheckout(ctx, user, customer),
    ...(discounts ? { discounts } : { allow_promotion_codes: true }),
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
    success_url: `${ctx.config.appOrigin}/programs/${program.slug}?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${ctx.config.appOrigin}/programs/${program.slug}?checkout=cancelled`,
    metadata: { kind: 'program', userId: user.id, programId: program.id, programSlug: program.slug },
  });
  if (!session.url) throw serviceUnavailable('Stripe did not return a checkout URL.');
  return { url: session.url, id: session.id };
}

export async function createProCheckout(
  ctx: AppContext,
  user: UserRow,
  plan: ProPlanCode,
): Promise<{ url: string; id: string }> {
  const stripe = requireStripe(ctx);
  const customer = await ensureStripeCustomer(ctx, user);
  const definition = PRO_PLANS[plan];
  const priceId = ctx.config.stripe.priceIds[plan];
  const lineItem: Stripe.Checkout.SessionCreateParams.LineItem = priceId
    ? { quantity: 1, price: priceId }
    : {
        quantity: 1,
        price_data: {
          currency: 'usd',
          unit_amount: definition.amountCents,
          recurring: { interval: definition.interval },
          product_data: {
            name: `Intelligence Systems Academy Pro (${definition.interval === 'month' ? 'monthly' : 'annual'})`,
          },
        },
      };
  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    ...commonCheckout(ctx, user, customer),
    allow_promotion_codes: true,
    line_items: [lineItem],
    subscription_data: { metadata: { userId: user.id, plan } },
    success_url: `${ctx.config.appOrigin}/pro?checkout=success`,
    cancel_url: `${ctx.config.appOrigin}/pricing?checkout=cancelled`,
    metadata: { kind: 'pro', userId: user.id, plan },
  });
  if (!session.url) throw serviceUnavailable('Stripe did not return a checkout URL.');
  return { url: session.url, id: session.id };
}

export async function createCohortCheckout(
  ctx: AppContext,
  user: UserRow,
  cohort: CohortForCheckout,
  options: { coupon?: string } = {},
): Promise<{ url: string; id: string }> {
  const stripe = requireStripe(ctx);
  const customer = await ensureStripeCustomer(ctx, user);
  const discounts = await discountFor(ctx, options.coupon);
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    ...commonCheckout(ctx, user, customer),
    ...(discounts ? { discounts } : { allow_promotion_codes: true }),
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: cohort.currency.toLowerCase(),
          unit_amount: cohort.price_cents,
          product_data: { name: `${cohort.title} — mentor-led cohort` },
        },
      },
    ],
    success_url: `${ctx.config.appOrigin}/cohorts/${cohort.slug}?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${ctx.config.appOrigin}/cohorts/${cohort.slug}?checkout=cancelled`,
    metadata: { kind: 'cohort', userId: user.id, cohortId: cohort.id, cohortSlug: cohort.slug },
  });
  if (!session.url) throw serviceUnavailable('Stripe did not return a checkout URL.');
  return { url: session.url, id: session.id };
}

export async function createBillingPortal(
  ctx: AppContext,
  user: UserRow,
  returnPath = '/pro',
): Promise<string> {
  const stripe = requireStripe(ctx);
  const customer = await ensureStripeCustomer(ctx, user);
  const session = await stripe.billingPortal.sessions.create({
    customer,
    return_url: `${ctx.config.appOrigin}${returnPath.startsWith('/') && !returnPath.startsWith('//') ? returnPath : '/pro'}`,
    ...(ctx.config.stripe.portalConfigurationId
      ? { configuration: ctx.config.stripe.portalConfigurationId }
      : {}),
  });
  return session.url;
}

/* ------------------------------------------------------------------ enrollment helpers */

export async function grantProgramEnrollment(
  db: Database,
  userId: string,
  programId: string,
  source: 'free' | 'purchase' | 'grant' | 'admin',
): Promise<void> {
  await db.query(
    `INSERT INTO enrollments (user_id, program_id, source) VALUES ($1,$2,$3)
     ON CONFLICT (user_id, program_id) DO UPDATE SET status = CASE WHEN enrollments.status = 'revoked' THEN 'active' ELSE enrollments.status END`,
    [userId, programId, source],
  );
}

export async function grantCohortEnrollment(
  db: Database,
  input: {
    cohortId: string;
    userId: string;
    programId: string;
    source: 'purchase' | 'scholarship' | 'grant' | 'admin';
    orderId?: string | null;
  },
): Promise<void> {
  await db.query(
    `INSERT INTO cohort_enrollments (cohort_id, user_id, source, order_id) VALUES ($1,$2,$3,$4)
     ON CONFLICT (cohort_id, user_id) DO UPDATE SET status = 'active', source = EXCLUDED.source, order_id = COALESCE(cohort_enrollments.order_id, EXCLUDED.order_id)`,
    [input.cohortId, input.userId, input.source, input.orderId ?? null],
  );
  await grantProgramEnrollment(
    db,
    input.userId,
    input.programId,
    input.source === 'purchase' ? 'purchase' : input.source === 'grant' ? 'grant' : 'admin',
  );
}

/* ------------------------------------------------------------------ orders */

async function markOrderPaid(ctx: AppContext, session: Stripe.Checkout.Session): Promise<void> {
  const db = ctx.db;
  const userId = session.metadata?.userId;
  const programId = session.metadata?.programId;
  const cohortId = session.metadata?.cohortId;
  const paymentIntent =
    typeof session.payment_intent === 'string'
      ? session.payment_intent
      : (session.payment_intent?.id ?? null);
  const tax = session.total_details?.amount_tax ?? 0;
  const discount = session.total_details?.amount_discount ?? 0;
  let receipt: string | null = null;
  if (ctx.stripe && paymentIntent) {
    try {
      const intent = await ctx.stripe.paymentIntents.retrieve(paymentIntent, { expand: ['latest_charge'] });
      const charge = intent.latest_charge as Stripe.Charge | null;
      receipt = typeof charge === 'object' && charge ? (charge.receipt_url ?? null) : null;
    } catch {
      /* Receipt retrieval is best effort; Stripe still emails a receipt when enabled. */
    }
  }
  await db.query(
    `INSERT INTO orders (user_id, program_id, cohort_id, kind, description, provider_session_id, provider_payment_intent, amount_cents, currency, status, paid_at, tax_cents, discount_cents, coupon_code, receipt_url)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'paid',now(),$10,$11,$12,$13)
     ON CONFLICT (provider_session_id) DO UPDATE SET status = 'paid', paid_at = COALESCE(orders.paid_at, now()), provider_payment_intent = EXCLUDED.provider_payment_intent, amount_cents = EXCLUDED.amount_cents, tax_cents = EXCLUDED.tax_cents, discount_cents = EXCLUDED.discount_cents, receipt_url = COALESCE(EXCLUDED.receipt_url, orders.receipt_url)`,
    [
      userId,
      programId ?? null,
      cohortId ?? null,
      cohortId ? 'cohort' : 'program',
      cohortId ? 'Mentor-led cohort' : 'Program access',
      session.id,
      paymentIntent,
      session.amount_total ?? 0,
      (session.currency ?? 'usd').toUpperCase(),
      tax,
      discount,
      null,
      receipt,
    ],
  );
  if (userId && programId) await grantProgramEnrollment(db, userId, programId, 'purchase');
  if (userId && cohortId && programId) {
    const order = await db.query<{ id: string }>('SELECT id FROM orders WHERE provider_session_id = $1', [
      session.id,
    ]);
    await grantCohortEnrollment(db, {
      cohortId,
      userId,
      programId,
      source: 'purchase',
      orderId: order.rows[0]?.id ?? null,
    });
    recordEvent(ctx.db, EVENTS.cohortEnrolled, {
      userId,
      metadata: { cohortSlug: session.metadata?.cohortSlug ?? '' },
    });
  }
  if (userId && programId) {
    recordEvent(ctx.db, EVENTS.paymentCompleted, {
      userId,
      metadata: { amountCents: session.amount_total ?? 0, programSlug: session.metadata?.programSlug ?? '' },
    });
  }
}

/* ------------------------------------------------------------------ subscriptions */

export function planFromSubscription(
  ctx: AppContext,
  sub: Pick<Stripe.Subscription, 'metadata' | 'items'>,
): ProPlanCode {
  const fromMeta = sub.metadata?.plan;
  if (fromMeta === 'pro_monthly' || fromMeta === 'pro_annual') return fromMeta;

  const priceId = sub.items?.data?.[0]?.price?.id;
  if (priceId && priceId === ctx.config.stripe.priceIds.pro_annual) return 'pro_annual';
  return 'pro_monthly';
}

function subscriptionPeriodEnd(sub: Stripe.Subscription): number | null {
  const item = sub.items?.data?.[0] as { current_period_end?: number } | undefined;
  const legacy = (sub as unknown as { current_period_end?: number }).current_period_end;
  return item?.current_period_end ?? legacy ?? null;
}

export async function syncSubscription(ctx: AppContext, sub: Stripe.Subscription): Promise<string | null> {
  let userId: string | null = sub.metadata?.userId ?? null;
  const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer?.id;
  if (!userId && customerId) {
    const linked = await ctx.db.one<{ user_id: string }>(
      'SELECT user_id FROM billing_customers WHERE stripe_customer_id = $1',
      [customerId],
    );
    userId = linked?.user_id ?? null;
  }
  if (!userId) return null;
  const plan = planFromSubscription(ctx, sub);
  const periodEnd = subscriptionPeriodEnd(sub);
  await ctx.db.query(
    `INSERT INTO subscriptions (user_id, plan, status, stripe_subscription_id, stripe_price_id, current_period_end, cancel_at_period_end, canceled_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (stripe_subscription_id) DO UPDATE SET plan = EXCLUDED.plan, status = EXCLUDED.status, stripe_price_id = EXCLUDED.stripe_price_id,
       current_period_end = EXCLUDED.current_period_end, cancel_at_period_end = EXCLUDED.cancel_at_period_end,
       canceled_at = COALESCE(EXCLUDED.canceled_at, subscriptions.canceled_at), updated_at = now()`,
    [
      userId,
      plan,
      sub.status,
      sub.id,
      sub.items?.data?.[0]?.price?.id ?? null,
      periodEnd ? new Date(periodEnd * 1000) : null,
      sub.cancel_at_period_end ?? false,
      sub.status === 'canceled' ? new Date() : null,
    ],
  );
  if (sub.status === 'active' || sub.status === 'trialing') {
    recordEvent(ctx.db, EVENTS.proStarted, { userId, metadata: { plan, status: sub.status } });
  }
  return userId;
}

/* ------------------------------------------------------------------ refunds */

export interface RefundInput {
  amountCents?: number;
  reason: string;
  actorId: string | null;
}

export async function refundOrder(
  ctx: AppContext,
  orderId: string,
  input: RefundInput,
): Promise<{ id: string; amountCents: number; status: string }> {
  if (!input.reason || input.reason.trim().length < 3) throw badRequest('Give a short refund reason.');
  const reserved = await ctx.db.withTx(async (client) => {
    const result = await client.query<{
      id: string;
      user_id: string;
      amount_cents: number;
      refunded_cents: number;
      status: string;
      provider_payment_intent: string | null;
      kind: string;
    }>(
      'SELECT id, user_id, amount_cents, refunded_cents, status, provider_payment_intent, kind FROM orders WHERE id = $1 FOR UPDATE',
      [orderId],
    );
    const order = result.rows[0];
    if (!order) throw notFound('Order not found.');
    if (order.status !== 'paid' && order.status !== 'refunded')
      throw badRequest('Only paid orders can be refunded.');
    const pending = await client.query<{ total: string }>(
      "SELECT COALESCE(sum(amount_cents),0)::text AS total FROM refunds WHERE order_id = $1 AND status = 'pending'",
      [orderId],
    );
    const already = order.refunded_cents + Number(pending.rows[0]?.total ?? 0);
    const remaining = order.amount_cents - already;
    if (remaining <= 0) throw conflict('This order has already been fully refunded.');
    const amount = input.amountCents ?? remaining;
    if (amount > remaining) throw badRequest(`You can refund at most ${remaining} cents on this order.`);
    const refund = await client.query<{ id: string }>(
      "INSERT INTO refunds (order_id, amount_cents, reason, status, requested_by) VALUES ($1,$2,$3,'pending',$4) RETURNING id",
      [orderId, amount, input.reason.trim(), input.actorId],
    );
    return { refundId: refund.rows[0]!.id, amount, order };
  });

  let status = 'succeeded';
  let stripeRefundId: string | null = null;
  try {
    if (paymentsAvailable(ctx) && reserved.order.provider_payment_intent) {
      const stripe = requireStripe(ctx);
      const refund = await stripe.refunds.create(
        {
          payment_intent: reserved.order.provider_payment_intent,
          amount: reserved.amount,
          reason: 'requested_by_customer',
          metadata: { orderId, userId: reserved.order.user_id, reason: input.reason.slice(0, 200) },
        },
        { idempotencyKey: `refund-${reserved.refundId}` },
      );
      stripeRefundId = refund.id;
      status = refund.status ?? 'pending';
    }
  } catch (error) {
    await ctx.db.query("UPDATE refunds SET status = 'failed', processed_at = now() WHERE id = $1", [
      reserved.refundId,
    ]);
    await audit(ctx.db, {
      actorId: input.actorId,
      action: 'payment.refund_failed',
      entityType: 'order',
      entityId: orderId,
      data: { reason: String((error as Error).message).slice(0, 200) },
    });
    throw serviceUnavailable(
      'Stripe rejected the refund. Check the order in the Stripe dashboard and try again.',
    );
  }

  await ctx.db.query(
    "UPDATE refunds SET status = $2, stripe_refund_id = COALESCE($3, stripe_refund_id), processed_at = CASE WHEN $2 = 'succeeded' THEN now() ELSE processed_at END WHERE id = $1",
    [reserved.refundId, status, stripeRefundId],
  );
  if (status === 'succeeded' || status === 'pending') await applyOrderRefundState(ctx, orderId);
  await audit(ctx.db, {
    actorId: input.actorId,
    action: 'payment.refund',
    entityType: 'order',
    entityId: orderId,
    data: { amountCents: reserved.amount, status, reason: input.reason.slice(0, 200) },
  });
  const user = await ctx.db.one<{ name: string; email: string }>(
    'SELECT name, email FROM users WHERE id = $1',
    [reserved.order.user_id],
  );
  if (user)
    void sendRefundEmail(ctx, user, reserved.amount, await orderCurrency(ctx, orderId)).catch(
      () => undefined,
    );
  return { id: reserved.refundId, amountCents: reserved.amount, status };
}

async function orderCurrency(ctx: AppContext, orderId: string): Promise<string> {
  const row = await ctx.db.one<{ currency: string }>('SELECT currency FROM orders WHERE id = $1', [orderId]);
  return row?.currency ?? 'USD';
}

/** Recomputes the refunded total and revokes paid access when the order is fully refunded. */
export async function applyOrderRefundState(ctx: AppContext, orderId: string): Promise<void> {
  const order = await ctx.db.one<{
    id: string;
    user_id: string;
    program_id: string | null;
    cohort_id: string | null;
    amount_cents: number;
    kind: string;
  }>('SELECT id, user_id, program_id, cohort_id, amount_cents, kind FROM orders WHERE id = $1', [orderId]);
  if (!order) return;
  const total = await ctx.db.one<{ total: string }>(
    "SELECT COALESCE(sum(amount_cents),0)::text AS total FROM refunds WHERE order_id = $1 AND status IN ('succeeded','pending')",
    [orderId],
  );
  const refunded = Math.min(Number(total?.total ?? 0), order.amount_cents);
  const full = refunded >= order.amount_cents;
  await ctx.db.query(
    'UPDATE orders SET refunded_cents = $2, status = CASE WHEN $3 THEN $4 ELSE status END WHERE id = $1',
    [orderId, refunded, full, 'refunded'],
  );
  if (!full) return;
  if (order.cohort_id) {
    await ctx.db.query(
      "UPDATE cohort_enrollments SET status = 'withdrawn' WHERE cohort_id = $1 AND user_id = $2",
      [order.cohort_id, order.user_id],
    );
  }
  if (order.program_id) {
    await ctx.db.query(
      "UPDATE enrollments SET status = 'revoked' WHERE user_id = $1 AND program_id = $2 AND source = 'purchase'",
      [order.user_id, order.program_id],
    );
  }
  recordEvent(ctx.db, EVENTS.refunded, { userId: order.user_id, metadata: { kind: order.kind } });
}

/** Applies a refund created outside this app (e.g. in the Stripe dashboard). */
export async function applyStripeRefund(ctx: AppContext, refund: Stripe.Refund): Promise<void> {
  const paymentIntent =
    typeof refund.payment_intent === 'string' ? refund.payment_intent : refund.payment_intent?.id;
  let orderId = refund.metadata?.orderId ?? null;
  if (!orderId && paymentIntent) {
    const order = await ctx.db.one<{ id: string }>(
      'SELECT id FROM orders WHERE provider_payment_intent = $1 LIMIT 1',
      [paymentIntent],
    );
    orderId = order?.id ?? null;
  }
  if (!orderId) return;
  const status = refund.status ?? 'succeeded';
  await ctx.db.query(
    `INSERT INTO refunds (order_id, stripe_refund_id, amount_cents, reason, status, processed_at)
     VALUES ($1,$2,$3,$4,$5,CASE WHEN $5 IN ('succeeded','failed','canceled') THEN now() ELSE NULL END)
     ON CONFLICT (stripe_refund_id) DO UPDATE SET status = EXCLUDED.status, processed_at = EXCLUDED.processed_at`,
    [
      orderId,
      refund.id,
      refund.amount ?? 0,
      (refund.metadata?.reason ?? 'Refund processed in Stripe').slice(0, 300),
      status,
    ],
  );
  await applyOrderRefundState(ctx, orderId);
}

/* ------------------------------------------------------------------ webhook dispatch */

/**
 * Applies a verified Stripe event. Unknown event types are acknowledged and ignored.
 * The caller has already stored the event id, so duplicate deliveries are no-ops.
 */
export async function handleStripeEvent(ctx: AppContext, event: Stripe.Event): Promise<void> {
  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.mode === 'subscription') {
        const subId =
          typeof session.subscription === 'string' ? session.subscription : session.subscription?.id;
        if (subId && ctx.stripe) {
          const sub = await ctx.stripe.subscriptions.retrieve(subId);
          if (!sub.metadata?.userId && session.metadata?.userId)
            sub.metadata = {
              ...sub.metadata,
              userId: session.metadata.userId,
              plan: session.metadata.plan ?? 'pro_monthly',
            };
          await syncSubscription(ctx, sub);
        }
        return;
      }
      if (session.payment_status !== 'unpaid') {
        await markOrderPaid(ctx, session);
        await audit(ctx.db, {
          actorId: null,
          action: 'payment.completed',
          entityType: session.metadata?.cohortId ? 'cohort' : 'program',
          entityId: session.metadata?.cohortId ?? session.metadata?.programId ?? null,
          data: { userId: session.metadata?.userId ?? null, sessionId: session.id },
        });
      }
      return;
    }
    case 'checkout.session.expired': {
      const session = event.data.object as Stripe.Checkout.Session;
      await ctx.db.query(
        "UPDATE orders SET status = 'cancelled' WHERE provider_session_id = $1 AND status = 'pending'",
        [session.id],
      );
      return;
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      await syncSubscription(ctx, event.data.object as Stripe.Subscription);
      return;
    case 'invoice.paid': {
      const invoice = event.data.object as Stripe.Invoice;
      const subId = (invoice as unknown as { subscription?: string | Stripe.Subscription }).subscription;
      if (subId && ctx.stripe) {
        const sub = await ctx.stripe.subscriptions.retrieve(typeof subId === 'string' ? subId : subId.id);
        await syncSubscription(ctx, sub);
      }
      await syncPartnerInvoice(ctx, invoice, 'paid');
      return;
    }
    case 'invoice.payment_failed': {
      const invoice = event.data.object as Stripe.Invoice;
      await syncPartnerInvoice(ctx, invoice, 'open');
      return;
    }
    case 'payment_intent.payment_failed': {
      const intent = event.data.object as Stripe.PaymentIntent;
      await ctx.db.query(
        "UPDATE orders SET status = 'failed' WHERE provider_payment_intent = $1 AND status = 'pending'",
        [intent.id],
      );
      return;
    }
    case 'charge.refunded': {
      const charge = event.data.object as Stripe.Charge;
      if (!ctx.stripe || !charge.payment_intent) return;
      const refunds = await ctx.stripe.refunds.list({ charge: charge.id, limit: 100 });
      for (const refund of refunds.data) await applyStripeRefund(ctx, refund);
      return;
    }
    case 'charge.dispute.created':
    case 'charge.dispute.updated':
    case 'charge.dispute.closed': {
      const dispute = event.data.object as Stripe.Dispute;
      const intent =
        typeof dispute.payment_intent === 'string' ? dispute.payment_intent : dispute.payment_intent?.id;
      const order = intent
        ? await ctx.db.one<{ id: string }>(
            'SELECT id FROM orders WHERE provider_payment_intent = $1 LIMIT 1',
            [intent],
          )
        : null;
      await ctx.db.query(
        `INSERT INTO disputes (order_id, stripe_dispute_id, amount_cents, reason, status) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (stripe_dispute_id) DO UPDATE SET status = EXCLUDED.status, updated_at = now()`,
        [order?.id ?? null, dispute.id, dispute.amount ?? 0, dispute.reason ?? '', dispute.status],
      );
      void sendAdminAlert(
        ctx,
        `Stripe dispute ${dispute.status}`,
        `A payment dispute (${dispute.reason}, ${dispute.amount} cents) needs attention. Order: ${order?.id ?? 'unknown'}.`,
      ).catch(() => undefined);
      return;
    }
    default:
      return;
  }
}

async function syncPartnerInvoice(
  ctx: AppContext,
  invoice: Stripe.Invoice,
  status: 'paid' | 'open',
): Promise<void> {
  const invoiceId = typeof invoice.id === 'string' ? invoice.id : null;
  if (!invoiceId) return;
  const existing = await ctx.db.one<{ id: string }>(
    'SELECT id FROM b2b_invoices WHERE stripe_invoice_id = $1',
    [invoiceId],
  );
  if (!existing) return;
  await ctx.db.query(
    "UPDATE b2b_invoices SET status = $2, hosted_url = COALESCE($3, hosted_url), paid_at = CASE WHEN $2 = 'paid' THEN now() ELSE paid_at END WHERE id = $1",
    [existing.id, status, invoice.hosted_invoice_url ?? null],
  );
  if (status === 'paid') {
    await ctx.db.query('UPDATE internship_placements SET fee_paid_at = now() WHERE fee_invoice_id = $1', [
      existing.id,
    ]);
    void sendAdminAlert(ctx, 'Partner invoice paid', `Invoice ${invoiceId} was paid.`).catch(() => undefined);
  }
}

/* ------------------------------------------------------------------ reconciliation */

export interface ReconcileResult {
  checked: number;
  updated: number;
  mismatches: { orderId: string; status: string; expected: string }[];
}

/** Compares recent orders with Stripe. Read-only unless `apply` is true. Used by admin and by a cron/one-off script. */
export async function reconcileOrders(
  ctx: AppContext,
  options: { days?: number; apply?: boolean } = {},
): Promise<ReconcileResult> {
  const stripe = requireStripe(ctx);
  const days = Math.min(Math.max(options.days ?? 30, 1), 180);
  const rows = await ctx.db.many<{ id: string; provider_session_id: string; status: string }>(
    "SELECT id, provider_session_id, status FROM orders WHERE created_at > now() - ($1 * interval '1 day') AND provider_session_id IS NOT NULL ORDER BY created_at DESC LIMIT 200",
    [days],
  );
  const mismatches: ReconcileResult['mismatches'] = [];
  let updated = 0;
  for (const row of rows) {
    const session = await stripe.checkout.sessions.retrieve(row.provider_session_id).catch(() => null);
    if (!session) continue;
    const expected =
      session.payment_status !== 'unpaid'
        ? 'paid'
        : session.status === 'expired'
          ? 'cancelled'
          : session.status === 'complete'
            ? 'paid'
            : 'pending';
    if (row.status !== expected && !(row.status === 'refunded' && expected === 'paid')) {
      mismatches.push({ orderId: row.id, status: row.status, expected });
      if (options.apply) {
        if (expected === 'paid') await markOrderPaid(ctx, session);
        else if (expected === 'cancelled')
          await ctx.db.query("UPDATE orders SET status = 'cancelled' WHERE id = $1 AND status = 'pending'", [
            row.id,
          ]);
        updated += 1;
      }
    }
  }
  await audit(ctx.db, {
    actorId: null,
    action: 'payment.reconcile',
    entityType: 'stripe',
    data: { checked: rows.length, updated, apply: Boolean(options.apply) },
  });
  return { checked: rows.length, updated, mismatches: mismatches.slice(0, 50) };
}

/** Shared by POST /checkout (kind=cohort) and POST /cohorts/:slug/checkout. */
export async function startCohortCheckout(
  ctx: AppContext,
  user: UserRow,
  slug: string,
  coupon?: string,
): Promise<{ url: string }> {
  if (!paymentsAvailable(ctx)) throw serviceUnavailable('Payments are not configured yet.');
  const cohort = await ctx.db.one<CohortForCheckout & { program_id: string; seats: number }>(
    "SELECT id, slug, title, price_cents, currency, status, program_id, seats FROM cohorts WHERE slug = $1 AND status = 'enrolling'",
    [slug],
  );
  if (!cohort) throw notFound('This cohort is not open for enrolment.');
  const taken = await ctx.db.count(
    "SELECT count(*) FROM cohort_enrollments WHERE cohort_id = $1 AND source = 'purchase' AND status <> 'withdrawn'",
    [cohort.id],
  );
  if (taken >= cohort.seats) throw badRequest('This cohort is full. Join the next intake.');
  if (cohort.price_cents <= 0)
    throw badRequest('This cohort is free. Use the scholarship application instead.');
  const already = await ctx.db.one('SELECT 1 FROM cohort_enrollments WHERE cohort_id = $1 AND user_id = $2', [
    cohort.id,
    user.id,
  ]);
  if (already) throw conflict('You are already enrolled in this cohort.');
  const { url, id } = await createCohortCheckout(ctx, user, cohort, { coupon });
  await ctx.db.query(
    `INSERT INTO orders (user_id, program_id, cohort_id, kind, description, provider_session_id, amount_cents, currency, status)
     VALUES ($1,$2,$3,'cohort',$4,$5,$6,$7,'pending') ON CONFLICT (provider_session_id) DO NOTHING`,
    [user.id, cohort.program_id, cohort.id, cohort.title, id, cohort.price_cents, cohort.currency],
  );
  recordEvent(ctx.db, EVENTS.checkoutStarted, {
    userId: user.id,
    metadata: { cohortSlug: cohort.slug, amountCents: cohort.price_cents },
  });
  await audit(ctx.db, {
    actorId: user.id,
    action: 'payment.checkout_created',
    entityType: 'cohort',
    entityId: cohort.id,
    data: { sessionId: id },
  });
  return { url };
}
