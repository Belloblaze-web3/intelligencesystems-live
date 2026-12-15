import type { Database } from '../db/pool';
import type { FunnelDto } from '../../shared/api';

/** Event names are stable identifiers so dashboards and tests can rely on them. */
export const EVENTS = {
  register: 'auth.register',
  login: 'auth.login',
  enroll: 'learning.enroll',
  lessonComplete: 'learning.lesson_complete',
  quizPassed: 'learning.quiz_passed',
  certificateIssued: 'certificate.issued',
  checkoutStarted: 'payment.checkout_started',
  paymentCompleted: 'payment.completed',
  proStarted: 'billing.pro_started',
  internshipApplied: 'internship.applied',
  cohortEnrolled: 'cohort.enrolled',
  orgRegistered: 'partner.registered',
  orgApproved: 'partner.approved',
  placementCreated: 'internship.hired',
  placementCompleted: 'internship.completed',
  coachMessage: 'coach.message',
  mfaEnabled: 'security.mfa_enabled',
  refunded: 'billing.refunded',
  rolePosted: 'partner.role_posted',
  offerSent: 'internship.offer_sent',
  offerAccepted: 'internship.offer_accepted',
} as const;
export type EventName = (typeof EVENTS)[keyof typeof EVENTS];

const NAME_PATTERN = /^[a-z][a-z0-9_]{1,40}\.[a-z][a-z0-9_]{1,40}$/;
/** Metadata is deliberately narrow: no names, emails, free text or IP addresses. */
const ALLOWED_META = new Set([
  'plan',
  'kind',
  'programSlug',
  'cohortSlug',
  'amountCents',
  'role',
  'status',
  'provider',
  'reason',
  'currency',
  'organizationKind',
]);

export interface EventInput {
  userId?: string | null;
  path?: string | null;
  metadata?: Record<string, unknown>;
}

/** Fire-and-forget. Analytics must never break a request or a payment. */
export function recordEvent(db: Database, name: EventName | string, input: EventInput = {}): void {
  if (!NAME_PATTERN.test(name)) return;
  const metadata: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(input.metadata ?? {})) {
    if (!ALLOWED_META.has(key)) continue;
    if (typeof value === 'number' || typeof value === 'boolean') metadata[key] = value;
    else if (typeof value === 'string') metadata[key] = value.slice(0, 80);
  }
  const path = input.path ? input.path.slice(0, 200) : null;
  db.query('INSERT INTO analytics_events (name, user_id, path, metadata) VALUES ($1,$2,$3,$4)', [
    name,
    input.userId ?? null,
    path,
    JSON.stringify(metadata),
  ]).catch(() => undefined);
}

export async function purgeOldAnalytics(db: Database, retentionDays: number): Promise<number> {
  const result = await db.query(
    "DELETE FROM analytics_events WHERE created_at < now() - ($1 * interval '1 day')",
    [Math.max(30, retentionDays)],
  );
  return result.rowCount ?? 0;
}

const FUNNEL: { key: EventName; label: string }[] = [
  { key: EVENTS.register, label: 'Registered' },
  { key: EVENTS.enroll, label: 'Enrolled in a program' },
  { key: EVENTS.lessonComplete, label: 'Completed a lesson' },
  { key: EVENTS.certificateIssued, label: 'Earned a credential' },
  { key: EVENTS.paymentCompleted, label: 'Paid for a course or cohort' },
];

export async function funnel(db: Database, days = 30): Promise<FunnelDto> {
  const window = Math.min(Math.max(Math.trunc(days), 1), 365);
  const totals = await db.many<{ name: string; count: string }>(
    "SELECT name, count(*)::text AS count FROM analytics_events WHERE created_at > now() - ($1 * interval '1 day') GROUP BY name ORDER BY count(*) DESC",
    [window],
  );
  const daily = await db.many<{ date: string; name: string; count: string }>(
    `SELECT to_char(created_at, 'YYYY-MM-DD') AS date, name, count(*)::text AS count
     FROM analytics_events WHERE created_at > now() - ($1 * interval '1 day')
     GROUP BY 1, 2 ORDER BY 1`,
    [window],
  );
  const byDay = new Map<string, Record<string, number>>();
  for (const row of daily) {
    const counts = byDay.get(row.date) ?? {};
    counts[row.name] = Number(row.count);
    byDay.set(row.date, counts);
  }
  const funnelSteps: FunnelDto['funnel'] = FUNNEL.map((step) => ({ step: step.label, users: 0 }));
  const rows = await db.many<{ user_id: string; name: string; created_at: Date }>(
    "SELECT user_id, name, created_at FROM analytics_events WHERE user_id IS NOT NULL AND created_at > now() - ($1 * interval '1 day') ORDER BY created_at",
    [window],
  );
  // A learner counts for a step only when they reached it after the previous step.
  const reachedAt = new Map<string, Map<string, Date>>();
  for (const row of rows) {
    const user = reachedAt.get(row.user_id) ?? new Map<string, Date>();
    if (!user.has(row.name)) user.set(row.name, row.created_at);
    reachedAt.set(row.user_id, user);
  }
  for (const user of reachedAt.values()) {
    let previous: Date | undefined;
    FUNNEL.forEach((step, index) => {
      const at = user.get(step.key);
      if (!at) return;
      if (previous && at.getTime() < previous.getTime()) return;
      funnelSteps[index]!.users += 1;
      previous = at;
    });
  }
  return {
    days: window,
    events: totals.map((row) => ({ name: row.name, count: Number(row.count) })),
    daily: [...byDay.entries()].map(([date, counts]) => ({ date, counts })),
    funnel: funnelSteps,
    signups: Number(totals.find((row) => row.name === EVENTS.register)?.count ?? 0),
  };
}
