import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';
import type { Database } from '../db/pool';
import { contentBadgeSchema } from '../../shared/content';
import type { ProgramStatus } from '../../shared/constants';
import { importProgram } from './import';

export const internshipSeedSchema = z.object({
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  title: z.string().min(3).max(160),
  team: z.string().default(''),
  program: z.string().optional(),
  location: z.string().default('Remote'),
  work_type: z.enum(['remote', 'hybrid', 'onsite']).default('remote'),
  duration: z.string().default(''),
  stipend: z.string().default(''),
  description_md: z.string().default(''),
  requirements_md: z.string().default(''),
  status: z.enum(['draft', 'open', 'closed']).default('open'),
  sort_order: z.number().int().default(0),
});

export interface SeedOptions {
  /** Root directory containing `programs/`, `badges/special.yaml` and `internships.yaml`. */
  contentDir?: string;
  status?: ProgramStatus;
  reviewed?: boolean;
  /** Keep existing lesson review status when re-importing (boot-time content sync). */
  preserveReview?: boolean;
  log?: (message: string) => void;
}

export interface SeedResult {
  programs: number;
  lessons: number;
  specialBadges: number;
  internships: number;
}

/** Imports every program YAML plus the special badges and internship roles. Idempotent (upserts by slug). */
export async function seedContent(db: Database, options: SeedOptions = {}): Promise<SeedResult> {
  const dir = path.resolve(options.contentDir ?? 'content');
  const status: ProgramStatus = options.status ?? 'published';
  const log = options.log ?? ((message: string) => console.log(message));
  const result: SeedResult = { programs: 0, lessons: 0, specialBadges: 0, internships: 0 };

  const programsDir = path.join(dir, 'programs');
  const files = existsSync(programsDir) ? readdirSync(programsDir).filter((file) => file.endsWith('.yaml')).sort() : [];
  for (const file of files) {
    const content = parse(readFileSync(path.join(programsDir, file), 'utf8'));
    const imported = await importProgram(db, content, { status, reviewed: options.reviewed, preserveReview: options.preserveReview });
    result.programs += 1;
    result.lessons += imported.counts.lessons;
    log(`Imported ${imported.slug}: ${imported.counts.levels} levels, ${imported.counts.modules} modules, ${imported.counts.lessons} lessons, ${imported.counts.quizzes} quizzes, ${imported.counts.questions} questions, ${imported.counts.badges} badges`);
  }

  const badgeFile = path.join(dir, 'badges', 'special.yaml');
  if (existsSync(badgeFile)) {
    const badges = z.object({ badges: z.array(contentBadgeSchema) }).parse(parse(readFileSync(badgeFile, 'utf8'))).badges;
    for (const badge of badges) {
      await db.query(
        `INSERT INTO badges (slug, name, description_md, criteria_md, image_url, kind, rule, status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, description_md = EXCLUDED.description_md, criteria_md = EXCLUDED.criteria_md, kind = EXCLUDED.kind, status = EXCLUDED.status`,
        [badge.slug, badge.name, badge.description_md, badge.criteria_md, badge.image_url || `/badges/${badge.slug}.svg`, badge.kind, JSON.stringify({ type: badge.rule.type }), 'published'],
      );
    }
    result.specialBadges = badges.length;
    log(`Special badges: ${badges.length}`);
  }

  const internshipsFile = path.join(dir, 'internships.yaml');
  if (existsSync(internshipsFile)) {
    const roles = z.object({ roles: z.array(internshipSeedSchema) }).parse(parse(readFileSync(internshipsFile, 'utf8'))).roles;
    for (const role of roles) {
      const program = role.program ? await db.one<{ id: string }>('SELECT id FROM programs WHERE slug = $1', [role.program]) : null;
      await db.query(
        `INSERT INTO internship_roles (slug, title, team, program_id, location, work_type, duration, stipend, description_md, requirements_md, status, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title, team = EXCLUDED.team, program_id = EXCLUDED.program_id, location = EXCLUDED.location, work_type = EXCLUDED.work_type, duration = EXCLUDED.duration, stipend = EXCLUDED.stipend, description_md = EXCLUDED.description_md, requirements_md = EXCLUDED.requirements_md, status = EXCLUDED.status, sort_order = EXCLUDED.sort_order`,
        [role.slug, role.title, role.team, program?.id ?? null, role.location, role.work_type, role.duration, role.stipend, role.description_md, role.requirements_md, role.status, role.sort_order],
      );
    }
    result.internships = roles.length;
    log(`Internship roles: ${roles.length}`);
  }

  // Draft Selar course products for programs that don't have one yet (inactive until an admin adds a Selar link).
  const hasSelar = await db.one<{ present: boolean }>("SELECT to_regclass('public.selar_products') IS NOT NULL AS present");
  if (hasSelar?.present) {
    await db.query(
      `INSERT INTO selar_products (slug, kind, program_id, title, tagline, description_md, price_kobo, sort_order)
       SELECT p.slug || '-selar', 'course', p.id, p.title, p.tagline, p.summary,
         CASE p.slug
           WHEN 'artificial-intelligence' THEN 2500000
           WHEN 'machine-learning' THEN 2500000
           WHEN 'generative-ai-llm' THEN 2000000
           WHEN 'data-science-analytics' THEN 2000000
           WHEN 'data-engineering-sql' THEN 2000000
           WHEN 'cloud-devops' THEN 2000000
           WHEN 'python-programming' THEN 1500000
           WHEN 'cybersecurity-foundations' THEN 1500000
           WHEN 'web-development' THEN 1500000
           WHEN 'digital-marketing-growth' THEN 1200000
           ELSE 1500000
         END,
         p.sort_order
       FROM programs p
       WHERE p.status = 'published'
       ON CONFLICT (slug) DO NOTHING`,
    );
  }

  return result;
}
