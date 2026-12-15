import type { FastifyBaseLogger } from 'fastify';
import type { AppConfig } from './config';
import type { Database } from './db/pool';
import type { MailDriver, OutboxWorker } from './mail/mailer';
import type { CredentialService } from './modules/credentials';
import type { Role, UserStatus, BadgeRuleType } from '../shared/constants';
import type { Stripe } from 'stripe';

export interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string | null;
  role: Role;
  status: UserStatus;
  email_verified_at: Date | null;
  handle: string | null;
  public_profile: boolean;
  failed_login_count: number;
  locked_until: Date | null;
  last_login_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface SessionRow {
  token_hash: string;
  user_id: string;
  csrf_token: string;
  created_at: Date;
  expires_at: Date;
  last_seen_at: Date;
  ip_hash: string | null;
  user_agent: string | null;
}

export interface BadgeRule {
  type: BadgeRuleType;
  lessonId?: string;
  moduleId?: string;
  quizId?: string;
  levelId?: string;
  programId?: string;
}

export interface AppContext {
  config: AppConfig;
  db: Database;
  mailer: MailDriver;
  outbox: OutboxWorker;
  credentials: CredentialService;
  stripe: Stripe | null;
  log: FastifyBaseLogger;
  /** Resolved absolute path of the built web client, or null when only the API is running. */
  webDistDir: string | null;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: UserRow | null;
    sessionRow: SessionRow | null;
    clientIpHash: string;
    loadSession(): Promise<{ user: UserRow; session: SessionRow } | null>;
  }
  interface FastifyInstance {
    ctx: AppContext;
  }
}
