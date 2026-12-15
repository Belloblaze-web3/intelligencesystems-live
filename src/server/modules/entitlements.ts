import type { AppContext } from '../types';
import type { EntitlementsDto } from '../../shared/api';
import { PRO_LIMITS } from '../../shared/pricing';
import { forbidden } from '../lib/errors';
import { iso } from '../mappers';
import { EVENTS } from '../lib/analytics';

export interface SubscriptionRow {
  id: string;
  user_id: string;
  plan: 'pro_monthly' | 'pro_annual';
  status: string;
  stripe_subscription_id: string | null;
  stripe_price_id: string | null;
  current_period_end: Date | null;
  cancel_at_period_end: boolean;
  created_at: Date;
  canceled_at: Date | null;
}

/** Statuses that grant Pro. `past_due` keeps access during Stripe's dunning window, until the paid period ends. */
const ENTITLED = new Set(['active', 'trialing', 'past_due']);

export function subscriptionIsActive(row: Pick<SubscriptionRow, 'status' | 'current_period_end'>): boolean {
  if (!ENTITLED.has(row.status)) return false;
  return !row.current_period_end || row.current_period_end.getTime() > Date.now();
}

export async function activeSubscription(
  ctx: Pick<AppContext, 'db'>,
  userId: string,
): Promise<SubscriptionRow | null> {
  const rows = await ctx.db.many<SubscriptionRow>(
    "SELECT * FROM subscriptions WHERE user_id = $1 AND status IN ('active','trialing','past_due') ORDER BY created_at DESC LIMIT 5",
    [userId],
  );
  return rows.find(subscriptionIsActive) ?? null;
}

export async function isPro(ctx: Pick<AppContext, 'db'>, userId: string): Promise<boolean> {
  return Boolean(await activeSubscription(ctx, userId));
}

export async function coachMessagesUsedToday(
  db: Pick<AppContext, 'db'>['db'],
  userId: string,
): Promise<number> {
  const row = await db.one<{ count: string }>(
    "SELECT count(*)::text AS count FROM analytics_events WHERE name = $2 AND user_id = $1 AND created_at >= date_trunc('day', now())",
    [userId, EVENTS.coachMessage],
  );
  return Number(row?.count ?? 0);
}

export async function getEntitlements(ctx: AppContext, userId: string): Promise<EntitlementsDto> {
  const subscription = await activeSubscription(ctx, userId);
  const used = await coachMessagesUsedToday(ctx.db, userId);
  const pro = Boolean(subscription);
  return {
    plan: pro ? 'pro' : 'free',
    pro,
    source: pro ? 'subscription' : 'free',
    status: subscription?.status ?? null,
    currentPeriodEnd: iso(subscription?.current_period_end),
    cancelAtPeriodEnd: Boolean(subscription?.cancel_at_period_end),
    coachMessagesPerDay: pro ? PRO_LIMITS.coachMessagesPerDay.pro : PRO_LIMITS.coachMessagesPerDay.free,
    coachMessagesUsedToday: used,
    capstoneReviewDays: pro ? PRO_LIMITS.capstoneReviewDays.pro : PRO_LIMITS.capstoneReviewDays.free,
    paymentsEnabled: ctx.config.stripe.enabled,
  };
}

/** Feature gates. Every Pro feature is optional for Free learners; nothing that earns a credential is paywalled. */
export async function requirePro(ctx: AppContext, userId: string): Promise<void> {
  if (!(await isPro(ctx, userId)))
    throw forbidden('This feature is part of Pro. Upgrade from the pricing page to use it.');
}
