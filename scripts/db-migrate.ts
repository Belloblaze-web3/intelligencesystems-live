import path from 'node:path';
import { loadConfig } from '../src/server/config';
import { Database } from '../src/server/db/pool';
import { migrate, migrationStatus } from '../src/server/db/migrate';

async function main() {
  const config = loadConfig({
    DATABASE_URL: process.env.DATABASE_URL ?? 'postgres://isa:isa@localhost:5432/isa_dev',
    ...process.env,
  });
  const db = new Database(config);
  try {
    const status = await migrationStatus(db, path.resolve(config.migrationsDir));
    console.log(
      `Applied migrations: ${status.applied}. Pending: ${status.pending.length ? status.pending.join(', ') : 'none'}.`,
    );
    const result = await migrate(db, path.resolve(config.migrationsDir), (message) => console.log(message));
    console.log(
      `Migrations applied: ${result.applied.length ? result.applied.join(', ') : 'none (up to date)'}`,
    );
  } finally {
    await db.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exit(1);
});
