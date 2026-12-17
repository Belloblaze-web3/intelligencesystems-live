/**
 * Builds the printable course guides (PDF) for the Selar store.
 * Usage: tsx scripts/selar/build-guides.ts [slug ...]   (no args = wave 1, "--wave=N" = one wave, "--all" = everything)
 * Output: dist/selar/<slug>.pdf and dist/selar/<slug>.typ
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { GUIDE_CATALOG, RECEIVE_ITEMS, type GuideEntry } from './catalog';
import { mdToTypst } from './md-to-typst';

interface Lesson {
  slug: string;
  kind: string;
  title: string;
  summary: string;
  duration_min?: number;
  content_md?: string;
  resources?: { label: string; url: string; kind?: string }[];
}
interface Module {
  slug: string;
  title: string;
  summary: string;
  objectives: string[];
  estimated_minutes?: number;
  lessons: Lesson[];
}
interface Program {
  slug: string;
  title: string;
  tagline: string;
  summary: string;
  description_md?: string;
  prerequisites?: string[];
  estimated_hours?: number;
  accent?: string;
  icon?: string;
  levels: { slug: string; title: string; summary?: string; modules: Module[] }[];
}

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'dist/selar');
const PHOTO: Record<string, string> = {
  'artificial-intelligence': 'artificial-intelligence',
  'cloud-devops': 'cloud-devops',
  'cybersecurity-foundations': 'cybersecurity-foundations',
  'data-engineering-sql': 'data-engineering-sql',
  'data-science-analytics': 'data-science',
  'digital-marketing-growth': 'digital-marketing',
  'generative-ai-llm': 'generative-ai',
  'machine-learning': 'machine-learning',
  'python-programming': 'python-programming',
  'web-development': 'web-development',
  'microsoft-solutions-architect': 'microsoft-solutions-architect',
  'nvidia-llm-agents-production': 'nvidia-llm-agents',
  'cisco-ccna-networking': 'cisco-ccna',
  'microsoft-azure-fundamentals': 'microsoft-azure-fundamentals',
  'nvidia-ai-accelerated-computing': 'nvidia-ai-foundations',
  'cisco-ccnp-cybersecurity': 'cisco-ccnp-cybersecurity',
  'ibm-watsonx-ai-architecture': 'ibm-watsonx',
  'microsoft-azure-administrator': 'microsoft-azure-administrator',
  'nvidia-ai-infrastructure-operations': 'nvidia-ai-infrastructure',
  'ibm-data-science-foundations': 'ibm-data-science',
  'cisco-ccst-networking': 'cisco-ccst-networking',
  'ibm-ai-literacy': 'ibm-ai-literacy',
};

const q = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

function sections(md: string): Record<string, string> {
  const out: Record<string, string> = {};
  const parts = md.split(/^## /m).slice(1);
  for (const part of parts) {
    const nl = part.indexOf('\n');
    out[part.slice(0, nl).trim().toLowerCase()] = part.slice(nl + 1).trim();
  }
  return out;
}

function preparePhoto(slug: string): string | null {
  const src = path.join(ROOT, `web/public/course-illustrations/${PHOTO[slug]}.webp`);
  const dest = path.join(OUT, `${slug}-cover.jpg`);
  try {
    execFileSync(
      'python3',
      [
        '-c',
        `from PIL import Image; im=Image.open(${JSON.stringify(src)}).convert('RGB'); w=1600; im=im.resize((w,int(im.height*w/im.width))); im.save(${JSON.stringify(dest)},'JPEG',quality=82)`,
      ],
      { stdio: 'ignore' },
    );
    return path.basename(dest);
  } catch {
    return null;
  }
}

const PRELUDE = `#let accent = rgb(ACCENT)
#let ink = rgb("#1b1d2b")
#let muted = rgb("#5b6070")
#let soft = rgb("#f3f4fb")
#set document(title: TITLE + " — Course Guide", author: "Intelligence Systems Academy")
#set text(font: "Noto Sans", size: 10pt, fill: ink, lang: "en")
#set par(justify: true, leading: 0.68em, spacing: 1.05em)
#show heading.where(level: 1): it => block(above: 1.6em, below: 0.9em)[
  #text(fill: accent, weight: "bold", size: 8.5pt)[#upper(it.body)]
  #v(-0.7em)
]
#show heading.where(level: 2): it => block(above: 1.3em, below: 0.6em, sticky: true)[
  #text(fill: ink, weight: "bold", size: 13pt, it.body)
  #v(-0.75em)
  #line(length: 28%, stroke: 1.4pt + accent)
]
#show heading.where(level: 3): it => block(above: 1.5em, below: 0.55em, sticky: true)[
  #text(fill: accent, weight: "bold", size: 7.5pt, tracking: 0.08em)[LESSON]
  #v(-0.6em)
  #text(fill: ink, weight: "bold", size: 14.5pt, it.body)
]
#show raw.where(block: true): it => block(width: 100%, fill: rgb("#f4f5f9"), radius: 5pt, inset: 10pt, above: 0.8em, below: 0.8em)[
  #text(font: "DejaVu Sans Mono", size: 7.8pt, it)
]
#show raw.where(block: false): it => text(font: "DejaVu Sans Mono", size: 8.6pt, fill: rgb("#8a2f6b"), it)
#show link: it => text(fill: accent, it)
#let codeblock(lang, body) = {
  if lang != none { text(size: 7pt, fill: muted, weight: "bold", upper(lang)); v(-0.6em) }
  raw(body, block: true)
}
#let mdtable(n, body, head) = {
  v(0.3em)
  table(
    columns: n,
    inset: (x: 7pt, y: 5pt),
    stroke: (x, y) => (bottom: 0.5pt + luma(215)),
    fill: (x, y) => if y == 0 { soft } else { none },
    table.header(..head.flatten().map(c => text(weight: "bold", size: 8.5pt, c))),
    ..body.flatten().map(c => text(size: 9pt, c)),
  )
  v(0.4em)
}
#let callout(title, body, fill: soft, bar: accent) = block(width: 100%, fill: fill, radius: 6pt, inset: 12pt, stroke: (left: 3.5pt + bar), breakable: true)[
  #text(weight: "bold", size: 8pt, fill: bar, tracking: 0.06em)[#upper(title)]
  #v(-0.55em)
  #body
]
#let lessonlabel(s) = text(size: 7.5pt, fill: muted, weight: "bold", tracking: 0.08em, upper(s))
#set page(
  paper: "a4",
  margin: (x: 2.1cm, top: 2.3cm, bottom: 2.3cm),
  footer: context [
    #set text(size: 7.5pt, fill: muted)
    Intelligence Systems Academy · TITLE  #h(1fr) #counter(page).display("1")
  ],
)
#set page(header: context [
  #if counter(page).get().first() > 2 [
    #set text(size: 7.5pt, fill: muted)
    #upper(TITLE) #h(1fr) COURSE GUIDE
    #v(-0.5em)
    #line(length: 100%, stroke: 0.4pt + luma(220))
  ]
])
`;

function renderGuide(program: Program, entry: GuideEntry, cover: string | null): string {
  const desc = sections(program.description_md ?? '');
  const accent = program.accent ?? '#8e7dff';
  const lessons = program.levels.flatMap((l) => l.modules.flatMap((m) => m.lessons));
  const hours = program.estimated_hours ?? 0;
  const typ: string[] = [];

  typ.push(
    PRELUDE.replaceAll('ACCENT', q(accent)).replaceAll('TITLE', q(program.title)),
    cover
      ? `#page(margin: 0pt, header: none, footer: none)[
  #place(top + left, image(${q(cover)}, width: 100%, height: 100%, fit: "cover"))
  #place(top + left, rect(width: 100%, height: 100%, fill: gradient.linear(rgb(0, 0, 0, 55), rgb(10, 12, 24, 150), rgb(10, 12, 24, 235), angle: 90deg)))
  #place(bottom + left, pad(x: 1.8cm, bottom: 1.9cm)[
    #text(size: 8.5pt, fill: accent.lighten(20%), weight: "bold", tracking: 0.18em)[INTELLIGENCE SYSTEMS ACADEMY · COURSE GUIDE]
    #v(0.5em)
    #text(size: 34pt, fill: white, weight: "extrabold", hyphenate: false)[${mdEsc(program.title)}]
    #v(0.35em)
    #block(width: 3.2cm, height: 3pt, fill: accent, radius: 2pt)
    #v(0.4em)
    #text(size: 13pt, fill: rgb(230, 232, 245))[${mdEsc(program.tagline)}]
    #v(0.9em)
    #text(size: 9pt, fill: rgb(200, 204, 225))[${program.levels.length} levels · ${program.levels.reduce((n, l) => n + l.modules.length, 0)} modules · ${lessons.length} lessons · about ${hours} hours of study · 2026 edition]
  ])
]`
      : `#page(margin: 0pt, header: none, footer: none)[
  #block(width: 100%, height: 100%, fill: gradient.linear(accent.darken(55%), ink, angle: 45deg))[
    #pad(x: 1.8cm, bottom: 1.9cm)[
      #place(bottom + left, pad(bottom: 1.9cm))[
        #text(size: 8.5pt, fill: accent, weight: "bold", tracking: 0.18em)[INTELLIGENCE SYSTEMS ACADEMY · COURSE GUIDE]
        #v(0.5em)
        #text(size: 34pt, fill: white, weight: "extrabold")[${mdEsc(program.title)}]
        #v(0.4em)
        #text(size: 13pt, fill: rgb(230, 232, 245))[${mdEsc(program.tagline)}]
      ]
    ]
  ]
]`,
  );

  // About this course
  typ.push(`#heading(level: 2)[About this course]\n\n${mdEsc(program.summary)}\n`);
  if (desc['who this is for'])
    typ.push(`#callout("Who this is for")[${mdToTypst(desc['who this is for'])}]\n`);
  const learn = [
    ...mdToTypst(desc['what you will learn'] ?? '')
      .split('\n')
      .filter((l) => l.startsWith('- '))
      .map((l) => l.slice(2)),
    ...(entry.extras ?? []),
  ];
  typ.push(
    `#heading(level: 2)[What you will learn]\n\n${learn.length ? learn.map((l) => `- ${l}`).join('\n') : mdToTypst(desc['what you will learn'] ?? '')}\n`,
  );
  typ.push(
    `#heading(level: 2)[What you receive]\n\n${RECEIVE_ITEMS.map((r) => `- ${mdEsc(r)}`).join('\n')}\n`,
  );
  if (program.prerequisites?.length)
    typ.push(
      `#heading(level: 2)[What you need]\n\n${program.prerequisites.map((r) => `- ${mdEsc(r)}`).join('\n')}\n`,
    );
  if (desc['how it works'] || desc['planning your study'])
    typ.push(
      `#callout("How this course works")[${mdToTypst([desc['how it works'], desc['planning your study']].filter(Boolean).join('\n\n'))}]\n`,
    );

  typ.push(`#pagebreak()\n#outline(title: [Contents], depth: 2)\n#pagebreak()\n`);

  let lessonNo = 0;
  let moduleNo = 0;
  for (const [li, level] of program.levels.entries()) {
    typ.push(
      `#heading(level: 2)[Level ${li + 1} · ${mdEsc(level.title)}]\n\n${level.summary ? mdEsc(level.summary) : ''}\n`,
    );
    for (const mod of level.modules) {
      moduleNo++;
      typ.push(
        `#pagebreak()\n#lessonlabel("Module ${moduleNo} · about ${Math.round((mod.estimated_minutes ?? 0) / 60)} h")\n#heading(level: 2)[${mdEsc(mod.title)}]\n\n${mdEsc(mod.summary)}\n`,
      );
      if (mod.objectives?.length)
        typ.push(
          `#callout("By the end of this module you can")[${mod.objectives.map((o) => `- ${mdEsc(o)}`).join('\n')}]\n`,
        );
      for (const lesson of mod.lessons) {
        lessonNo++;
        typ.push(
          `#heading(level: 3)[${mdEsc(lesson.title)}]\n\n#emph(text(fill: muted)[${mdEsc(lesson.summary)}])\n\n#text(size: 7.5pt, fill: muted)[${lesson.kind} · ${lesson.duration_min ?? 30} min · lesson ${lessonNo}]\n`,
        );
        if (lesson.content_md) typ.push(mdToTypst(lesson.content_md, 2) + '\n');
        if (lesson.resources?.length)
          typ.push(
            `#callout("Go deeper")[${lesson.resources.map((r) => `- #link(${q(r.url)})[${mdEsc(r.label)}]`).join('\n')}]\n`,
          );
      }
    }
  }

  typ.push(
    `#pagebreak()\n#heading(level: 2)[Your next step]\n\nYou have completed the guide. Practise what you learned, build a small project that proves each skill, and join the online academy to take the quizzes, level exams and capstone for a verifiable certificate.\n\n#callout("Certificate and verification", fill: rgb(16, 20, 38), bar: accent)[#text(fill: white)[Intelligence Systems Academy issues certificates that anyone can verify at intelligencesystems.in/verify. Certificates recognise your assessed work in this academy; they do not imply external accreditation.]]\n`,
  );
  return typ.join('\n');
}

function mdEsc(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/[\u005B\u005D#$@*_`<>~]/g, '\\$&');
}

function build(entry: GuideEntry): void {
  const file = path.join(ROOT, `content/programs/${entry.slug}.yaml`);
  const program = parse(readFileSync(file, 'utf8')) as Program;
  const cover = preparePhoto(entry.slug);
  const typFile = path.join(OUT, `${entry.slug}.typ`);
  writeFileSync(typFile, renderGuide(program, entry, cover));
  execFileSync('typst', ['compile', '--root', OUT, typFile, path.join(OUT, `${entry.slug}.pdf`)], {
    stdio: 'inherit',
  });
  const size = readFileSync(path.join(OUT, `${entry.slug}.pdf`)).length;
  console.log(
    `${entry.slug}.pdf  ${(size / 1024 / 1024).toFixed(1)} MB  ₦${entry.priceNaira.toLocaleString('en-NG')}`,
  );
}

mkdirSync(OUT, { recursive: true });
const args = process.argv.slice(2);
const waveArg = args.find((a) => a.startsWith('--wave='));
const wanted = args.includes('--all')
  ? GUIDE_CATALOG
  : waveArg
    ? GUIDE_CATALOG.filter((e) => e.wave === Number(waveArg.split('=')[1]))
    : args.length
      ? GUIDE_CATALOG.filter((e) => args.includes(e.slug))
      : GUIDE_CATALOG.filter((e) => e.wave === 1);
for (const entry of wanted) build(entry);
