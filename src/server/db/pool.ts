import pg from 'pg';
import type { AppConfig } from '../config';

const { Pool } = pg;

export type DbClient = Pick<pg.PoolClient, 'query'>;

export class Database {
  readonly pool: pg.Pool;

  constructor(config: Pick<AppConfig, 'databaseUrl' | 'pgSslMode' | 'pgPoolMax'>) {
    if (!config.databaseUrl) throw new Error('DATABASE_URL is not configured.');
    const ssl =
      config.pgSslMode === 'disable'
        ? false
        : config.pgSslMode === 'verify-full'
          ? { rejectUnauthorized: true }
          : { rejectUnauthorized: false };
    this.pool = new Pool({
      connectionString: config.databaseUrl,
      ssl,
      max: config.pgPoolMax,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      application_name: 'intelligence-systems-academy',
    });
    this.pool.on('error', (error) => {
      // Idle-client errors must never crash the process.
      console.error('PostgreSQL pool error:', error.message);
    });
  }

  query<R extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    params: unknown[] = [],
  ): Promise<pg.QueryResult<R>> {
    return this.pool.query<R>(text, params as never[]);
  }

  async many<R extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    params: unknown[] = [],
  ): Promise<R[]> {
    const result = await this.query<R>(text, params);
    return result.rows;
  }

  async one<R extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    params: unknown[] = [],
  ): Promise<R | null> {
    const result = await this.query<R>(text, params);
    return result.rows[0] ?? null;
  }

  async count(text: string, params: unknown[] = []): Promise<number> {
    const row = await this.one<{ count: string }>(text, params);
    return row ? Number(row.count) : 0;
  }

  /** Runs `fn` in a transaction; rolls back on error. */
  async withTx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async ping(): Promise<boolean> {
    try {
      await this.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
