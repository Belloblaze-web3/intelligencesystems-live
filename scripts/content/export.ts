import path from 'node:path';
import { writeFileSync, mkdirSync } from 'node:fs';
import { stringify } from 'yaml';
import { loadConfig } from '../../src/server/config';
import { Database } from '../../src/server/db/pool';
import { exportProgramContent } from '../../src/server/content/export';

async function main() {
  const config = loadConfig({ DATABASE_URL: process.env.DATABASE_URL ?? 'postgres://isa:isa@localhost:5432/isa_dev', ...process.env });
  const db = new Database(config);
  try {
    const outDir = path.resolve(process.argv[3] ?? 'content/export');
    mkdirSync(outDir, { recursive: true });
    const slug = process.argv[2];
    const programs = slug ? await db.many<{ id: string; slug: string }>('SELECT id, slug FROM programs WHERE slug = $1', [slug]) : await db.many<{ id: string; slug: string }>('SELECT id, slug FROM programs ORDER BY sort_order, title');
    if (!programs.length) throw new Error('No matching programs.');
    for (const program of programs) {
      const content = await exportProgramContent(db, program.id);
      const file = path.join(outDir, `${program.slug}.yaml`);
      writeFileSync(file, stringify(content, { lineWidth: 0 }));
      console.log(`Wrote ${file}`);
    }
  } finally {
    await db.close();
  }
}
main().catch((error) => { console.error(error); process.exit(1); });
