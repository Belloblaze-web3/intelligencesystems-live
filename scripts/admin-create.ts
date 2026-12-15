import { loadConfig } from '../src/server/config';
import { Database } from '../src/server/db/pool';
import { hashPassword } from '../src/server/lib/crypto';

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function main() {
  const email = (arg('email') ?? process.env.ADMIN_EMAIL)?.toLowerCase();
  const name = arg('name') ?? process.env.ADMIN_NAME ?? 'Academy Admin';
  const role = (arg('role') ?? process.env.ADMIN_ROLE ?? 'owner') as 'owner' | 'admin' | 'instructor';
  const password = arg('password') ?? process.env.ADMIN_PASSWORD ?? process.env.SEED_PASSWORD;
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    throw new Error('Pass --email or set ADMIN_EMAIL.');
  if (!password || password.length < 10)
    throw new Error('Pass --password or set ADMIN_PASSWORD (10+ characters).');
  if (!['owner', 'admin', 'instructor'].includes(role))
    throw new Error('Role must be owner, admin or instructor.');
  const config = loadConfig({
    DATABASE_URL: process.env.DATABASE_URL ?? 'postgres://isa:isa@localhost:5432/isa_dev',
    ...process.env,
  });
  const db = new Database(config);
  try {
    const hash = await hashPassword(password);
    const row = await db.one<{ id: string }>(
      `INSERT INTO users (email, name, role, password_hash, email_verified_at, status) VALUES ($1,$2,$3,$4, now(), 'active')
       ON CONFLICT (email) DO UPDATE SET role = EXCLUDED.role, password_hash = EXCLUDED.password_hash, email_verified_at = COALESCE(users.email_verified_at, now()), status = 'active' RETURNING id`,
      [email, name, role, hash],
    );
    console.log(`Account ${email} is ${role} (id ${row!.id}).`);
  } finally {
    await db.close();
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
