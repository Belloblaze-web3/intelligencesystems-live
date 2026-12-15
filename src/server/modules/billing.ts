import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  billingPortalSchema,
  refundOrderSchema,
  type AdminOrderDto,
  type AdminRefundDto,
  type BillingOrderDto,
  type BillingOverviewDto,
  type BillingStatusDto,
  type EntitlementsDto,
  type FunnelDto,
  type PageDto,
  type RevenueDto,
  type StripeEventDto,
  type SubscriptionDto,
} from '../../shared/api';
import { PRO_PLANS, PRO_PLAN_CODES } from '../../shared/pricing';
import { auditFromRequest } from '../audit';
import { serviceUnavailable } from '../lib/errors';
import { funnel } from '../lib/analytics';
import { escapeLike, iso, isoRequired, queryOf } from '../mappers';
import { requireAdmin, requireVerified } from '../security/sessions';
import { createBillingPortal, paymentsAvailable, reconcileOrders, refundOrder } from './commerce';
import { activeSubscription, getEntitlements, type SubscriptionRow } from './entitlements';

const pagination = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

interface OrderRow {
  id: string;
  kind: 'program' | 'cohort';
  description: string;
  amount_cents: number;
  refunded_cents: number;
  tax_cents: number;
  discount_cents: number;
  currency: string;
  status: string;
  receipt_url: string | null;
  created_at: Date;
  paid_at: Date | null;
  user_id: string;
  user_name: string | null;
  user_email: string | null;
}

const ORDER_SELECT = `SELECT o.id, o.kind, o.description, o.amount_cents, o.refunded_cents, o.tax_cents, o.discount_cents, o.currency, o.status,
  o.receipt_url, o.created_at, o.paid_at, o.user_id, u.name AS user_name, u.email AS user_email
  FROM orders o JOIN users u ON u.id = o.user_id`;

function orderDto(row: OrderRow): AdminOrderDto {
  return {
    id: row.id,
    kind: row.kind,
    description: row.description,
    amountCents: row.amount_cents,
    refundedCents: row.refunded_cents,
    taxCents: row.tax_cents,
    discountCents: row.discount_cents,
    currency: row.currency,
    status: row.status,
    receiptUrl: row.receipt_url,
    createdAt: row.created_at.toISOString(),
    paidAt: iso(row.paid_at),
    user: row.user_email ? { id: row.user_id, name: row.user_name ?? '', email: row.user_email } : null,
    refundable: row.status === 'paid' && row.refunded_cents < row.amount_cents,
    refunds: [],
  };
}

function toBillingOrder(row: OrderRow): BillingOrderDto {
  const dto = orderDto(row);
  return {
    id: dto.id,
    kind: dto.kind,
    description: dto.description,
    amountCents: dto.amountCents,
    refundedCents: dto.refundedCents,
    taxCents: dto.taxCents,
    discountCents: dto.discountCents,
    currency: dto.currency,
    status: dto.status,
    receiptUrl: dto.receiptUrl,
    createdAt: dto.createdAt,
    paidAt: dto.paidAt,
  };
}

function toSubscriptionDto(row: SubscriptionRow): SubscriptionDto {
  return {
    id: row.id,
    plan: row.plan,
    status: row.status,
    currentPeriodEnd: iso(row.current_period_end),
    cancelAtPeriodEnd: row.cancel_at_period_end,
    createdAt: isoRequired(row.created_at),
  };
}

export async function billingRoutes(app: FastifyInstance): Promise<void> {
  const { db, config } = app.ctx;

  app.get('/billing/status', async (): Promise<BillingStatusDto> => ({
    paymentsEnabled: paymentsAvailable(app.ctx),
    taxEnabled: config.stripe.taxEnabled,
    coachEnabled: config.coach.enabled,
    portalAvailable: paymentsAvailable(app.ctx),
    plans: PRO_PLAN_CODES.map((code) => ({
      code,
      name: PRO_PLANS[code].name,
      amountCents: PRO_PLANS[code].amountCents,
      currency: 'USD',
      interval: PRO_PLANS[code].interval,
      priceIdConfigured: Boolean(config.stripe.priceIds[code]),
    })),
  }));

  app.get('/me/entitlements', async (req): Promise<EntitlementsDto> => {
    const user = await requireVerified(req);
    return getEntitlements(app.ctx, user.id);
  });

  app.get('/me/billing', async (req): Promise<BillingOverviewDto> => {
    const user = await requireVerified(req);
    const subscription = await activeSubscription(app.ctx, user.id);
    const rows = await db.many<OrderRow>(
      `${ORDER_SELECT} WHERE o.user_id = $1 ORDER BY o.created_at DESC LIMIT 100`,
      [user.id],
    );
    return {
      plan: subscription ? 'pro' : 'free',
      subscription: subscription ? toSubscriptionDto(subscription) : null,
      orders: rows.map(toBillingOrder),
    };
  });

  app.post('/me/billing/portal', { config: { rateLimit: { max: 10, timeWindow: 60_000 } } }, async (req) => {
    const user = await requireVerified(req);
    if (!paymentsAvailable(app.ctx)) throw serviceUnavailable('Billing management is not available yet.');
    const input = billingPortalSchema.parse(req.body ?? {});
    const url = await createBillingPortal(app.ctx, user, input.returnPath);
    await auditFromRequest(db, req, 'billing.portal_opened', 'user', user.id);
    return { url };
  });
}

/* ------------------------------------------------------------------ admin */

export async function adminBillingRoutes(app: FastifyInstance): Promise<void> {
  const { db } = app.ctx;

  app.get('/revenue', async (req): Promise<RevenueDto> => {
    await requireAdmin(req);
    const totals = await db.one<{ gross: string; refunded: string; tax: string; orders: string }>(
      "SELECT COALESCE(sum(amount_cents),0)::text AS gross, COALESCE(sum(refunded_cents),0)::text AS refunded, COALESCE(sum(tax_cents),0)::text AS tax, count(*)::text AS orders FROM orders WHERE status IN ('paid','refunded')",
    );
    const subs = await db.many<SubscriptionRow>(
      "SELECT * FROM subscriptions WHERE status IN ('active','trialing','past_due')",
    );
    const active = subs.filter(
      (row) => !row.current_period_end || row.current_period_end.getTime() > Date.now(),
    );
    const proMrr = active.reduce(
      (sum, row) =>
        sum +
        (row.plan === 'pro_annual'
          ? PRO_PLANS.pro_annual.amountCents / 12
          : PRO_PLANS.pro_monthly.amountCents),
      0,
    );
    const byDay = await db.many<{ date: string; cents: string }>(
      `SELECT to_char(paid_at, 'YYYY-MM-DD') AS date, sum(amount_cents)::text AS cents FROM orders
       WHERE status IN ('paid','refunded') AND paid_at > now() - interval '30 days' GROUP BY 1 ORDER BY 1`,
    );
    const byKind = await db.many<{ kind: string; cents: string }>(
      "SELECT kind, sum(amount_cents)::text AS cents FROM orders WHERE status IN ('paid','refunded') GROUP BY kind",
    );
    const partner = await db.one<{ invoiced: string; paid: string }>(
      `SELECT COALESCE(sum(amount_cents) FILTER (WHERE status IN ('open','paid')),0)::text AS invoiced,
              COALESCE(sum(amount_cents) FILTER (WHERE status = 'paid'),0)::text AS paid FROM b2b_invoices`,
    );
    const stipends = await db.one<{ cents: string }>(
      "SELECT COALESCE(sum(stipend_cents * positions),0)::text AS cents FROM internship_roles WHERE status = 'open'",
    );
    const scholarships = await db.one<{ seats: string }>(
      "SELECT COALESCE(sum(scholarship_seats),0)::text AS seats FROM cohorts WHERE status IN ('enrolling','running')",
    );
    const recent = await db.many<OrderRow>(`${ORDER_SELECT} ORDER BY o.created_at DESC LIMIT 25`);
    const gross = Number(totals?.gross ?? 0);
    const refunded = Number(totals?.refunded ?? 0);
    const tax = Number(totals?.tax ?? 0);
    return {
      paymentsEnabled: paymentsAvailable(app.ctx),
      currency: 'USD',
      grossCents: gross,
      refundedCents: refunded,
      taxCents: tax,
      netCents: gross - refunded - tax,
      paidOrders: Number(totals?.orders ?? 0),
      activePro: active.length,
      proMrrCents: Math.round(proMrr),
      employerInvoicedCents: Number(partner?.invoiced ?? 0),
      employerPaidCents: Number(partner?.paid ?? 0),
      stipendsCommittedCents: Number(stipends?.cents ?? 0),
      scholarshipSeats: Number(scholarships?.seats ?? 0),
      revenueByDay: byDay.map((row) => ({ date: row.date, cents: Number(row.cents) })),
      revenueByKind: byKind.map((row) => ({ kind: row.kind, cents: Number(row.cents) })),
      recentOrders: recent.map(orderDto),
    };
  });

  app.get('/orders', async (req): Promise<PageDto<AdminOrderDto>> => {
    await requireAdmin(req);
    const query = queryOf(req.query);
    const { page, pageSize } = pagination.parse(query);
    const filters: string[] = [];
    const params: unknown[] = [];
    if (query.status && ['pending', 'paid', 'failed', 'refunded', 'cancelled'].includes(query.status)) {
      params.push(query.status);
      filters.push(`o.status = $${params.length}`);
    }
    if (query.kind && ['program', 'cohort'].includes(query.kind)) {
      params.push(query.kind);
      filters.push(`o.kind = $${params.length}`);
    }
    if (query.q) {
      params.push(`%${escapeLike(query.q.trim())}%`);
      filters.push(
        `(u.email ILIKE $${params.length} OR u.name ILIKE $${params.length} OR o.description ILIKE $${params.length})`,
      );
    }
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const total = await db.count(
      `SELECT count(*) FROM orders o JOIN users u ON u.id = o.user_id ${where}`,
      params,
    );
    const rows = await db.many<OrderRow>(
      `${ORDER_SELECT} ${where} ORDER BY o.created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, (page - 1) * pageSize],
    );
    const refunds = rows.length
      ? await db.many<{
          id: string;
          order_id: string;
          amount_cents: number;
          status: string;
          reason: string;
          created_at: Date;
        }>(
          'SELECT id, order_id, amount_cents, status, reason, created_at FROM refunds WHERE order_id = ANY($1::uuid[]) ORDER BY created_at DESC',
          [rows.map((row) => row.id)],
        )
      : [];
    return {
      total,
      page,
      pageSize,
      items: rows.map((row) => ({
        ...orderDto(row),
        refunds: refunds
          .filter((refund) => refund.order_id === row.id)
          .map((refund) => ({
            id: refund.id,
            amountCents: refund.amount_cents,
            status: refund.status,
            reason: refund.reason,
            createdAt: isoRequired(refund.created_at),
          })),
      })),
    };
  });

  app.get('/refunds', async (req): Promise<AdminRefundDto[]> => {
    await requireAdmin(req);
    const rows = await db.many<{
      id: string;
      order_id: string;
      amount_cents: number;
      status: string;
      reason: string;
      created_at: Date;
      processed_at: Date | null;
      name: string | null;
      email: string | null;
    }>(
      'SELECT r.id, r.order_id, r.amount_cents, r.status, r.reason, r.created_at, r.processed_at, u.name, u.email FROM refunds r LEFT JOIN users u ON u.id = r.requested_by ORDER BY r.created_at DESC LIMIT 200',
    );
    return rows.map((row) => ({
      id: row.id,
      orderId: row.order_id,
      amountCents: row.amount_cents,
      status: row.status,
      reason: row.reason,
      createdAt: isoRequired(row.created_at),
      processedAt: iso(row.processed_at),
      user: row.email ? { name: row.name ?? '', email: row.email } : null,
    }));
  });

  app.post('/orders/:id/refund', { config: { rateLimit: { max: 10, timeWindow: 60_000 } } }, async (req) => {
    const admin = await requireAdmin(req);
    const { id } = req.params as { id: string };
    const input = refundOrderSchema.parse(req.body ?? {});
    const result = await refundOrder(app.ctx, id, {
      amountCents: input.amountCents,
      reason: input.reason,
      actorId: admin.id,
    });
    return result;
  });

  app.get('/stripe/events', async (req): Promise<StripeEventDto[]> => {
    await requireAdmin(req);
    const rows = await db.many<{
      id: string;
      type: string;
      processed_at: Date | null;
      error: string | null;
      created_at: Date;
    }>(
      'SELECT id, type, processed_at, error, created_at FROM stripe_events ORDER BY created_at DESC LIMIT 50',
    );
    return rows.map((row) => ({
      id: row.id,
      type: row.type,
      processedAt: iso(row.processed_at),
      error: row.error,
      createdAt: isoRequired(row.created_at),
    }));
  });

  app.post('/stripe/reconcile', async (req) => {
    await requireAdmin(req);
    if (!paymentsAvailable(app.ctx)) throw serviceUnavailable('Stripe is not configured.');
    return reconcileOrders(app.ctx, { days: 30, apply: false });
  });

  app.get('/analytics/funnel', async (req): Promise<FunnelDto> => {
    await requireAdmin(req);
    const days = Number(queryOf(req.query).days ?? 30);
    return funnel(db, Number.isFinite(days) ? days : 30);
  });
}
