import { z } from 'zod';

const bool = (fallback: boolean) =>
  z
    .string()
    .optional()
    .transform((value) =>
      value === undefined ? fallback : ['1', 'true', 'yes', 'on'].includes(value.toLowerCase()),
    );

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    HOST: z.string().default('0.0.0.0'),
    APP_ORIGIN: z.string().url().default('http://localhost:5173'),
    DATABASE_URL: z.string().optional(),
    PG_SSL_MODE: z.enum(['disable', 'require', 'verify-full']).optional(),
    PG_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
    APP_SECRET: z.string().min(16).optional(),
    TRUST_PROXY: bool(true),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    MAIL_DRIVER: z.enum(['console', 'memory', 'resend', 'smtp']).optional(),
    MAIL_FROM: z.string().optional(),
    MAIL_REPLY_TO: z.string().optional(),
    SUPPORT_EMAIL: z.string().default('internships@intelligencesystems.in'),
    ADMIN_NOTIFICATION_TO: z.string().optional(),
    RESEND_API_KEY: z.string().optional(),
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    SMTP_SECURE: bool(false),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    STRIPE_SECRET_KEY: z.string().optional(),
    STRIPE_WEBHOOK_SECRET: z.string().optional(),
    CREDENTIAL_SIGNING_JWK: z.string().optional(),
    RATE_LIMIT_DISABLED: bool(false),
    ENABLE_REGISTRATIONS: bool(true),
    CONTENT_BETA_BANNER: bool(true),
    /** Import content/ programs on boot when the database has no programs yet (handy on Render, which has no shell on free). */
    SEED_ON_BOOT: bool(false),
    WEB_DIST_DIR: z.string().default('web/dist'),
    MIGRATIONS_DIR: z.string().default('migrations'),
    /** Test-only: exposes /api/v1/test/* helpers. Never allowed in production. */
    TEST_HOOKS_TOKEN: z.string().optional(),
    SEED_PASSWORD: z.string().optional(),
    /** First-boot owner account; only used when no owner exists. Remove after first deployment. */
    BOOTSTRAP_OWNER_EMAIL: z.string().email().optional(),
    BOOTSTRAP_OWNER_PASSWORD: z.string().min(10).optional(),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      if (!env.DATABASE_URL)
        ctx.addIssue({
          code: 'custom',
          path: ['DATABASE_URL'],
          message: 'DATABASE_URL is required in production.',
        });
      if (!env.APP_SECRET || env.APP_SECRET.length < 32) {
        ctx.addIssue({
          code: 'custom',
          path: ['APP_SECRET'],
          message: 'APP_SECRET must be at least 32 characters in production.',
        });
      }
      if (env.APP_ORIGIN.startsWith('http://')) {
        ctx.addIssue({
          code: 'custom',
          path: ['APP_ORIGIN'],
          message: 'APP_ORIGIN must use https:// in production.',
        });
      }
      if (env.TEST_HOOKS_TOKEN)
        ctx.addIssue({
          code: 'custom',
          path: ['TEST_HOOKS_TOKEN'],
          message: 'TEST_HOOKS_TOKEN is not allowed in production.',
        });
    }
  });

export type AppConfig = ReturnType<typeof loadConfig>;

/**
 * Hosting dashboards (Render, Heroku, …) "unset" a variable by saving it as an empty string.
 * Treat blank values as absent so clearing BOOTSTRAP_OWNER_EMAIL cannot crash boot validation.
 */
function withoutBlankValues(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const cleaned: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(source)) {
    if (typeof value === 'string' && value.trim() === '') continue;
    cleaned[key] = value;
  }
  return cleaned;
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env) {
  const parsed = envSchema.safeParse(withoutBlankValues(source));
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('\n  ');
    throw new Error(`Invalid environment configuration:\n  ${details}`);
  }
  const env = parsed.data;
  const isProd = env.NODE_ENV === 'production';
  const isTest = env.NODE_ENV === 'test';
  const pgSslMode = env.PG_SSL_MODE ?? (isProd ? 'require' : 'disable');
  const appSecret = env.APP_SECRET ?? 'development-only-secret-change-me-000000';
  const mailDriver =
    env.MAIL_DRIVER ??
    (isTest ? 'memory' : env.RESEND_API_KEY ? 'resend' : env.SMTP_HOST ? 'smtp' : 'console');
  const supportEmail = env.SUPPORT_EMAIL;
  return {
    nodeEnv: env.NODE_ENV,
    isProd,
    isTest,
    port: env.PORT,
    host: env.HOST,
    appOrigin: env.APP_ORIGIN.replace(/\/$/, ''),
    appHost: (() => {
      try {
        return new URL(env.APP_ORIGIN).host;
      } catch {
        return 'localhost';
      }
    })(),
    databaseUrl: env.DATABASE_URL,
    pgSslMode,
    pgPoolMax: env.PG_POOL_MAX,
    appSecret,
    trustProxy: env.TRUST_PROXY,
    logLevel: isTest ? 'silent' : env.LOG_LEVEL,
    mail: {
      driver: mailDriver,
      from: env.MAIL_FROM ?? 'Intelligence Systems Academy <no-reply@intelligencesystems.in>',
      replyTo: env.MAIL_REPLY_TO,
      supportEmail,
      notificationTo: env.ADMIN_NOTIFICATION_TO ?? supportEmail,
      resendApiKey: env.RESEND_API_KEY,
      smtp: {
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_SECURE,
        user: env.SMTP_USER,
        pass: env.SMTP_PASS,
      },
    },
    stripe: {
      secretKey: env.STRIPE_SECRET_KEY,
      webhookSecret: env.STRIPE_WEBHOOK_SECRET,
      enabled: Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET),
    },
    credentialSigningJwk: env.CREDENTIAL_SIGNING_JWK,
    seedOnBoot: env.SEED_ON_BOOT,
    rateLimitDisabled: env.RATE_LIMIT_DISABLED,
    enableRegistrations: env.ENABLE_REGISTRATIONS,
    contentBetaBanner: env.CONTENT_BETA_BANNER,
    webDistDir: env.WEB_DIST_DIR,
    migrationsDir: env.MIGRATIONS_DIR,
    testHooksToken: env.TEST_HOOKS_TOKEN,
    seedPassword: env.SEED_PASSWORD,
    bootstrapOwnerEmail: env.BOOTSTRAP_OWNER_EMAIL,
    bootstrapOwnerPassword: env.BOOTSTRAP_OWNER_PASSWORD,
  };
}
