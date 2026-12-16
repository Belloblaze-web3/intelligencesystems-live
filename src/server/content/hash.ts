import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

/** SHA-256 over the content files that drive the curriculum (paths + bytes), used to detect content changes on boot. */
export function contentHash(dir = 'content'): string {
  const files: string[] = [];
  const programsDir = path.join(dir, 'programs');
  if (existsSync(programsDir))
    for (const name of readdirSync(programsDir).filter((file) => file.endsWith('.yaml')).sort())
      files.push(path.join(programsDir, name));
  for (const extra of [path.join(dir, 'badges', 'special.yaml'), path.join(dir, 'internships.yaml')])
    if (existsSync(extra)) files.push(extra);
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(path.relative(dir, file));
    hash.update('\0');
    hash.update(readFileSync(file));
    hash.update('\0');
  }
  return hash.digest('hex');
}
