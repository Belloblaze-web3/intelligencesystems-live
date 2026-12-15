-- Monetization v1: Pro memberships, Stripe Customers/refunds, cohorts, employer and sponsor partners,
-- internship placements and credentials, API keys for verification, staff MFA and first-party analytics.
-- All statements are additive: existing installations keep working with Stripe/Pro features switched off.

/* ------------------------------------------------------------------ widen existing enums */

ALTER TABLE consents DROP CONSTRAINT IF EXISTS consents_kind_check;
ALTER TABLE consents ADD CONSTRAINT consents_kind_check
  CHECK (kind IN ('terms','privacy','marketing','recruitment_share'));

ALTER TABLE certificates DROP CONSTRAINT IF EXISTS certificates_kind_check;
ALTER TABLE certificates ADD CONSTRAINT certificates_kind_check CHECK (kind IN ('level','program','internship'));
ALTER TABLE certificates ALTER COLUMN program_id DROP NOT NULL;
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS reference_id uuid;
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS internship_placement_id uuid;
CREATE INDEX IF NOT EXISTS certificates_user_idx ON certificates (user_id);
CREATE INDEX IF NOT EXISTS certificates_kind_idx ON certificates (kind);

ALTER TABLE internship_applications DROP CONSTRAINT IF EXISTS internship_applications_status_check;
ALTER TABLE internship_applications ADD CONSTRAINT internship_applications_status_check
  CHECK (status IN ('new','reviewing','shortlisted','rejected','hired','offered','accepted','completed','withdrawn','declined'));

/* ------------------------------------------------------------------ billing */

CREATE TABLE IF NOT EXISTS billing_customers (
  user_id            uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  stripe_customer_id text NOT NULL UNIQUE,
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan                   text NOT NULL CHECK (plan IN ('pro_monthly','pro_annual')),
  status                 text NOT NULL CHECK (status IN ('incomplete','active','trialing','past_due','canceled','unpaid')),
  stripe_subscription_id text UNIQUE,
  stripe_price_id        text,
  current_period_end     timestamptz,
  cancel_at_period_end   boolean NOT NULL DEFAULT false,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  canceled_at            timestamptz
);
CREATE INDEX IF NOT EXISTS subscriptions_user_idx ON subscriptions (user_id, status);

-- Cohorts: fixed-date, mentor-led runs of a program, with paid and scholarship seats.
CREATE TABLE IF NOT EXISTS cohorts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug             text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  program_id       uuid NOT NULL REFERENCES programs(id) ON DELETE RESTRICT,
  title            text NOT NULL,
  description_md   text NOT NULL DEFAULT '',
  mentor_name      text NOT NULL DEFAULT '',
  start_date       date NOT NULL,
  end_date         date NOT NULL,
  seats            integer NOT NULL DEFAULT 20 CHECK (seats >= 1),
  scholarship_seats integer NOT NULL DEFAULT 0 CHECK (scholarship_seats >= 0),
  price_cents      integer NOT NULL DEFAULT 14900 CHECK (price_cents >= 0),
  currency         char(3) NOT NULL DEFAULT 'USD',
  status           text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','enrolling','running','completed','cancelled')),
  enrollment_close_at timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date > start_date)
);

ALTER TABLE orders ALTER COLUMN program_id DROP NOT NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'program'
  CHECK (kind IN ('program','cohort'));
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cohort_id uuid REFERENCES cohorts(id) ON DELETE SET NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS refunded_cents integer NOT NULL DEFAULT 0 CHECK (refunded_cents >= 0);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tax_cents integer NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount_cents integer NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS coupon_code text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS provider_invoice_id text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS receipt_url text;
CREATE INDEX IF NOT EXISTS orders_user_idx ON orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS orders_status_idx ON orders (status);

CREATE TABLE IF NOT EXISTS refunds (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id           uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  stripe_refund_id   text UNIQUE,
  amount_cents       integer NOT NULL CHECK (amount_cents > 0),
  reason             text NOT NULL DEFAULT '',
  status             text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','succeeded','failed','canceled')),
  requested_by       uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  processed_at       timestamptz
);
CREATE INDEX IF NOT EXISTS refunds_order_idx ON refunds (order_id);

CREATE TABLE IF NOT EXISTS disputes (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id          uuid REFERENCES orders(id) ON DELETE SET NULL,
  stripe_dispute_id text UNIQUE NOT NULL,
  amount_cents      integer NOT NULL DEFAULT 0,
  reason            text NOT NULL DEFAULT '',
  status            text NOT NULL DEFAULT 'needs_response',
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cohort_enrollments (
  cohort_id  uuid NOT NULL REFERENCES cohorts(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source     text NOT NULL DEFAULT 'purchase' CHECK (source IN ('purchase','scholarship','grant','admin')),
  order_id   uuid REFERENCES orders(id) ON DELETE SET NULL,
  status     text NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','withdrawn')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (cohort_id, user_id)
);
CREATE INDEX IF NOT EXISTS cohort_enrollments_user_idx ON cohort_enrollments (user_id);

/* ------------------------------------------------------------------ employer and sponsor partners */

CREATE TABLE IF NOT EXISTS organizations (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug             text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  name             text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  kind             text NOT NULL DEFAULT 'employer' CHECK (kind IN ('employer','sponsor','corporate')),
  website          text NOT NULL DEFAULT '',
  contact_email    citext NOT NULL,
  country          char(2),
  description_md   text NOT NULL DEFAULT '',
  plan             text NOT NULL DEFAULT 'free' CHECK (plan IN ('free','posting','talent','corporate')),
  status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','suspended')),
  owner_user_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  stripe_customer_id text,
  notes            text NOT NULL DEFAULT '',
  approved_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS organization_members (
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role            text NOT NULL DEFAULT 'recruiter' CHECK (role IN ('owner','admin','recruiter')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, user_id)
);
CREATE INDEX IF NOT EXISTS organization_members_user_idx ON organization_members (user_id);

ALTER TABLE internship_roles ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES organizations(id) ON DELETE SET NULL;
ALTER TABLE internship_roles ADD COLUMN IF NOT EXISTS funding_type text NOT NULL DEFAULT 'sponsored'
  CHECK (funding_type IN ('sponsored','employer','unpaid'));
ALTER TABLE internship_roles ADD COLUMN IF NOT EXISTS stipend_cents integer NOT NULL DEFAULT 0 CHECK (stipend_cents >= 0);
ALTER TABLE internship_roles ADD COLUMN IF NOT EXISTS stipend_currency char(3) NOT NULL DEFAULT 'USD';
ALTER TABLE internship_roles ADD COLUMN IF NOT EXISTS positions integer NOT NULL DEFAULT 1 CHECK (positions >= 1);
ALTER TABLE internship_roles ADD COLUMN IF NOT EXISTS fee_cents integer NOT NULL DEFAULT 0 CHECK (fee_cents >= 0);
ALTER TABLE internship_roles ADD COLUMN IF NOT EXISTS mentor_name text NOT NULL DEFAULT '';

ALTER TABLE internship_applications ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES organizations(id) ON DELETE SET NULL;
ALTER TABLE internship_applications ADD COLUMN IF NOT EXISTS shared_with_org_at timestamptz;
ALTER TABLE internship_applications ADD COLUMN IF NOT EXISTS recruiter_notes text NOT NULL DEFAULT '';
ALTER TABLE internship_applications ADD COLUMN IF NOT EXISTS offer_cents integer CHECK (offer_cents IS NULL OR offer_cents >= 0);
ALTER TABLE internship_applications ADD COLUMN IF NOT EXISTS offer_sent_at timestamptz;
ALTER TABLE internship_applications ADD COLUMN IF NOT EXISTS decided_at timestamptz;
ALTER TABLE internship_applications ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS internship_applications_org_idx ON internship_applications (organization_id, status);
CREATE INDEX IF NOT EXISTS internship_applications_role_idx ON internship_applications (role_id, status);

CREATE TABLE IF NOT EXISTS internship_placements (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id   uuid NOT NULL UNIQUE REFERENCES internship_applications(id) ON DELETE CASCADE,
  role_id          uuid NOT NULL REFERENCES internship_roles(id) ON DELETE RESTRICT,
  organization_id  uuid REFERENCES organizations(id) ON DELETE SET NULL,
  user_id          uuid REFERENCES users(id) ON DELETE SET NULL,
  starts_on        date,
  ends_on          date,
  hours            integer NOT NULL DEFAULT 0 CHECK (hours >= 0),
  mentor_name      text NOT NULL DEFAULT '',
  status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','terminated')),
  fee_cents        integer NOT NULL DEFAULT 0 CHECK (fee_cents >= 0),
  fee_invoice_id   uuid,
  fee_paid_at      timestamptz,
  certificate_serial text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  completed_at     timestamptz
);

CREATE TABLE IF NOT EXISTS b2b_invoices (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  placement_id     uuid REFERENCES internship_placements(id) ON DELETE SET NULL,
  description      text NOT NULL,
  amount_cents     integer NOT NULL CHECK (amount_cents >= 0),
  currency         char(3) NOT NULL DEFAULT 'USD',
  status           text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','open','paid','void','uncollectible')),
  stripe_invoice_id text UNIQUE,
  hosted_url       text,
  due_date         date,
  paid_at          timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS b2b_invoices_org_idx ON b2b_invoices (organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS api_keys (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name             text NOT NULL DEFAULT 'Verification key',
  prefix           text NOT NULL,
  key_hash         text NOT NULL UNIQUE,
  created_by       uuid REFERENCES users(id) ON DELETE SET NULL,
  last_used_at     timestamptz,
  revoked_at       timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS api_keys_org_idx ON api_keys (organization_id);

/* ------------------------------------------------------------------ staff MFA and first-party analytics */

CREATE TABLE IF NOT EXISTS staff_mfa (
  user_id        uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  secret_enc     text NOT NULL,
  enabled_at     timestamptz,
  recovery_hashes jsonb NOT NULL DEFAULT '[]'::jsonb,
  last_step bigint NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mfa_challenges (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   text NOT NULL UNIQUE,
  attempts     integer NOT NULL DEFAULT 0,
  expires_at   timestamptz NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- First-party, privacy-preserving product analytics. No IP addresses, no third-party trackers.
CREATE TABLE IF NOT EXISTS analytics_events (
  id         bigserial PRIMARY KEY,
  name       text NOT NULL,
  user_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  path       text,
  metadata   jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS analytics_events_name_time_idx ON analytics_events (name, created_at DESC);
