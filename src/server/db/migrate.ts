import { readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import type { Database } from './pool';

const MIGRATION_FILE = /^(\d{3})_([a-z0-9_]+)\.sql$/;
const ADVISORY_LOCK_ID = 2_026_121_500;

export interface MigrationResult {
  applied: string[];
  alreadyApplied: number;
}

function checksum(sql: string): string {
  return createHash('sha256').update(sql.replace(/\r\n/g, '\n')).digest('hex');
}

/** Applies every pending `NNN_name.sql` migration exactly once, in order, under an advisory lock. */
export async function migrate(
  db: Database,
  directory: string,
  log: (message: string) => void = () => undefined,
): Promise<MigrationResult> {
  const files = (await readdir(directory)).filter((file) => MIGRATION_FILE.test(file)).sort();
  if (!files.length) throw new Error(`No migration files found in ${directory}`);

  const client = await db.pool.connect();
  const applied: string[] = [];
  try {
    await client.query('SELECT pg_advisory_lock($1)', [ADVISORY_LOCK_ID]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version integer PRIMARY KEY,
        name text NOT NULL,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    const existing = await client.query<{ version: number; name: string; checksum: string }>(
      'SELECT version, name, checksum FROM schema_migrations',
    );
    const appliedVersions = new Map(existing.rows.map((row) => [row.version, row]));

    for (const file of files) {
      const match = MIGRATION_FILE.exec(file);
      if (!match) continue;
      const version = Number(match[1]);
      const name = match[2];
      const sql = await readFile(path.join(directory, file), 'utf8');
      const sum = checksum(sql);
      const previous = appliedVersions.get(version);
      if (previous) {
        if (previous.checksum !== sum) {
          throw new Error(
            `Migration ${file} changed after it was applied (checksum mismatch). Create a new migration instead.`,
          );
        }
        continue;
      }
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (version, name, checksum) VALUES ($1,$2,$3)', [
          version,
          name,
          sum,
        ]);
        await client.query('COMMIT');
        applied.push(file);
        log(`Applied migration ${file}`);
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw new Error(`Migration ${file} failed: ${(error as Error).message}`, { cause: error });
      }
    }
    return { applied, alreadyApplied: existing.rowCount ?? 0 };
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [ADVISORY_LOCK_ID]).catch(() => undefined);
    client.release();
  }
}

export async function migrationStatus(
  db: Database,
  directory: string,
): Promise<{ applied: number; pending: string[] }> {
  const files = (await readdir(directory)).filter((file) => MIGRATION_FILE.test(file)).sort();
  const result = await db
    .query<{ version: number }>('SELECT version FROM schema_migrations')
    .catch(() => ({ rows: [] as { version: number }[] }));
  const appliedVersions = new Set(result.rows.map((row) => row.version));
  const pending = files.filter((file) => {
    const match = MIGRATION_FILE.exec(file);
    return match ? !appliedVersions.has(Number(match[1])) : false;
  });
  return { applied: appliedVersions.size, pending };
}
