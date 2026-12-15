import type { Database } from '../db/pool';
import type { UserRow } from '../types';

export async function getUserByEmail(db: Database, email: string): Promise<UserRow | null> {
  return db.one<UserRow>('SELECT * FROM users WHERE email = $1', [email.toLowerCase()]);
}

export async function getUserById(db: Database, id: string): Promise<UserRow | null> {
  return db.one<UserRow>('SELECT * FROM users WHERE id = $1', [id]);
}
