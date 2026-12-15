import { loadConfig } from './config';
import { buildApp } from './app';
import { Database } from './db/pool';
import { migrate } from './db/migrate';
import { hashPassword } from './lib/crypto';
import { seedContent } from './content/seed';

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

  app.ctx.outbox.start();
  await app.listen({ port: config.port, host: config.host });
  log.info({ port: config.port }, 'Intelligence Systems Academy API listening');

  let closing = false;
  const close = async () => {
    if (closing) return;
    closing = true;
    log.info('Shutting down');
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
