import path from 'node:path';
import { loadConfig } from '../src/server/config';
import { Database } from '../src/server/db/pool';
import { migrate } from '../src/server/db/migrate';

async function main() {
  const config = loadConfig({
    DATABASE_URL: process.env.DATABASE_URL ?? 'postgres://isa:isa@localhost:5432/isa_dev',
    ...process.env,
  });
  if (config.isProd) throw new Error('db:reset refuses to run with NODE_ENV=production.');
  const db = new Database(config);
  try {
    console.log('Dropping and recreating schema public ...');
    await db.query('DROP SCHEMA public CASCADE');
    await db.query('CREATE SCHEMA public');
    const result = await migrate(db, path.resolve(config.migrationsDir), (message) => console.log(message));
    console.log(`Reset complete. Applied: ${result.applied.join(', ')}`);
  } finally {
    await db.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exit(1);
});
