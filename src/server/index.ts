import { loadConfig } from './config';
import { buildApp } from './app';
import { Database } from './db/pool';
import { migrate } from './db/migrate';
import { hashPassword } from './lib/crypto';
import { seedContent } from './content/seed';
import { contentHash } from './content/hash';
import { purgeOldAnalytics } from './lib/analytics';
import { linkCourseProducts } from './modules/selar';

export async function start(): Promise<{ close: () => Promise<void> }> {
  const config = loadConfig();
  const db = new Database(config);
  const app = await buildApp({ config, db });
  const log = app.log;

  log.info({ driver: app.ctx.mailer.name, nodeEnv: config.nodeEnv }, 'Mail driver selected');
  const result = await migrate(db, config.migrationsDir, (message) => log.info(message));
  log.info(
    { applied: result.applied, alreadyApplied: result.alreadyApplied },
    'Database migrations up to date',
  );
  await app.ctx.credentials.init();

  if (config.isProd && config.bootstrapOwnerEmail)
    log.warn(
      'BOOTSTRAP_OWNER_EMAIL is still set. Once your owner account exists, remove BOOTSTRAP_OWNER_EMAIL and BOOTSTRAP_OWNER_PASSWORD from the hosting environment.',
    );
  if (config.isProd && !config.stripe.enabled)
    log.warn(
      'Stripe is not configured (STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET). Courses stay free and Pro/cohort checkout is disabled.',
    );
  if (config.isProd && config.mail.driver === 'console')
    log.warn(
      'MAIL_DRIVER is console: no email is delivered in production. Set RESEND_API_KEY and a verified MAIL_FROM domain.',
    );
  if (config.isProd && config.requireStaffMfa)
    log.info('REQUIRE_STAFF_MFA is on: staff accounts must enrol in MFA.');

  // First-boot owner account. Only runs when no owner exists; remove the variables afterwards.
  if (config.bootstrapOwnerEmail && config.bootstrapOwnerPassword) {
    const owners = await db.count("SELECT count(*) FROM users WHERE role = 'owner'");
    if (owners === 0) {
      const hash = await hashPassword(config.bootstrapOwnerPassword);
      await db.query(
        "INSERT INTO users (email, name, role, password_hash, email_verified_at, status) VALUES ($1,$2,'owner',$3, now(), 'active') ON CONFLICT (email) DO UPDATE SET role = 'owner', password_hash = EXCLUDED.password_hash, email_verified_at = COALESCE(users.email_verified_at, now())",
        [config.bootstrapOwnerEmail.toLowerCase(), 'Academy Owner', hash],
      );
      log.warn('Created the first owner account from BOOTSTRAP_OWNER_EMAIL. Remove that variable now.');
    }
  }

  if (config.seedOnBoot) {
    const programs = await db.count('SELECT count(*) FROM programs');
    if (programs === 0) {
      log.info('SEED_ON_BOOT is set and no programs exist: importing content/');
      const seeded = await seedContent(db, { status: 'published', log: (message) => log.info(message) });
      log.info({ programs: seeded.programs, lessons: seeded.lessons }, 'Content import finished');
    }
  }

  if (config.contentSyncOnBoot) {
    try {
      const hash = contentHash();
      const row = await db.query<{ content_hash: string }>(
        'SELECT content_hash FROM content_sync WHERE id = 1',
      );
      const programs = await db.count('SELECT count(*) FROM programs');
      if (programs > 0 && row.rows[0]?.content_hash !== hash) {
        log.info(
          { changed: Boolean(row.rows[0]) },
          'content/ changed: re-importing published programs (admin edits to lessons are overwritten; review flags are kept)',
        );
        const synced = await seedContent(db, {
          status: 'published',
          preserveReview: true,
          log: (message) => log.info(message),
        });
        log.info({ programs: synced.programs, lessons: synced.lessons }, 'Content sync finished');
      }
      if (row.rows[0]?.content_hash !== hash) {
        await db.query(
          'INSERT INTO content_sync (id, content_hash, synced_at) VALUES (1,$1,now()) ON CONFLICT (id) DO UPDATE SET content_hash=EXCLUDED.content_hash, synced_at=now()',
          [hash],
        );
      }
    } catch (error) {
      log.error({ err: error }, 'Content sync failed; the previous content stays in place');
    }
  }

  // Content sync (or a fresh seed) may add programs that already have a Selar product row: link them.
  try {
    const linked = await linkCourseProducts(db);
    if (linked) log.info({ linked }, 'Linked Selar course products to their programs');
  } catch (error) {
    log.error({ err: error }, 'Linking Selar course products failed');
  }

  // Analytics retention: purge old first-party events at boot and once a day (privacy-by-design).
  const purge = () =>
    purgeOldAnalytics(db, config.analyticsRetentionDays)
      .then((deleted) => deleted && log.info({ deleted }, 'Purged expired analytics events'))
      .catch(() => undefined);
  void purge();
  const purgeTimer = setInterval(() => void purge(), 24 * 60 * 60 * 1000);
  purgeTimer.unref();

  app.ctx.outbox.start();
  await app.listen({ port: config.port, host: config.host });
  log.info({ port: config.port }, 'Intelligence Systems Academy API listening');

  let closing = false;
  const close = async () => {
    if (closing) return;
    closing = true;
    log.info('Shutting down');
    clearInterval(purgeTimer);
    await app.close().catch(() => undefined);
    await db.close().catch(() => undefined);
  };
  process.once('SIGTERM', () => void close().then(() => process.exit(0)));
  process.once('SIGINT', () => void close().then(() => process.exit(0)));
  return { close };
}

if (require.main === module) {
  start().catch((error) => {
    console.error('Failed to start server:', error);
    process.exit(1);
  });
}
