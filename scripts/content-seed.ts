import { loadConfig } from '../src/server/config';
import { Database } from '../src/server/db/pool';
import { hashPassword } from '../src/server/lib/crypto';
import { seedContent } from '../src/server/content/seed';
import type { ProgramStatus } from '../src/shared/constants';

/**
 * Import content/programs/*.yaml, content/badges/special.yaml and content/internships.yaml.
 * Flags: --draft (import as draft, default), --published (publish), --review, --reviewed (mark lessons reviewed), --demo (dev only: demo users).
 */
async function main() {
  const args = process.argv.slice(2);
  const status: ProgramStatus = args.includes('--published')
    ? 'published'
    : args.includes('--review')
      ? 'review'
      : args.includes('--draft')
        ? 'draft'
        : ((process.env.SEED_STATUS as ProgramStatus | undefined) ?? 'draft');
  const reviewed = args.includes('--reviewed') || process.env.SEED_REVIEWED === 'true';
  const config = loadConfig({
    DATABASE_URL: process.env.DATABASE_URL ?? 'postgres://isa:isa@localhost:5432/isa_dev',
    ...process.env,
  });
  const db = new Database(config);
  try {
    const usersOnly = args.includes('--users-only');
    const result = usersOnly
      ? { programs: 0, lessons: 0, specialBadges: 0, internships: 0 }
      : await seedContent(db, { status, reviewed });
    console.log(
      `Programs: ${result.programs}, lessons: ${result.lessons}, special badges: ${result.specialBadges}, internships: ${result.internships} (status: ${status}${reviewed ? ', reviewed' : ''})`,
    );

    if (args.includes('--demo')) {
      const password = process.env.SEED_PASSWORD ?? 'Learner-demo-2026!';
      if (!config.isProd) {
        const hash = await hashPassword(password);
        for (const [email, name, role] of [
          ['learner@example.com', 'Demo Learner', 'learner'],
          ['instructor@example.com', 'Demo Instructor', 'instructor'],
        ] as const) {
          await db.query(
            'INSERT INTO users (email, name, role, password_hash, email_verified_at) VALUES ($1,$2,$3,$4, now()) ON CONFLICT (email) DO NOTHING',
            [email, name, role, hash],
          );
        }
        console.log(`Demo users: learner@example.com and instructor@example.com (password: ${password})`);
      }
    }
  } finally {
    await db.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exit(1);
});
