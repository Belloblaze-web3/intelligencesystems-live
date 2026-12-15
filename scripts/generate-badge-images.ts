import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/server/config';
import { Database } from '../src/server/db/pool';
import { badgeSvg } from '../src/server/content/badge-images';

async function main() {
  const config = loadConfig({
    DATABASE_URL: process.env.DATABASE_URL ?? 'postgres://isa:isa@localhost:5432/isa_dev',
    ...process.env,
  });
  const db = new Database(config);
  const out = path.resolve('public/badges');
  mkdirSync(out, { recursive: true });
  try {
    const badges = await db.many<{ slug: string; name: string; kind: string; image_url: string }>(
      'SELECT slug, name, kind, image_url FROM badges ORDER BY slug',
    );
    let count = 0;
    for (const badge of badges) {
      if (badge.image_url && badge.image_url.startsWith('http')) continue; // custom remote artwork stays untouched
      const file = path.join(out, `${badge.slug}.svg`);
      writeFileSync(file, badgeSvg(badge));
      const expected = `/badges/${badge.slug}.svg`;
      if (badge.image_url !== expected)
        await db.query('UPDATE badges SET image_url = $2 WHERE slug = $1', [badge.slug, expected]);
      count += 1;
    }
    console.log(`Generated ${count} badge images in ${out}`);
  } finally {
    await db.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exit(1);
});
