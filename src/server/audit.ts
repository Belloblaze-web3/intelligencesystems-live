import type { FastifyRequest } from 'fastify';
import type { Database } from './db/pool';
import { XAPI_VERBS } from '../shared/constants';

export interface AuditEntry {
  actorId: string | null;
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  data?: Record<string, unknown>;
  ipHash?: string | null;
}

/** Writes an audit entry. Failures are logged but never break the request. */
export async function audit(db: Database, entry: AuditEntry): Promise<void> {
  try {
    await db.query(
      'INSERT INTO audit_log (actor_id, action, entity_type, entity_id, data, ip_hash) VALUES ($1,$2,$3,$4,$5,$6)',
      [
        entry.actorId,
        entry.action,
        entry.entityType ?? null,
        entry.entityId ?? null,
        JSON.stringify(entry.data ?? {}),
        entry.ipHash ?? null,
      ],
    );
  } catch (error) {
    console.error('Audit log write failed:', (error as Error).message);
  }
}

export function auditFromRequest(
  db: Database,
  req: FastifyRequest,
  action: string,
  entityType?: string | null,
  entityId?: string | null,
  data?: Record<string, unknown>,
) {
  return audit(db, {
    actorId: req.user?.id ?? null,
    action,
    entityType,
    entityId,
    data,
    ipHash: req.clientIpHash,
  });
}

type Verb = keyof typeof XAPI_VERBS;

export interface StatementInput {
  userId: string;
  verb: Verb;
  objectId: string;
  objectName: string;
  result?: Record<string, unknown>;
  context?: Record<string, unknown>;
}

const verbDisplay: Record<Verb, string> = {
  completed: 'completed',
  passed: 'passed',
  experienced: 'experienced',
  achieved: 'achieved',
};

/** Stores an xAPI (Experience API 1.0.3) statement for interoperability and audit. */
export async function recordStatement(db: Database, statement: StatementInput): Promise<void> {
  try {
    await db.query(
      `INSERT INTO xapi_statements (user_id, verb_id, verb_display, object_id, object_name, result, context) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [
        statement.userId,
        XAPI_VERBS[statement.verb],
        verbDisplay[statement.verb],
        statement.objectId,
        statement.objectName,
        JSON.stringify(statement.result ?? {}),
        JSON.stringify(statement.context ?? {}),
      ],
    );
  } catch (error) {
    console.error('xAPI statement write failed:', (error as Error).message);
  }
}
