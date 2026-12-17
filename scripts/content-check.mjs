#!/usr/bin/env node
/**
 * Structural quality check for an ISA program YAML (used by course authors and CI).
 * Usage: node scripts/content-check.mjs content/programs/<slug>.yaml [--vendor]
 * Checks the shape the authoring spec requires: 3 levels, 10 modules, 31 lessons, quiz/exam sizes,
 * section headings per lesson kind, word counts and duplicate slugs. Exits 1 on any problem.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';

const file = process.argv[2];
if (!file) {
  console.error('usage: node scripts/content-check.mjs <program.yaml>');
  process.exit(2);
}
const problems = [];
const warn = [];
const add = (msg) => problems.push(msg);
const doc = parse(readFileSync(file, 'utf8'));

const kinds = {
  concept: [
    'Learning objectives',
    'Why this matters',
    'Core concepts',
    'Common mistake',
    'Key terms',
    'Check your understanding',
    'Further reading',
  ],
  lab: ['Goal', 'Before you start', 'Steps', 'Expected result', 'Stretch challenge', 'Troubleshooting'],
  assessment: ['Task brief', 'What to deliver', 'Rubric', 'Self-check before submitting', 'Reflection'],
  project: [
    'Capstone brief',
    'Context and users',
    'Requirements',
    'Milestones',
    'Deliverables',
    'Evaluation rubric',
    'Presentation',
    'Tips for success',
  ],
};

for (const field of [
  'slug',
  'title',
  'category',
  'credential_tier',
  'tagline',
  'summary',
  'description_md',
  'standards',
  'estimated_hours',
  'levels',
]) {
  if (doc[field] === undefined) add(`missing top-level field: ${field}`);
}
if (doc.slug && path.basename(file, '.yaml') !== doc.slug) add(`slug "${doc.slug}" does not match file name`);
const desc = String(doc.description_md ?? '');
for (const h of [
  'Who this is for',
  'What you will learn',
  'How it works',
  'Practice and support',
  'Certificates and how to earn them',
  'Draft content',
]) {
  if (!desc.includes(`## ${h}`)) warn.push(`description_md missing "## ${h}"`);
}
if (/affiliat|endorse/i.test(desc) === false)
  warn.push('description should state no vendor affiliation/endorsement');
if (!Array.isArray(doc.standards) || doc.standards.length < 5) warn.push('program standards: expected >= 5');
for (const s of doc.standards ?? [])
  if (!/^https?:\/\//.test(s.url ?? '')) add(`standard "${s.name}" has no URL`);

const levels = doc.levels ?? [];
if (levels.length !== 3) add(`expected 3 levels, got ${levels.length}`);
['beginner', 'intermediate', 'expert'].forEach(
  (name, i) => levels[i] && levels[i].level !== name && add(`level ${i + 1} must be ${name}`),
);

let modules = 0;
let lessons = 0;
let words = 0;
const slugs = new Set();
const lessonSlugs = new Set();
let multiChoice = 0;
const bloom = new Set();

function checkQuestion(q, where) {
  if (!q.prompt_md || String(q.prompt_md).trim().length < 10) add(`${where}: prompt too short`);
  if (!q.explanation_md) add(`${where}: missing explanation`);
  if (q.bloom) bloom.add(q.bloom);
  const opts = q.options ?? [];
  const correct = opts.filter((o) => o.correct).length;
  if (q.kind === 'single_choice' && correct !== 1)
    add(`${where}: single_choice needs exactly 1 correct (has ${correct})`);
  if (q.kind === 'multi_choice') {
    multiChoice++;
    if (correct < 2 || correct >= opts.length) add(`${where}: multi_choice needs >=2 correct and >=1 wrong`);
  }
  if (q.kind === 'true_false') {
    const labels = opts.map((o) => String(o.label).toLowerCase());
    if (!(labels.includes('true') && labels.includes('false')))
      add(`${where}: true_false needs True/False options`);
    if (correct !== 1) add(`${where}: true_false needs exactly 1 correct`);
  }
}

for (const level of levels) {
  if (!Array.isArray(level.outcomes) || level.outcomes.length < 2) add(`${level.level}: needs 2-8 outcomes`);
  const expectedModules = level.level === 'expert' ? 4 : 3;
  if ((level.modules ?? []).length !== expectedModules)
    add(`${level.level}: expected ${expectedModules} modules, got ${(level.modules ?? []).length}`);
  (level.modules ?? []).forEach((mod, mi) => {
    modules++;
    if (slugs.has(mod.slug)) add(`duplicate module slug: ${mod.slug}`);
    slugs.add(mod.slug);
    if (!mod.objectives?.length) add(`${mod.slug}: no objectives`);
    if (!mod.standards?.length) warn.push(`${mod.slug}: no module standards`);
    const expectedLessons = level.level === 'expert' && mi === 3 ? 4 : 3;
    if ((mod.lessons ?? []).length !== expectedLessons)
      add(`${mod.slug}: expected ${expectedLessons} lessons, got ${(mod.lessons ?? []).length}`);
    for (const lesson of mod.lessons ?? []) {
      lessons++;
      if (lessonSlugs.has(lesson.slug)) add(`duplicate lesson slug: ${lesson.slug}`);
      lessonSlugs.add(lesson.slug);
      const w = String(lesson.content_md ?? '')
        .split(/\s+/)
        .filter(Boolean).length;
      words += w;
      if (w < 300) warn.push(`${lesson.slug}: only ${w} words (aim 400-700)`);
      if (w > 900) warn.push(`${lesson.slug}: ${w} words (aim 400-700)`);
      const md = String(lesson.content_md ?? '');
      const heads = kinds[lesson.kind];
      if (!heads) add(`${lesson.slug}: unknown kind ${lesson.kind}`);
      else
        for (const h of heads)
          if (!md.includes(`## ${h}`) && !(lesson.kind === 'project' && md.includes(h)))
            warn.push(`${lesson.slug}: missing "## ${h}"`);
      if (!lesson.resources?.length && lesson.kind !== 'assessment')
        warn.push(`${lesson.slug}: no resources`);
      for (const r of lesson.resources ?? [])
        if (!/^https?:\/\//.test(r.url ?? ''))
          warn.push(`${lesson.slug}: resource "${r.label}" has no http(s) URL`);
      if (md.includes('<script') || md.includes('<iframe')) add(`${lesson.slug}: raw HTML not allowed`);
    }
    const quiz = mod.quiz;
    const expectedQ = level.level === 'expert' && mi === 3 ? 3 : 5;
    if (!quiz) add(`${mod.slug}: missing quiz`);
    else {
      if (quiz.questions?.length !== expectedQ)
        add(`${mod.slug}: quiz should have ${expectedQ} questions, has ${quiz.questions?.length}`);
      (quiz.questions ?? []).forEach((q, qi) => checkQuestion(q, `${mod.slug} q${qi + 1}`));
    }
  });
  if (!level.exam) add(`${level.level}: missing level exam`);
  else {
    if (level.exam.questions?.length !== 8)
      add(`${level.level} exam: expected 8 questions, got ${level.exam.questions?.length}`);
    (level.exam.questions ?? []).forEach((q, qi) => checkQuestion(q, `${level.level} exam q${qi + 1}`));
  }
}
if (modules !== 10) add(`expected 10 modules, got ${modules}`);
if (lessons !== 31) add(`expected 31 lessons, got ${lessons}`);
if (multiChoice > 3) warn.push(`too many multi_choice questions (${multiChoice})`);
if (bloom.size < 3) warn.push('questions use fewer than 3 Bloom levels');
if (doc.estimated_hours && (doc.estimated_hours < 60 || doc.estimated_hours > 400))
  warn.push(`estimated_hours ${doc.estimated_hours} looks off`);
if (/\bTODO\b|\bTBD\b|lorem ipsum/i.test(JSON.stringify(doc))) add('contains placeholder text');

for (const w of warn) console.log(`WARN ${w}`);
if (problems.length) {
  for (const p of problems) console.log(`FAIL ${p}`);
  process.exit(1);
}
console.log(
  `OK   ${doc.slug}: ${modules} modules, ${lessons} lessons, ${words.toLocaleString()} words, tier ${doc.credential_tier}`,
);
