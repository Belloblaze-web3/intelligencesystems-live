-- Selar storefront: courses and digital products sold on Selar (selar.com) with verified buyer access.
-- A program with an active course product is hidden from the free catalog and can be unlocked only by a
-- verified Selar buyer (allowlisted e-mail) or a single-use access code issued by staff.

ALTER TABLE enrollments DROP CONSTRAINT IF EXISTS enrollments_source_check;
ALTER TABLE enrollments ADD CONSTRAINT enrollments_source_check
  CHECK (source IN ('free','purchase','grant','admin','selar'));

CREATE TABLE IF NOT EXISTS selar_products (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug           text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  kind           text NOT NULL DEFAULT 'course' CHECK (kind IN ('course','download')),
  program_id     uuid REFERENCES programs(id) ON DELETE CASCADE,
  title          text NOT NULL,
  tagline        text NOT NULL DEFAULT '',
  description_md text NOT NULL DEFAULT '',
  selar_url      text NOT NULL DEFAULT '',
  price_kobo     integer NOT NULL DEFAULT 0 CHECK (price_kobo >= 0),
  download_url   text,
  is_active      boolean NOT NULL DEFAULT false,
  sort_order     integer NOT NULL DEFAULT 0,
  created_by     uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'course' AND program_id IS NOT NULL) OR (kind = 'download' AND program_id IS NULL))
);
CREATE INDEX IF NOT EXISTS selar_products_program_idx ON selar_products (program_id) WHERE is_active;
DROP TRIGGER IF EXISTS selar_products_updated_at ON selar_products;
CREATE TRIGGER selar_products_updated_at BEFORE UPDATE ON selar_products
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Buyers exported from Selar orders (or added by staff). E-mail is stored lower-case.
CREATE TABLE IF NOT EXISTS selar_buyers (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id      uuid NOT NULL REFERENCES selar_products(id) ON DELETE CASCADE,
  email           text NOT NULL CHECK (email = lower(email) AND email LIKE '%_@_%'),
  order_reference text,
  note            text NOT NULL DEFAULT '',
  redeemed_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  redeemed_at     timestamptz,
  revoked_at      timestamptz,
  created_by      uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, email)
);
CREATE INDEX IF NOT EXISTS selar_buyers_product_idx ON selar_buyers (product_id, created_at DESC);

-- Access codes for buyers who cannot match an allowlisted e-mail (e.g. sold outside Selar, or gifted).
CREATE TABLE IF NOT EXISTS selar_codes (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id       uuid NOT NULL REFERENCES selar_products(id) ON DELETE CASCADE,
  code_hash        text NOT NULL UNIQUE,
  label            text NOT NULL DEFAULT '',
  max_redemptions  integer NOT NULL DEFAULT 1 CHECK (max_redemptions BETWEEN 1 AND 10000),
  redemptions      integer NOT NULL DEFAULT 0 CHECK (redemptions >= 0),
  expires_at       timestamptz,
  revoked_at       timestamptz,
  created_by       uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS selar_codes_product_idx ON selar_codes (product_id, created_at DESC);

CREATE TABLE IF NOT EXISTS selar_redemptions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id  uuid NOT NULL REFERENCES selar_products(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  method      text NOT NULL CHECK (method IN ('email','code')),
  buyer_id    uuid REFERENCES selar_buyers(id) ON DELETE SET NULL,
  code_id     uuid REFERENCES selar_codes(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, product_id)
);
CREATE INDEX IF NOT EXISTS selar_redemptions_product_idx ON selar_redemptions (product_id, created_at DESC);

-- Starter catalog: every academy program is offered as a Selar course product. Products stay inactive
-- until staff add the Selar product URL (Admin → Selar store) and switch them on.
INSERT INTO selar_products (slug, kind, program_id, title, tagline, description_md, price_kobo, sort_order)
SELECT p.slug || '-selar', 'course', p.id, p.title, p.tagline, p.summary,
  CASE p.slug
    WHEN 'artificial-intelligence' THEN 2500000
    WHEN 'machine-learning' THEN 2500000
    WHEN 'generative-ai-llm' THEN 2000000
    WHEN 'data-science-analytics' THEN 2000000
    WHEN 'data-engineering-sql' THEN 2000000
    WHEN 'cloud-devops' THEN 2000000
    WHEN 'python-programming' THEN 1500000
    WHEN 'cybersecurity-foundations' THEN 1500000
    WHEN 'web-development' THEN 1500000
    WHEN 'digital-marketing-growth' THEN 1200000
    ELSE 1500000
  END,
  p.sort_order
FROM programs p
WHERE p.status = 'published'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO selar_products (slug, kind, title, tagline, description_md, price_kobo, sort_order)
VALUES (
  'ai-productivity-starter-kit', 'download',
  'AI Productivity Starter Kit',
  'Use artificial intelligence to study, research, write and work more effectively.',
  'A practical, beginner-friendly PDF guide: the fundamentals of generative AI, a five-part framework for writing better prompts, AI for research, learning, writing and business productivity, how to verify AI-generated information, and responsible AI practices and data protection. Includes reusable prompts, exercises, a 60-minute practical challenge and a responsible AI checklist.',
  250000, 100
)
ON CONFLICT (slug) DO NOTHING;
