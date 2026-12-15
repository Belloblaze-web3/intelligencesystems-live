import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { contentBadgeSchema, contentProgramSchema, validateProgramContent } from '../../src/shared/content';
import { internshipSeedSchema } from '../../src/server/content/seed';
import { z } from 'zod';

function files(target: string): string[] {
  const stats = statSync(target);
  if (stats.isFile()) return [target];
  return readdirSync(target).filter((file) => file.endsWith('.yaml') || file.endsWith('.yml')).map((file) => path.join(target, file));
}

function main() {
  const targets = process.argv.slice(2);
  // No arguments: validate the default content tree (programs, special badges, internships).
  if (!targets.length) targets.push(path.resolve('content/programs'));
  let failures = 0;
  for (const file of targets.flatMap(files)) {
    try {
      const parsed = contentProgramSchema.safeParse(parse(readFileSync(file, 'utf8')));
      if (!parsed.success) {
        failures += 1;
        console.error(`FAIL ${file}`);
        for (const issue of parsed.error.issues.slice(0, 30)) console.error(`  ${issue.path.join('.') || '(root)'}: ${issue.message}`);
        continue;
      }
      const problems = validateProgramContent(parsed.data);
      if (problems.length) { failures += 1; console.error(`FAIL ${file}: ${problems.join(' ')}`); continue; }
      const lessons = parsed.data.levels.reduce((sum, level) => sum + level.modules.reduce((count, module) => count + module.lessons.length, 0), 0);
      console.log(`OK   ${file}  (${lessons} lessons)`);
    } catch (error) {
      failures += 1;
      console.error(`FAIL ${file}: ${(error as Error).message}`);
    }
  }
  for (const extra of [
    { file: path.resolve('content/badges/special.yaml'), schema: z.object({ badges: z.array(contentBadgeSchema) }), label: 'badges' },
    { file: path.resolve('content/internships.yaml'), schema: z.object({ roles: z.array(internshipSeedSchema) }), label: 'internships' },
  ]) {
    try {
      const parsed = extra.schema.parse(parse(readFileSync(extra.file, 'utf8')));
      const count = 'badges' in parsed ? parsed.badges.length : 'roles' in parsed ? parsed.roles.length : 0;
      console.log(`OK   ${extra.file}  (${count} ${extra.label})`);
    } catch (error) {
      failures += 1;
      console.error(`FAIL ${extra.file}: ${(error as Error).message}`);
    }
  }
  process.exit(failures ? 1 : 0);
}
main();
