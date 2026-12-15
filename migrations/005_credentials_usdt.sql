-- Credential tiers and USDT (TRC20) payments for premium credentials.
-- Additive: safe to run on a live database. Nothing here touches existing rows destructively.

-- New credential kinds: associate (intermediate level) and expert (premium, paid) certificates.
ALTER TABLE certificates DROP CONSTRAINT IF EXISTS certificates_kind_check;
ALTER TABLE certificates ADD CONSTRAINT certificates_kind_check
  CHECK (kind IN ('level', 'program', 'internship', 'associate', 'expert'));

-- Internship credential packs: certificate + letter of recommendation are unlocked by payment.
ALTER TABLE internship_placements ADD COLUMN IF NOT EXISTS credential_paid_at timestamptz;
ALTER TABLE internship_placements ADD COLUMN IF NOT EXISTS letter_issued_at timestamptz;

-- USDT payments. Amounts are stored in kobo (NGN x100) and USDT cents (USDT x100) so the exact
-- quoted amount is recorded at order time; the rate is kept for audit.
CREATE TABLE IF NOT EXISTS usdt_payments (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind           text NOT NULL CHECK (kind IN ('expert_certificate', 'internship_pack')),
  reference_id   uuid,
  program_id     uuid REFERENCES programs(id) ON DELETE SET NULL,
  placement_id   uuid REFERENCES internship_placements(id) ON DELETE SET NULL,
  title          text NOT NULL,
  amount_ngn_kobo bigint NOT NULL CHECK (amount_ngn_kobo > 0),
  usdt_cents     bigint NOT NULL CHECK (usdt_cents > 0),
  rate_naira     numeric(12, 2) NOT NULL,
  network        text NOT NULL DEFAULT 'TRC20',
  wallet_address text NOT NULL,
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'submitted', 'confirmed', 'rejected', 'expired')),
  tx_hash        text,
  note           text NOT NULL DEFAULT '',
  certificate_id uuid REFERENCES certificates(id) ON DELETE SET NULL,
  confirmed_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  submitted_at   timestamptz,
  confirmed_at   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS usdt_payments_user_idx ON usdt_payments (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS usdt_payments_status_idx ON usdt_payments (status, created_at DESC);
-- One open payment per user and item; a confirmed one is kept as history.
CREATE UNIQUE INDEX IF NOT EXISTS usdt_payments_open_unique
  ON usdt_payments (user_id, kind, COALESCE(reference_id, '00000000-0000-0000-0000-000000000000'::uuid))
  WHERE status IN ('pending', 'submitted');
