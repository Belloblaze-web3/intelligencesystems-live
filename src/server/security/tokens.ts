import type { Database } from '../db/pool';
import { randomToken, sha256Hex } from '../lib/crypto';

export type TokenKind = 'verify_email' | 'reset_password' | 'invite';

export const TOKEN_TTL_MS: Record<TokenKind, number> = {
  verify_email: 24 * 60 * 60 * 1000,
  reset_password: 60 * 60 * 1000,
  invite: 72 * 60 * 60 * 1000,
};

/** Creates a single-use token; the raw value is returned once and only its SHA-256 hash is stored. */
export async function issueToken(db: Database, userId: string, kind: TokenKind): Promise<string> {
  const raw = randomToken(32);
  await db.query('DELETE FROM email_tokens WHERE user_id = $1 AND kind = $2 AND used_at IS NULL', [
    userId,
    kind,
  ]);
  await db.query(
    "INSERT INTO email_tokens (user_id, kind, token_hash, expires_at) VALUES ($1,$2,$3, now() + ($4 * interval '1 millisecond'))",
    [userId, kind, sha256Hex(raw), TOKEN_TTL_MS[kind]],
  );
  return raw;
}

export interface TokenLookup {
  id: string;
  userId: string;
}

export async function findToken(
  db: Database,
  rawToken: string,
  kind: TokenKind,
): Promise<TokenLookup | null> {
  if (!rawToken || rawToken.length > 300) return null;
  const row = await db.one<{ id: string; user_id: string }>(
    `SELECT id, user_id FROM email_tokens WHERE token_hash = $1 AND kind = $2 AND used_at IS NULL AND expires_at > now()`,
    [sha256Hex(rawToken), kind],
  );
  return row ? { id: row.id, userId: row.user_id } : null;
}

export async function consumeToken(db: Database, tokenId: string): Promise<void> {
  await db.query('UPDATE email_tokens SET used_at = now() WHERE id = $1', [tokenId]);
}
