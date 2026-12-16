import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import compress from '@fastify/compress';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Stripe from 'stripe';
import type { AppConfig } from './config';
import type { AppContext } from './types';
import { Database } from './db/pool';
import { registerErrorHandler } from './lib/errors';
import { createMailDriver, OutboxWorker, type MailDriver } from './mail/mailer';
import { CredentialService } from './modules/credentials';
import { registerSecurity } from './security/sessions';
import { authRoutes } from './modules/auth';
import { meRoutes } from './modules/me';
import { catalogRoutes } from './modules/catalog';
import { learningRoutes } from './modules/learning';
import { quizRoutes } from './modules/quizzes';
import { internshipRoutes } from './modules/internships';
import { paymentsRoutes } from './modules/payments';
import { billingRoutes, adminBillingRoutes } from './modules/billing';
import { cohortRoutes, adminCohortRoutes } from './modules/cohorts';
import { employerRoutes, adminPartnerRoutes } from './modules/employers';
import { coachRoutes } from './modules/coach';
import { mfaRoutes } from './modules/mfa';
import { usdtRoutes, adminUsdtRoutes } from './modules/usdt';
import { headFor, renderHeadHtml, robotsTxt, sitemapXml } from './modules/seo';
import { adminRoutes } from './modules/admin';
import { adminContentRoutes } from './modules/admin-content';
import { selarRoutes, adminSelarRoutes } from './modules/selar';
import { testRoutes } from './modules/test';

export interface BuildAppOptions {
  config: AppConfig;
  db?: Database;
  mailer?: MailDriver;
  /** Explicit web client directory (defaults to config.webDistDir when it exists). */
  webDistDir?: string | null;
}

/** Creates the application context: database pool, mail driver, outbox worker, credential signer and Stripe client. */
export function createContext(
  config: AppConfig,
  overrides: { db?: Database; mailer?: MailDriver; log?: AppContext['log'] } = {},
): AppContext {
  const log =
    overrides.log ??
    ({
      info: () => undefined,
      warn: () => undefined,
      error: () => undefined,
      debug: () => undefined,
    } as unknown as AppContext['log']);
  const db = overrides.db ?? new Database(config);
  const mailer = overrides.mailer ?? createMailDriver(config, (message) => log.info(message));
  const outbox = new OutboxWorker(
    db,
    mailer,
    (message) => log.warn(message),
    config.isTest ? { intervalMs: 200, maxAttempts: 3 } : {},
  );
  const credentials = new CredentialService(config);
  const stripe = config.stripe.secretKey ? new Stripe(config.stripe.secretKey) : null;
  return { config, db, mailer, outbox, credentials, stripe, log, webDistDir: null };
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const { config } = options;
  const ctx = createContext(config, { db: options.db, mailer: options.mailer });
  const webDistDir =
    options.webDistDir !== undefined
      ? options.webDistDir
      : existsSync(path.resolve(config.webDistDir, 'index.html'))
        ? path.resolve(config.webDistDir)
        : null;
  ctx.webDistDir = webDistDir;

  const app = Fastify({
    logger: config.isTest
      ? false
      : {
          level: config.logLevel,
          redact: [
            'req.headers.authorization',
            'req.headers.cookie',
            'req.headers["x-test-token"]',
            'req.headers["stripe-signature"]',
            'req.headers["x-csrf-token"]',
          ],
        },
    trustProxy: config.trustProxy,
    bodyLimit: 1_048_576,
    disableRequestLogging: config.isTest,
    requestIdHeader: 'x-request-id',
    genReqId: () => crypto.randomUUID(),
  });
  app.decorate('ctx', ctx);
  ctx.log = app.log;
  app.addHook('onClose', async () => {
    ctx.outbox.stop();
  });

  await app.register(helmet, {
    contentSecurityPolicy: config.isProd
      ? {
          directives: {
            defaultSrc: ["'self'"],
            baseUri: ["'self'"],
            scriptSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
            imgSrc: ["'self'", 'data:', 'blob:'],
            fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
            connectSrc: ["'self'"],
            frameSrc: [
              'https://www.youtube.com',
              'https://www.youtube-nocookie.com',
              'https://player.vimeo.com',
            ],
            objectSrc: ["'none'"],
            formAction: ["'self'"],
            frameAncestors: ["'none'"],
            upgradeInsecureRequests: [],
          },
        }
      : false,
    crossOriginEmbedderPolicy: false,
    strictTransportSecurity: config.isProd
      ? { maxAge: 31_536_000, includeSubDomains: true, preload: false }
      : false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  });
  // @fastify/helmet does not expose helmet's permissionsPolicy option; set it directly.
  app.addHook('onRequest', async (_req, reply) => {
    reply.header(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()',
    );
  });
  await app.register(cookie);
  await app.register(rateLimit, {
    global: !config.rateLimitDisabled,
    max: config.rateLimitDisabled ? 1_000_000 : 300,
    timeWindow: '1 minute',
    keyGenerator: (req) => req.ip,
    allowList: (req) => config.rateLimitDisabled || req.url === '/healthz' || req.url === '/readyz',
    errorResponseBuilder: () => ({
      error: { code: 'rate_limited', message: 'Too many requests. Please wait a moment and try again.' },
    }),
  });
  await app.register(compress, { global: true, threshold: 1024 });

  registerSecurity(app, ctx.db, config);

  app.addHook('onSend', async (req, reply, payload) => {
    if (req.url.startsWith('/api/')) reply.header('cache-control', 'no-store');
    reply.header('x-content-type-options', 'nosniff');
    return payload;
  });

  registerErrorHandler(app, { notFound: !ctx.webDistDir });

  /* ------------------------------------------------------------------ health */

  app.get('/healthz', async () => ({ status: 'ok', version: process.env.npm_package_version ?? '2.0.0' }));
  app.get('/readyz', async (_req, reply) => {
    const dbOk = await ctx.db.ping();
    if (!dbOk) return reply.code(503).send({ status: 'unavailable', database: false });
    return { status: 'ready', database: true, mail: ctx.mailer.name };
  });

  /* ------------------------------------------------------------------ API */

  await app.register(authRoutes, { prefix: '/api/v1/auth' });
  await app.register(catalogRoutes, { prefix: '/api/v1' });
  await app.register(meRoutes, { prefix: '/api/v1' });
  await app.register(learningRoutes, { prefix: '/api/v1' });
  await app.register(quizRoutes, { prefix: '/api/v1' });
  await app.register(internshipRoutes, { prefix: '/api/v1' });
  await app.register(paymentsRoutes, { prefix: '/api/v1' });
  await app.register(billingRoutes, { prefix: '/api/v1' });
  await app.register(cohortRoutes, { prefix: '/api/v1' });
  await app.register(employerRoutes, { prefix: '/api/v1' });
  await app.register(coachRoutes, { prefix: '/api/v1' });
  await app.register(mfaRoutes, { prefix: '/api/v1/me/mfa' });
  await app.register(usdtRoutes, { prefix: '/api/v1' });
  await app.register(adminContentRoutes, { prefix: '/api/v1/admin' });
  await app.register(adminRoutes, { prefix: '/api/v1/admin' });
  await app.register(adminBillingRoutes, { prefix: '/api/v1/admin' });
  await app.register(adminCohortRoutes, { prefix: '/api/v1/admin' });
  await app.register(adminPartnerRoutes, { prefix: '/api/v1/admin' });
  await app.register(adminUsdtRoutes, { prefix: '/api/v1/admin' });
  await app.register(selarRoutes, { prefix: '/api/v1' });
  await app.register(adminSelarRoutes, { prefix: '/api/v1/admin' });
  if (config.testHooksToken && !config.isProd) await app.register(testRoutes, { prefix: '/api/v1/test' });

  /* ------------------------------------------------------------------ static files and SPA */

  const badgesDir = path.resolve('public/badges');
  if (existsSync(badgesDir)) {
    await app.register(fastifyStatic, {
      root: badgesDir,
      prefix: '/badges/',
      decorateReply: false,
      cacheControl: true,
      maxAge: '7d',
    });
  }
  if (webDistDir) {
    app.get('/robots.txt', async (_req, reply) => {
      reply
        .header('content-type', 'text/plain; charset=utf-8')
        .header('cache-control', 'public, max-age=3600');
      return robotsTxt(ctx);
    });
    app.get('/sitemap.xml', async (_req, reply) => {
      reply
        .header('content-type', 'application/xml; charset=utf-8')
        .header('cache-control', 'public, max-age=300');
      return sitemapXml(ctx);
    });
    await app.register(fastifyStatic, {
      root: webDistDir,
      prefix: '/',
      wildcard: false,
      decorateReply: true,
      setHeaders(res: unknown, filePath: string) {
        const headers = res as { header(name: string, value: string): unknown };
        if (filePath.includes(`${path.sep}assets${path.sep}`))
          headers.header('cache-control', 'public, max-age=31536000, immutable');
        else headers.header('cache-control', 'no-cache');
      },
    });
    let indexHtml: string | null = null;
    const loadIndex = async () => (indexHtml ??= await readFile(path.join(webDistDir, 'index.html'), 'utf8'));
    app.setNotFoundHandler(async (req, reply) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return reply.code(404).send({ error: { code: 'not_found', message: 'Not found.' } });
      }
      if (req.url.startsWith('/api/'))
        return reply
          .code(404)
          .send({ error: { code: 'not_found', message: 'That API route does not exist.' } });
      if (!String(req.headers.accept ?? '').includes('text/html'))
        return reply.code(404).send({ error: { code: 'not_found', message: 'Not found.' } });
      reply.header('cache-control', 'no-cache').header('content-type', 'text/html; charset=utf-8');
      const pathname = String(req.url).split('?')[0] ?? '/';
      const head = await headFor(ctx, pathname);
      return renderHeadHtml(await loadIndex(), head, ctx, pathname);
    });
  }

  return app;
}
