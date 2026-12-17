/**
 * Single source of truth for prices shown to learners, employers and sponsors.
 * Prices are in US cents. Stripe Price IDs (optional env) override the amount at checkout, so
 * tax-inclusive pricing or local presentment can be configured in Stripe without a code change.
 * Amounts below are the launch prices from the monetization plan; review them quarterly.
 */

export type ProPlanCode = 'pro_monthly' | 'pro_annual';

export interface ProPlan {
  code: ProPlanCode;
  name: string;
  amountCents: number;
  interval: 'month' | 'year';
  blurb: string;
  /** Environment variable that may hold a Stripe Price ID for this plan. */
  priceEnv: string;
}

export const PRO_PLANS: Record<ProPlanCode, ProPlan> = {
  pro_monthly: {
    code: 'pro_monthly',
    name: 'Pro monthly',
    amountCents: 599,
    interval: 'month',
    blurb: 'Everything in Free, plus priority capstone review and the AI study coach.',
    priceEnv: 'STRIPE_PRICE_PRO_MONTHLY',
  },
  pro_annual: {
    code: 'pro_annual',
    name: 'Pro annual',
    amountCents: 3900,
    interval: 'year',
    blurb: 'Two months free compared with paying monthly.',
    priceEnv: 'STRIPE_PRICE_PRO_ANNUAL',
  },
};

export const PRO_PLAN_CODES: readonly ProPlanCode[] = ['pro_monthly', 'pro_annual'];

/** Fraction (0–1) saved by paying annually, rounded to the nearest whole percent. */
export function annualSavingPercent(monthly = PRO_PLANS.pro_monthly.amountCents): number {
  const fullYear = monthly * 12;
  if (!fullYear) return 0;
  return Math.round((1 - PRO_PLANS.pro_annual.amountCents / fullYear) * 100);
}

export const FREE_FEATURES = [
  'All 10 learning programs and every lesson, free forever',
  'Quizzes, level exams and professional exams',
  'Verifiable certificates, badges and xAPI learning records',
  'Internship board — learners never pay to apply',
  'Self-paced projects with standard review',
] as const;

export const PRO_FEATURES = [
  'Everything in Free',
  'Priority capstone review: target 2 business days instead of 10',
  'AI study coach with a 100-message daily limit (5 on Free)',
  'Early access to cohort scholarships',
  'Credential wallet PDF export with expiry reminders',
] as const;

export const PRO_LIMITS = {
  coachMessagesPerDay: { free: 5, pro: 100 },
  /** Target turnaround in business days for capstone review. */
  capstoneReviewDays: { free: 10, pro: 2 },
} as const;

export const COHORT_DEFAULT_PRICE_CENTS = 14900;
export const COHORT_CURRENCY = 'USD';
export const COHORT_WEEKS = 8;
/** Share of each cohort's seats reserved for sponsored scholarships (goal: 50%). */
export const COHORT_SCHOLARSHIP_SHARE = 0.5;

export const EMPLOYER_PLANS = [
  {
    code: 'free',
    name: 'Launch partner',
    price: 'Free during launch',
    blurb: 'Post one role, review consented applications and hire. No card required.',
    features: ['One open internship role', 'Consented candidate applications', 'Academy interview support'],
  },
  {
    code: 'posting',
    name: 'Pay per post',
    price: 'US$29 per role',
    blurb: 'For teams hiring occasionally.',
    features: [
      'Unlimited review of consented applications',
      'Academy placement fee applies per hire',
      'Verified credential checks',
    ],
  },
  {
    code: 'talent',
    name: 'Talent partner',
    price: 'US$99 per month',
    blurb: 'For teams hiring interns every quarter.',
    features: [
      'Unlimited roles',
      'Priority matching with verified graduates',
      'Reduced placement fee',
      'API access to the credential registry',
    ],
  },
] as const;

export const EMPLOYER_PLACEMENT_FEE_CENTS = 50000;
export const EMPLOYER_LAUNCH_FREE_MONTHS = 6;

export const SPONSOR_PACKAGES = [
  {
    name: 'Stipend sponsor',
    price: 'From US$750 per intern',
    blurb:
      'Funds one internship stipend and the academy program fee. Your name appears on the role and the intern’s certificate.',
  },
  {
    name: 'Cohort sponsor',
    price: 'From US$1,500',
    blurb: 'Funds scholarship seats in a mentor-led cohort.',
  },
  {
    name: 'Named program sponsor',
    price: 'Custom',
    blurb: 'Fund a program’s labs and scholarships; get an impact report.',
  },
] as const;

/** Learners never pay to apply for or accept an internship. Money flows from sponsors or employers. */
export const INTERNSHIP_ECONOMICS_NOTE =
  'Learners never pay for internships. Sponsors fund a US$450 stipend plus a US$300 academy program fee; employers pay a placement fee for hires.';

/* ------------------------------------------------------------------ credentials */

/**
 * Expert certificate: the premium, paid credential that proves expert-level mastery.
 * It can be bought after the free certificate of completion is issued. Paid in USD (Stripe)
 * or NGN (USDT). Amounts in kobo for NGN (₦1 = 100 kobo).
 */
export const EXPERT_CERTIFICATE = {
  usdCents: 2900,
  ngnKobo: 3_900_000,
  title: 'Expert Certificate',
  blurb:
    'A premium credential for expert-level mastery, with a signed digital badge and public verification.',
} as const;

/** Internship credential pack: certificate + personalised letter of recommendation, paid after completion. */
export const INTERNSHIP_CREDENTIAL_PACK = {
  ngnKobo: 1_500_000,
  title: 'Internship certificate + letter of recommendation',
  blurb: 'Unlock your signed internship certificate and a mentor-signed letter of recommendation.',
} as const;

export const USDT_NETWORKS = ['TRC20', 'BEP20'] as const;
export type UsdtNetwork = (typeof USDT_NETWORKS)[number];

/**
 * Converts naira kobo to a USDT amount (in USDT cents), rounding UP to the next cent so the
 * learner never underpays because of rounding. `rate` is naira per 1 USDT.
 */
export function usdtCentsFor(ngnKobo: number, rate: number): number {
  if (!(rate > 0)) throw new Error('USDT rate must be positive');
  // kobo ÷ (naira per USDT) = USDT cents (1 USDT = 100 cents), rounded up so the academy never under-charges.
  return Math.ceil(ngnKobo / rate - 1e-9);
}

export const formatUsdt = (usdtCents: number) => (usdtCents / 100).toFixed(2);
export const formatNaira = (kobo: number) =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(
    kobo / 100,
  );

/** The credential ladder shown on the site and in the dashboard. Order = progression. */
export const CREDENTIAL_TIERS = [
  {
    code: 'badge',
    title: 'Digital badges',
    price: 'Free',
    requirement: 'Reach 100% in a module: every lesson plus every quiz and test.',
    blurb: 'Collectable skill badges that appear on your profile and public page.',
  },
  {
    code: 'completion',
    title: 'Certificates of completion',
    price: 'Free',
    requirement: 'Finish 100% of a program: every lesson, quiz, test and exam.',
    blurb: 'A signed, publicly verifiable certificate with a permanent serial number.',
  },
  {
    code: 'associate',
    title: 'Associate certificates',
    price: 'Free',
    requirement: 'Finish 100% of the intermediate level, including its quizzes and exam.',
    blurb: 'Proof of applied skills: labs, projects and an intermediate exam.',
  },
  {
    code: 'expert',
    title: 'Expert certificates',
    price: `US$${EXPERT_CERTIFICATE.usdCents / 100} or ₦${EXPERT_CERTIFICATE.ngnKobo / 100}`,
    requirement: 'Earn the certificate of completion, then upgrade to expert.',
    blurb: 'The premium credential for expert-level mastery: signed, verifiable and badge-ready.',
  },
] as const;
