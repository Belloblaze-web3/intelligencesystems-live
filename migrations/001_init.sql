-- Intelligence Systems Academy — initial schema (v1)
-- Conventions: uuid primary keys (gen_random_uuid), timestamptz, snake_case, citext for emails/handles.

CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------- accounts

CREATE TABLE users (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email             citext NOT NULL UNIQUE,
  name              text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  password_hash     text,
  role              text NOT NULL DEFAULT 'learner' CHECK (role IN ('learner','instructor','admin','owner')),
  status            text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','deleted')),
  email_verified_at timestamptz,
  handle            citext UNIQUE CHECK (handle IS NULL OR handle ~ '^[a-z0-9][a-z0-9-]{1,29}$'),
  public_profile    boolean NOT NULL DEFAULT false,
  failed_login_count integer NOT NULL DEFAULT 0,
  locked_until      timestamptz,
  last_login_at     timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER users_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE sessions (
  token_hash   char(64) PRIMARY KEY,
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_token   text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  ip_hash      text,
  user_agent   text
);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expiry_idx ON sessions (expires_at);

CREATE TABLE email_tokens (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('verify_email','reset_password','invite')),
  token_hash char(64) NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX email_tokens_user_kind_idx ON email_tokens (user_id, kind);

CREATE TABLE consents (
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('terms','privacy','marketing')),
  version    text NOT NULL,
  granted    boolean NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  ip_hash    text,
  PRIMARY KEY (user_id, kind, version)
);

-- ---------------------------------------------------------------- curriculum

CREATE TABLE programs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug            text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  title           text NOT NULL,
  tagline         text NOT NULL DEFAULT '',
  summary         text NOT NULL DEFAULT '',
  description_md  text NOT NULL DEFAULT '',
  category        text NOT NULL DEFAULT 'General',
  accent          text NOT NULL DEFAULT '#8e7dff',
  icon            text NOT NULL DEFAULT 'IS',
  cover_path      text,
  status          text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','review','published','archived')),
  price_cents     integer NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
  currency        char(3) NOT NULL DEFAULT 'USD',
  sort_order      integer NOT NULL DEFAULT 0,
  estimated_hours numeric(5,1),
  standards       jsonb NOT NULL DEFAULT '[]'::jsonb,
  prerequisites   text[] NOT NULL DEFAULT '{}',
  published_at    timestamptz,
  created_by      uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX programs_status_idx ON programs (status, sort_order);
CREATE INDEX programs_category_idx ON programs (category);
CREATE INDEX programs_title_trgm_idx ON programs USING gin (title gin_trgm_ops);
CREATE TRIGGER programs_updated_at BEFORE UPDATE ON programs FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE levels (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id uuid NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  level      text NOT NULL CHECK (level IN ('beginner','intermediate','expert')),
  title      text NOT NULL,
  summary    text NOT NULL DEFAULT '',
  outcomes   jsonb NOT NULL DEFAULT '[]'::jsonb,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (program_id, level)
);
CREATE INDEX levels_program_idx ON levels (program_id, sort_order);
CREATE TRIGGER levels_updated_at BEFORE UPDATE ON levels FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE modules (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  level_id          uuid NOT NULL REFERENCES levels(id) ON DELETE CASCADE,
  slug              text NOT NULL CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  title             text NOT NULL,
  summary           text NOT NULL DEFAULT '',
  objectives        jsonb NOT NULL DEFAULT '[]'::jsonb,
  estimated_minutes integer NOT NULL DEFAULT 0,
  standards         jsonb NOT NULL DEFAULT '[]'::jsonb,
  sort_order        integer NOT NULL DEFAULT 0,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (level_id, slug)
);
CREATE INDEX modules_level_idx ON modules (level_id, sort_order);
CREATE TRIGGER modules_updated_at BEFORE UPDATE ON modules FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE lessons (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  module_id     uuid NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  slug          text NOT NULL CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  title         text NOT NULL,
  kind          text NOT NULL DEFAULT 'concept' CHECK (kind IN ('concept','lab','assessment','project','reading')),
  summary       text NOT NULL DEFAULT '',
  content_md    text NOT NULL DEFAULT '',
  video_url     text,
  duration_min  integer NOT NULL DEFAULT 0,
  is_preview    boolean NOT NULL DEFAULT false,
  sort_order    integer NOT NULL DEFAULT 0,
  review_status text NOT NULL DEFAULT 'draft' CHECK (review_status IN ('draft','reviewed')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (module_id, slug)
);
CREATE INDEX lessons_module_idx ON lessons (module_id, sort_order);
CREATE TRIGGER lessons_updated_at BEFORE UPDATE ON lessons FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE lesson_resources (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lesson_id  uuid NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  label      text NOT NULL,
  url        text NOT NULL,
  kind       text NOT NULL DEFAULT 'link' CHECK (kind IN ('pdf','notebook','link','video','dataset','tool','code')),
  sort_order integer NOT NULL DEFAULT 0
);
CREATE INDEX lesson_resources_lesson_idx ON lesson_resources (lesson_id, sort_order);

CREATE TABLE glossary (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id     uuid NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  term           text NOT NULL,
  definition_md  text NOT NULL,
  UNIQUE (program_id, term)
);

-- ---------------------------------------------------------------- assessments

CREATE TABLE quizzes (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  module_id      uuid REFERENCES modules(id) ON DELETE CASCADE,
  level_id       uuid REFERENCES levels(id) ON DELETE CASCADE,
  program_id     uuid REFERENCES programs(id) ON DELETE CASCADE,
  title          text NOT NULL,
  kind           text NOT NULL DEFAULT 'quiz' CHECK (kind IN ('quiz','exam')),
  pass_percent   integer NOT NULL DEFAULT 70 CHECK (pass_percent BETWEEN 1 AND 100),
  max_attempts   integer NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 20),
  time_limit_min integer CHECK (time_limit_min IS NULL OR time_limit_min BETWEEN 1 AND 600),
  sort_order     integer NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CHECK ( (CASE WHEN module_id IS NOT NULL THEN 1 ELSE 0 END)
        + (CASE WHEN level_id IS NOT NULL THEN 1 ELSE 0 END)
        + (CASE WHEN program_id IS NOT NULL THEN 1 ELSE 0 END) = 1 )
);
CREATE INDEX quizzes_module_idx ON quizzes (module_id);
CREATE INDEX quizzes_level_idx ON quizzes (level_id);
CREATE INDEX quizzes_program_idx ON quizzes (program_id);
CREATE TRIGGER quizzes_updated_at BEFORE UPDATE ON quizzes FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE questions (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quiz_id        uuid NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  kind           text NOT NULL CHECK (kind IN ('single_choice','multi_choice','true_false')),
  prompt_md      text NOT NULL,
  explanation_md text NOT NULL DEFAULT '',
  points         integer NOT NULL DEFAULT 1 CHECK (points BETWEEN 1 AND 20),
  bloom          text,
  difficulty     text CHECK (difficulty IN ('easy','medium','hard')),
  standards      jsonb NOT NULL DEFAULT '[]'::jsonb,
  sort_order     integer NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX questions_quiz_idx ON questions (quiz_id, sort_order);
CREATE TRIGGER questions_updated_at BEFORE UPDATE ON questions FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE question_options (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id uuid NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  label       text NOT NULL,
  is_correct  boolean NOT NULL DEFAULT false,
  sort_order  integer NOT NULL DEFAULT 0
);
CREATE INDEX question_options_question_idx ON question_options (question_id, sort_order);

CREATE TABLE quiz_attempts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quiz_id      uuid NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  attempt_no   integer NOT NULL,
  answers      jsonb NOT NULL DEFAULT '{}'::jsonb,
  score        integer,
  max_score    integer,
  passed       boolean,
  started_at   timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz,
  UNIQUE (user_id, quiz_id, attempt_no)
);
CREATE INDEX quiz_attempts_quiz_idx ON quiz_attempts (quiz_id);
CREATE INDEX quiz_attempts_user_idx ON quiz_attempts (user_id, submitted_at DESC);

-- ---------------------------------------------------------------- learning

CREATE TABLE enrollments (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  program_id   uuid NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  source       text NOT NULL DEFAULT 'free' CHECK (source IN ('free','purchase','grant','admin')),
  status       text NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','revoked')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (user_id, program_id)
);
CREATE INDEX enrollments_program_idx ON enrollments (program_id);

CREATE TABLE lesson_progress (
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id    uuid NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  completed_at timestamptz NOT NULL DEFAULT now(),
  seconds_spent integer NOT NULL DEFAULT 0 CHECK (seconds_spent >= 0),
  PRIMARY KEY (user_id, lesson_id)
);
CREATE INDEX lesson_progress_lesson_idx ON lesson_progress (lesson_id);

CREATE TABLE project_submissions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id    uuid NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  attempt_no   integer NOT NULL DEFAULT 1,
  url          text NOT NULL,
  notes        text NOT NULL DEFAULT '',
  status       text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','approved','revision_requested')),
  reviewer_id  uuid REFERENCES users(id) ON DELETE SET NULL,
  review_notes text NOT NULL DEFAULT '',
  submitted_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at  timestamptz,
  UNIQUE (user_id, lesson_id, attempt_no)
);
CREATE INDEX project_submissions_status_idx ON project_submissions (status, submitted_at);

-- ---------------------------------------------------------------- credentials

CREATE TABLE badges (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug           text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  name           text NOT NULL,
  description_md text NOT NULL DEFAULT '',
  criteria_md    text NOT NULL DEFAULT '',
  image_url      text NOT NULL DEFAULT '',
  kind           text NOT NULL DEFAULT 'skill' CHECK (kind IN ('module','skill','level','program','special')),
  rule           jsonb NOT NULL,
  status         text NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published','archived')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER badges_updated_at BEFORE UPDATE ON badges FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE badge_awards (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  badge_id     uuid NOT NULL REFERENCES badges(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  awarded_at   timestamptz NOT NULL DEFAULT now(),
  revoked_at   timestamptz,
  source_ref   text
);
CREATE UNIQUE INDEX badge_awards_unique_active ON badge_awards (user_id, badge_id) WHERE revoked_at IS NULL;
CREATE INDEX badge_awards_user_idx ON badge_awards (user_id);

CREATE TABLE certificates (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  serial          text NOT NULL UNIQUE,
  kind            text NOT NULL CHECK (kind IN ('level','program')),
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  program_id      uuid NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  level_id        uuid REFERENCES levels(id) ON DELETE SET NULL,
  exam_attempt_id uuid REFERENCES quiz_attempts(id) ON DELETE SET NULL,
  payload         jsonb NOT NULL,
  jws             text NOT NULL,
  issued_at       timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz,
  revoked_at      timestamptz,
  revoke_reason   text
);
CREATE INDEX certificates_user_idx ON certificates (user_id);
CREATE INDEX certificates_program_idx ON certificates (program_id);
CREATE UNIQUE INDEX certificates_one_per_level ON certificates (user_id, level_id) WHERE revoked_at IS NULL AND kind = 'level';
CREATE UNIQUE INDEX certificates_one_per_program ON certificates (user_id, program_id) WHERE revoked_at IS NULL AND kind = 'program';

CREATE TABLE xapi_statements (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  verb_id      text NOT NULL,
  verb_display text NOT NULL,
  object_id    text NOT NULL,
  object_name  text NOT NULL DEFAULT '',
  result       jsonb NOT NULL DEFAULT '{}'::jsonb,
  context      jsonb NOT NULL DEFAULT '{}'::jsonb,
  stored_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX xapi_statements_user_idx ON xapi_statements (user_id, stored_at DESC);

-- ---------------------------------------------------------------- commerce (Stripe-ready; free now)

CREATE TABLE orders (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  program_id               uuid NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  provider                 text NOT NULL DEFAULT 'stripe',
  provider_session_id      text UNIQUE,
  provider_payment_intent  text,
  amount_cents             integer NOT NULL CHECK (amount_cents >= 0),
  currency                 char(3) NOT NULL DEFAULT 'USD',
  status                   text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','failed','refunded','cancelled')),
  created_at               timestamptz NOT NULL DEFAULT now(),
  paid_at                  timestamptz
);
CREATE INDEX orders_user_idx ON orders (user_id);

CREATE TABLE stripe_events (
  id           text PRIMARY KEY,
  type         text NOT NULL,
  payload      jsonb NOT NULL,
  processed_at timestamptz,
  error        text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- internships

CREATE TABLE internship_roles (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug             text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  title            text NOT NULL,
  team             text NOT NULL DEFAULT '',
  program_id       uuid REFERENCES programs(id) ON DELETE SET NULL,
  location         text NOT NULL DEFAULT 'Remote',
  work_type        text NOT NULL DEFAULT 'remote' CHECK (work_type IN ('remote','hybrid','onsite')),
  duration         text NOT NULL DEFAULT '',
  stipend          text NOT NULL DEFAULT '',
  description_md   text NOT NULL DEFAULT '',
  requirements_md  text NOT NULL DEFAULT '',
  status           text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','open','closed')),
  sort_order       integer NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER internship_roles_updated_at BEFORE UPDATE ON internship_roles FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE internship_applications (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role_id      uuid NOT NULL REFERENCES internship_roles(id) ON DELETE RESTRICT,
  user_id      uuid REFERENCES users(id) ON DELETE SET NULL,
  name         text NOT NULL,
  email        citext NOT NULL,
  phone        text NOT NULL DEFAULT '',
  portfolio_url text NOT NULL DEFAULT '',
  linkedin_url text NOT NULL DEFAULT '',
  message      text NOT NULL,
  status       text NOT NULL DEFAULT 'new' CHECK (status IN ('new','reviewing','shortlisted','rejected','hired')),
  admin_notes  text NOT NULL DEFAULT '',
  archived     boolean NOT NULL DEFAULT false,
  ip_hash      text,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX applications_status_idx ON internship_applications (archived, status, submitted_at DESC);
CREATE INDEX applications_name_trgm_idx ON internship_applications USING gin (name gin_trgm_ops);
CREATE INDEX applications_email_trgm_idx ON internship_applications USING gin (email gin_trgm_ops);
CREATE TRIGGER internship_applications_updated_at BEFORE UPDATE ON internship_applications FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------- operations

CREATE TABLE notification_outbox (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind           text NOT NULL,
  recipient      text NOT NULL,
  subject        text NOT NULL,
  body_text      text NOT NULL,
  body_html      text NOT NULL,
  dedupe_key     text UNIQUE,
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed','cancelled')),
  attempts       integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  sent_at        timestamptz,
  last_error     text,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX outbox_due_idx ON notification_outbox (next_attempt_at) WHERE status = 'pending';

CREATE TABLE audit_log (
  id          bigserial PRIMARY KEY,
  actor_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  action      text NOT NULL,
  entity_type text,
  entity_id   text,
  data        jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_hash     text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_created_idx ON audit_log (created_at DESC);

CREATE TABLE feedback (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  program_id uuid NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  rating     integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comments   text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, program_id)
);
CREATE TRIGGER feedback_updated_at BEFORE UPDATE ON feedback FOR EACH ROW EXECUTE FUNCTION set_updated_at();
