# Content authoring

Author programs as YAML, validate before importing, and obtain subject-matter review before marking lessons reviewed. The repository contains ten program definitions, approximately 280 authored lessons excluding the sample/template. They remain educational draft material until reviewed.

## Programs and files

| Program file                     | Slug                      |
| -------------------------------- | ------------------------- |
| `python-programming.yaml`        | python-programming        |
| `artificial-intelligence.yaml`   | artificial-intelligence   |
| `machine-learning.yaml`          | machine-learning          |
| `data-science-analytics.yaml`    | data-science-analytics    |
| `data-engineering-sql.yaml`      | data-engineering-sql      |
| `cybersecurity-foundations.yaml` | cybersecurity-foundations |
| `cloud-devops.yaml`              | cloud-devops              |
| `generative-ai-llm.yaml`         | generative-ai-llm         |
| `digital-marketing-growth.yaml`  | digital-marketing-growth  |
| `web-development.yaml`           | web-development           |

Files live in `content/programs/`. `sample-program.yaml` is a fixture/template, not an eleventh production program. `content/TEMPLATE.yaml` illustrates the structure; `tests/fixtures/program.yaml` supplies an integration-test fixture.

Each program needs exactly three levels in order: **beginner → intermediate → expert**. Levels contain modules, modules contain lessons and an optional quiz, and a level may have an exam. Each program-level module/lesson slug must be unique within its level/module. See [Architecture](ARCHITECTURE.md).

## YAML schema

Copy the template and retain its two-space indentation. Markdown lives in `|` block scalars. YAML uses snake_case; the API/admin contracts use camelCase.

| Area           | Fields and rules                                                                                                                                                  |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Program        | `slug`, `title`, `category`, `accent`, `icon`, tagline, summary, description Markdown, prerequisites, standards, estimated hours, status, levels, optional badges |
| Level          | `level`, title, summary, 2–8 outcomes `{text,bloom}`, 1–10 modules, optional exam                                                                                 |
| Module         | Slug, title, summary, 1–10 objectives (strings), estimated minutes, standards, 1–12 lessons, optional quiz                                                        |
| Lesson         | Slug, kind, title, summary, duration minutes, optional video/preview, resources, content Markdown, optional objectives                                            |
| Resource       | Label, URL, kind (`pdf`, `notebook`, `link`, `video`, `dataset`, `tool`, `code`)                                                                                  |
| Quiz/exam      | Title, kind, pass percentage, max attempts, optional time limit, 3–60 questions                                                                                   |
| Question       | Kind, prompt/explanation Markdown, points, optional Bloom/difficulty, 2–8 options `{label,correct}`                                                               |
| Authored badge | Slug, name, description/criteria Markdown, kind, optional image URL, rule                                                                                         |

Shared schemas in `src/shared/content.ts` and validation helpers enforce these constraints. Slugs use 2–80 lowercase letters/numbers with single hyphens. Accent is a six-digit hex color. Standards are `{name,note?,url?}`; HTTPS URLs are required by the shared standard schema. Content-specific limits include lesson Markdown 80–60,000 characters, YAML lesson duration 1–240 minutes, and YAML module estimate 15–1,200 minutes. The API/admin editor has its own permitted ranges; do not assume identical constraints.

`contentResourceSchema` and lesson video URLs currently accept strings up to 2,048 characters without a YAML HTTPS validator. Use valid HTTPS links anyway. The admin editor enforces HTTPS. Badge image URLs also need review; no media upload endpoint exists.

Question kinds are `single_choice`, `multi_choice`, `true_false`. Single choice needs exactly one correct option; multiple choice needs at least two correct and one incorrect; true/false needs two True/False options and one correct. Bloom values: remember, understand, apply, analyze, evaluate, create. Difficulty: easy, medium, hard.

## Lesson structure and capstones

Lesson kinds from `src/shared/constants.ts`:

| Kind         | Intended content                                     |
| ------------ | ---------------------------------------------------- |
| `concept`    | Core ideas, worked examples, common mistakes         |
| `lab`        | Goal, setup, steps, expected result, troubleshooting |
| `assessment` | A practical task/rubric and submitted secure URL     |
| `project`    | Portfolio/project work with deliverables and rubric  |
| `reading`    | Curated explanations and references                  |

Author a capstone `kind: project` lesson in the final expert-level module. Include the task, deliverable, constraints, safe test data, evaluation rubric, and submission guidance. This is an authoring convention, not a schema requirement for the last module.

Project and assessment lessons show the submission form. Completion and project approval are separate: the normal completion button records lesson completion without requiring an approved project. Certificate policy currently sets `capstoneRequired: false`; a separately approved project is not a certificate gate. Do not describe the certificate as requiring a reviewed/approved capstone unless that code changes.

## Writing quizzes and exams

The authored convention is **five questions per module quiz** and **eight questions per level exam**. This is not a validator hard-coded minimum: the schema accepts 3–60 questions. Keep the convention unless a documented pedagogical reason justifies changing it.

The current ten production files contain 280 lessons, 90 module quizzes (five questions each), and 30 level exams (eight questions each). Each program has a final expert-module project lesson. These counts do not constitute subject-matter review.

Write a short scenario or a clear direct question, followed by concise, parallel answer options. Include one plausible misconception and avoid trick wording, ambiguous “all of the above,” or accidental multiple correct answers. Give each question a points value, Bloom level where useful, difficulty, and an explanation of the correct answer. Use relevant module outcomes rather than trivia. Mix recall with application, analysis, or evaluation appropriate to the level. Quizzes default to 70% pass and three attempts; exams commonly use 70% and two attempts in authored YAML.

Module quiz YAML uses `kind: quiz`; level exam YAML uses `kind: exam`. Program-level professional assessments are supported by the API/editor contract but are not part of `contentProgramSchema` and have no visual editing entry point. Do not insert an unsupported `program_exam` YAML field.

Correct-answer scoring is all-or-nothing for multi-choice. Explanations are returned after submission. No free-text question grading or human exam grading engine exists.

## Publication and review states

Program statuses: `draft`, `review`, `published`, `archived`. Internship role statuses: `draft`, `open`, `closed`. Badge statuses: `draft`, `published`, `archived`.

Lesson review is separate: `reviewStatus` is `draft` or `reviewed`. The admin labels draft as “Draft / in review.” YAML has no per-lesson review-status field. Import applies the same review flag to all imported lessons.

- CLI default: draft program, draft lessons, even if YAML says published.
- `--published`: published program, still draft lessons.
- `--review`: program in review, draft lessons.
- `--reviewed`: reviewed lessons, with the chosen program status.
- `SEED_STATUS`/`SEED_REVIEWED` provide environment defaults when corresponding CLI flags are absent.

Published programs can contain unreviewed lessons, which remain publicly readable with a draft label. `--published` does **not** enforce subject-matter approval. Use draft/review during editing, then explicitly publish after review. There is no multi-person approval signature, scheduled publication, or content-version history.

## Validation and import

```bash
npm run content:validate -- content/programs
npm run content:validate -- content/programs/web-development.yaml
npm run db:migrate
npm run db:seed -- --draft
npm run db:seed -- --published --reviewed
```

Validation prints OK/FAIL and lesson counts. It exits nonzero on invalid YAML, schema errors, wrong level order/count, or duplicate slugs. A directory is scanned one level, not recursively. Fix the file before importing.

`content:validate` validates only program files. The seed command additionally imports `content/badges/special.yaml` and `content/internships.yaml`; check their schema and links separately.

CLI import is transactional per program and upserts by slug. Existing database IDs survive matched updates, but assessments have their question set replaced. Historical attempt detail can lose matching question/option IDs after editing questions; preserve important records before major assessment changes. Removed YAML lessons are not automatically deleted. A failed program import rolls back that program's transaction; the CLI may already have imported earlier files.

Staff can paste JSON/YAML into the admin **Programs → Edit → Import JSON / YAML** panel, or upload `.json`, `.yaml`, `.yml`. The browser validates/parses the text and posts parsed `content` plus status/review options to `/api/v1/admin/content/import`. The endpoint accepts JSON, not a raw YAML text body. Import creates/updates a program; it is not a whole-curriculum rollback mechanism. See [API](API.md).

## Automatic and special badges

Import creates one module badge per module, one level badge per level, and one professional/program badge. Published rules are evaluated after learning events. All three automatic completion rules depend on completed lessons, not passing every assessment or requesting a certificate.

The generated professional badge description/criteria mentions exams and a requested certificate, but its actual rule is `program_complete`: all lessons completed. Review the wording before publishing; certificate eligibility has stronger assessment requirements. Module badges do not automatically require the module quiz.

`content/badges/special.yaml` defines manual badges under `badges`. Keep `rule: {type: manual}` and describe who can earn them and the evidence staff should inspect. Manual awards do not require rule satisfaction and are performed in admin. The seed stores the manual rule and publishes special badges. Examples include peer mentoring, content contribution, internship readiness, and accessibility work; these are criteria, not automatic event detection.

Program YAML also accepts `quiz_pass` and other rule names, but importer mapping only resolves lesson, module, and level references. It has no YAML quiz-ID/slug mapping and skips authored rules without resolved references. Use the admin API for quiz-ID-based rules; do not rely on a YAML `quiz_pass` declaration to create a working automatic badge.

After imports, generate missing database badge SVGs:

```bash
npm run badges:images
```

The generator reads badge rows and writes `public/badges/<slug>.svg`. Existing custom artwork is not overwritten by empty seed image paths. Review generated art/fallbacks for accessibility before launch. Badge awards/revocations are not authoring YAML.

## Internship authoring

Edit `content/internships.yaml` under `roles`. Fields are `slug`, `title`, `team`, optional `program` (program slug), `location`, `work_type`, `duration`, `stipend`, description/requirements Markdown, `status`, and `sort_order`.

`work_type` is `remote`, `hybrid`, or `onsite`. Status defaults to open on seed. The API shows open roles only. Seed links the role to the referenced program, or null if missing; it does not fail when a linked slug is absent. Check links manually. Role titles must be 3–160 characters; description/requirements can be empty but are not good authoring.

Use realistic responsibilities, prerequisites, time commitment, compensation wording, and applicant instructions. Do not imply a guaranteed placement, paid stipend, accreditation, or employer partnership unless the owner has verified it. Admin reviews applications and can close a role through a controlled database/seed update; there is no internship-role CRUD route or editor UI.

## Editing published content in admin

An instructor or higher can sign in and open `/admin/programs`, then select a program. Edit program/level/module settings, lesson Markdown/resources, and assessments in the tree. Preview Markdown and learner views. Add content before changing published learner paths, and preserve existing slugs.

The editor writes immediately when saved. It does not create a separate editable draft of a published lesson. Check the learner preview, review outcomes, then mark lessons reviewed manually only after SME approval. Program publication status controls the public catalog; archived programs are unavailable publicly. Deleting modules/levels cascades descendants; deleting a lesson can fail if learner records reference it. Archive/preserve historical paths where appropriate.

Admin can export JSON or YAML from the program editor. CLI bulk export:

```bash
npm run content:export
npm run content:export -- web-development
npm run content:export -- web-development content/export
```

Output defaults to `content/export/<slug>.yaml`. Exports use YAML-shaped JSON fields. They omit lesson review state and separate lesson objectives, return module objectives as text, omit authored/program badges, and exclude program-level professional exams. Re-import therefore is **not** a complete round-trip of the database. Preserve review-state decisions and assessment IDs before replacing authored files. Do not overwrite a reviewed source YAML with a lossy export without checking these fields.

## Style and review checklist

Use plain English, short paragraphs, defined terms, worked examples, and concrete tasks. State prerequisites and limitations. Prefer Bloom action verbs such as explain, apply, compare, evaluate, design, and test rather than vague “know the topic.” Include reflection/practice, not just prose.

For accessible lessons, write meaningful resource labels, provide image alt text where images are used, supply captions/transcripts for video, use descriptive headings, label tables, and explain project outputs beyond color. Videos use YouTube/Vimeo embeds; caption/transcript links must be supplied in content. Do not rely on a missing video or empty lesson content.

For subject-matter review, a qualified reviewer should check factual accuracy, prerequisites, code examples, scoring keys, project safety, external links, accessibility, and standards language. Add a review record outside the lesson status field if the process needs one; none is stored by the application. Framework references are educational principles, not certification. Avoid claims of guaranteed jobs, professional licensure, ISO/SOC accreditation, or external recognition.

Before `npm run db:seed -- --published --reviewed`, confirm all lessons received review and answers are correct. Do not use the flag merely to hide draft labels. See [Security](SECURITY.md) for privacy/content boundaries and [Testing](TESTING.md) for validating new imports.
