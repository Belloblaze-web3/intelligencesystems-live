import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useFieldArray, useForm, type UseFormReturn } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { contentProgramSchema, validateProgramContent, type ContentProgram } from '@shared/content';
import {
  lessonUpsertSchema,
  levelUpsertSchema,
  moduleUpsertSchema,
  programUpsertSchema,
  quizUpsertSchema,
  resourceUpsertSchema,
  type AdminLessonDto,
  type AdminModuleDto,
  type AdminProgramDto,
  type AdminQuizDto,
  type AdminLevelDto,
} from '@shared/api';
import {
  BLOOM_LEVELS,
  LEVELS,
  LESSON_KINDS,
  PROGRAM_CATEGORIES,
  PROGRAM_STATUSES,
  QUESTION_KINDS,
  RESOURCE_KINDS,
  type ProgramStatus,
  type QuestionKind,
} from '@shared/constants';
import { api } from '../api/client';
import { useToast } from '../contexts';
import { errorMessage, levelTitle, titleCase } from '../lib/format';
import {
  ConfirmDialog,
  EmptyState,
  Eyebrow,
  FieldError,
  FormAlert,
  Loading,
  Markdown,
  PageHeading,
  Pill,
  QueryState,
  ValidatedForm,
} from '../components/ui';
import yaml from 'yaml';

type Selection =
  | { kind: 'program' }
  | { kind: 'level'; id: string }
  | { kind: 'module'; id: string }
  | { kind: 'lesson'; id: string }
  | { kind: 'quiz'; scope: 'module' | 'level' | 'program'; id: string };
type EditorLevel = AdminLevelDto & { exam?: AdminQuizDto | null };
type EditorProgram = Omit<AdminProgramDto, 'levels'> & {
  levels: EditorLevel[];
  programExam?: AdminQuizDto | null;
};
type Dirty = (dirty: boolean) => void;
const programEditSchema = programUpsertSchema.partial().omit({ slug: true });
const levelEditSchema = levelUpsertSchema.partial().omit({ level: true });
const moduleEditSchema = moduleUpsertSchema.partial().omit({ slug: true });
const lessonEditSchema = lessonUpsertSchema.partial().omit({ slug: true });
const checkedQuizSchema = quizUpsertSchema.superRefine((quiz, ctx) => {
  quiz.questions.forEach((question, index) => {
    const correct = question.options.filter((option) => option.correct).length;
    if (question.kind === 'single_choice' && correct !== 1)
      ctx.addIssue({
        code: 'custom',
        message: 'Choose exactly one correct answer.',
        path: ['questions', index, 'options'],
      });
    if (question.kind === 'multi_choice' && (correct < 2 || correct === question.options.length))
      ctx.addIssue({
        code: 'custom',
        message: 'Choose at least two correct answers and leave at least one incorrect.',
        path: ['questions', index, 'options'],
      });
    if (question.kind === 'true_false' && (question.options.length !== 2 || correct !== 1))
      ctx.addIssue({
        code: 'custom',
        message: 'True/false needs two options and one correct answer.',
        path: ['questions', index, 'options'],
      });
  });
});
function useDirty(form: { formState: { isDirty: boolean } }, onDirty?: Dirty) {
  useEffect(() => {
    onDirty?.(form.formState.isDirty);
  }, [form.formState.isDirty, onDirty]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (form.formState.isDirty) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [form.formState.isDirty]);
}
function getLevel(program: EditorProgram, selection: Selection): EditorLevel | undefined {
  if (selection.kind === 'level') return program.levels.find((level) => level.id === selection.id);
  if (selection.kind === 'module')
    return program.levels.find((level) => level.modules.some((module) => module.id === selection.id));
  if (selection.kind === 'lesson')
    return program.levels.find((level) =>
      level.modules.some((module) => module.lessons.some((lesson) => lesson.id === selection.id)),
    );
  return undefined;
}
function getModule(program: EditorProgram, selection: Selection): AdminModuleDto | undefined {
  const modules = program.levels.flatMap((level) => level.modules);
  if (selection.kind === 'lesson')
    return modules.find((module) => module.lessons.some((lesson) => lesson.id === selection.id));
  if (selection.kind === 'module' || (selection.kind === 'quiz' && selection.scope === 'module'))
    return modules.find((module) => module.id === selection.id);
  return undefined;
}
function getLesson(program: EditorProgram, selection: Selection): AdminLessonDto | undefined {
  return selection.kind === 'lesson'
    ? program.levels
        .flatMap((level) => level.modules)
        .flatMap((module) => module.lessons)
        .find((lesson) => lesson.id === selection.id)
    : undefined;
}
function getQuiz(program: EditorProgram, selection: Selection): AdminQuizDto | undefined {
  if (selection.kind !== 'quiz') return undefined;
  if (selection.scope === 'module')
    return (
      program.levels.flatMap((level) => level.modules).find((module) => module.id === selection.id)?.quiz ??
      undefined
    );
  if (selection.scope === 'level')
    return program.levels.find((level) => level.id === selection.id)?.exam ?? undefined;
  return program.programExam ?? undefined;
}

export function AdminProgramEditor() {
  const { id = '' } = useParams();
  const { toast, apiError } = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['admin', 'program', id],
    queryFn: () => api<AdminProgramDto>(`/admin/programs/${id}`),
  });
  const [selection, setSelection] = useState<Selection>({ kind: 'program' });
  const [dirty, setDirty] = useState(false);
  const [creating, setCreating] = useState<'level' | 'module' | 'lesson' | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const select = useCallback(
    (next: Selection) => {
      if (dirty && !window.confirm('You have unsaved changes. Leave this editor and discard them?')) return;
      setDirty(false);
      setCreating(null);
      setSelection(next);
    },
    [dirty],
  );
  const markDirty = useCallback((value: boolean) => setDirty(value), []);
  const refresh = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ['admin', 'program', id] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'programs'] });
    void queryClient.invalidateQueries({ queryKey: ['program'] });
  }, [queryClient, id]);
  const exportContent = useMutation({
    mutationFn: (_format: 'json' | 'yaml') => api<ContentProgram>(`/admin/programs/${id}/export`),
    onSuccess: (content, exportedFormat) => {
      const text = exportedFormat === 'json' ? JSON.stringify(content, null, 2) : yaml.stringify(content);
      const url = URL.createObjectURL(
        new Blob([text], { type: exportedFormat === 'json' ? 'application/json' : 'application/yaml' }),
      );
      const link = document.createElement('a');
      link.href = url;
      link.download = `${content.slug}.${exportedFormat === 'json' ? 'json' : 'yaml'}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast(`Program exported as ${exportedFormat.toUpperCase()}.`, 'success');
    },
    onError: apiError,
  });
  if (query.isPending) return <Loading label="Opening content studio…" rows={6} />;
  if (query.error) return <QueryState error={query.error} retry={() => void query.refetch()} />;
  const program = query.data;
  if (!program) return null;
  const editorProgram: EditorProgram = program;
  const level = getLevel(editorProgram, selection);
  const module = getModule(editorProgram, selection);
  const lesson = getLesson(editorProgram, selection);
  const quiz = getQuiz(editorProgram, selection);
  return (
    <div className="content-studio">
      <PageHeading
        eyebrow="Content studio / Program editor"
        title={
          <>
            {program.title}
            <br />
            <em>Make it useful.</em>
          </>
        }
        description="Edit curriculum, review content and prepare a clear learning path."
        action={
          <Link
            to="/admin/programs"
            className="button button-outline"
            onClick={(event) => {
              if (dirty && !window.confirm('Discard unsaved changes and leave the editor?'))
                event.preventDefault();
            }}
          >
            ← All programs
          </Link>
        }
      />
      <div className="studio-actions">
        <div>
          <Pill tone={program.status === 'published' ? 'lime' : 'orange'}>{titleCase(program.status)}</Pill>
          <span>/{program.slug}</span>
          {dirty && <Pill tone="orange">Unsaved changes</Pill>}
        </div>
        <div>
          <Link to={`/programs/${program.slug}`} className="text-link">
            Preview learner view ↗
          </Link>
          <button
            type="button"
            className="button button-outline button-small"
            onClick={() => setImportOpen(true)}
          >
            Import JSON / YAML ↗
          </button>
          <button
            type="button"
            className="button button-outline button-small"
            disabled={exportContent.isPending}
            onClick={() => exportContent.mutate('json')}
          >
            Export JSON ↓
          </button>
          <button
            type="button"
            className="button button-outline button-small"
            disabled={exportContent.isPending}
            onClick={() => exportContent.mutate('yaml')}
          >
            Export YAML ↓
          </button>
        </div>
      </div>
      <div className="studio-grid">
        <aside className="content-tree" aria-label="Program structure">
          <div className="tree-heading">
            <small>PROGRAM STRUCTURE</small>
            <span>
              {program.levels.flatMap((level) => level.modules).flatMap((module) => module.lessons).length}{' '}
              lessons
            </span>
          </div>
          <button
            type="button"
            className={`tree-program ${selection.kind === 'program' ? 'active' : ''}`}
            onClick={() => select({ kind: 'program' })}
          >
            <span className="tree-icon" aria-hidden="true">
              {program.icon}
            </span>
            <span>
              {program.title}
              <small>Program settings</small>
            </span>
            <span aria-hidden="true">›</span>
          </button>
          <button className="tree-add" type="button" onClick={() => setCreating('level')}>
            + Add learning level
          </button>
          {program.levels.map((level) => (
            <div className="tree-level" key={level.id}>
              <button
                type="button"
                className={selection.kind === 'level' && selection.id === level.id ? 'active' : ''}
                onClick={() => select({ kind: 'level', id: level.id })}
              >
                <span aria-hidden="true">◫</span>
                {level.title}
                <small>{levelTitle(level.level)}</small>
              </button>
              {level.modules.map((module) => (
                <div className="tree-module" key={module.id}>
                  <button
                    type="button"
                    className={selection.kind === 'module' && selection.id === module.id ? 'active' : ''}
                    onClick={() => select({ kind: 'module', id: module.id })}
                  >
                    <span aria-hidden="true">⌄</span>
                    {module.title}
                    <small>{module.lessons.length} lessons</small>
                  </button>
                  {module.lessons.map((lesson) => (
                    <button
                      type="button"
                      className={`tree-lesson ${selection.kind === 'lesson' && selection.id === lesson.id ? 'active' : ''}`}
                      key={lesson.id}
                      onClick={() => select({ kind: 'lesson', id: lesson.id })}
                    >
                      <span
                        className={`tree-status ${lesson.reviewStatus}`}
                        aria-label={lesson.reviewStatus}
                      />
                      <span>
                        {lesson.title}
                        <small>
                          {titleCase(lesson.kind)} · {lesson.durationMin} min
                        </small>
                      </span>
                      {lesson.reviewStatus === 'draft' && <small className="draft-dot">Draft</small>}
                    </button>
                  ))}
                  {module.quiz && (
                    <button
                      type="button"
                      className={`tree-lesson tree-quiz ${selection.kind === 'quiz' && selection.scope === 'module' && selection.id === module.id ? 'active' : ''}`}
                      onClick={() => select({ kind: 'quiz', scope: 'module', id: module.id })}
                    >
                      <span aria-hidden="true">◎</span>
                      <span>
                        Module quiz<small>{module.quiz.questions.length} questions</small>
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="tree-add"
                    onClick={() => {
                      select({ kind: 'module', id: module.id });
                      setCreating('lesson');
                    }}
                  >
                    + Add lesson
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="tree-add"
                onClick={() => {
                  select({ kind: 'level', id: level.id });
                  setCreating('module');
                }}
              >
                + Add module
              </button>
              {(level as EditorLevel).exam && (
                <button
                  className={`tree-lesson tree-quiz ${selection.kind === 'quiz' && selection.scope === 'level' && selection.id === level.id ? 'active' : ''}`}
                  type="button"
                  onClick={() => select({ kind: 'quiz', scope: 'level', id: level.id })}
                >
                  <span aria-hidden="true">◎</span>
                  <span>
                    Level exam<small>{(level as EditorLevel).exam!.questions.length} questions</small>
                  </span>
                </button>
              )}
            </div>
          ))}
          <div className="tree-legend">
            <span>
              <i className="reviewed" /> Reviewed
            </span>
            <span>
              <i className="draft" /> Draft / in review
            </span>
          </div>
        </aside>
        <section className="content-editor">
          {creating ? (
            <CreateEntity
              kind={creating}
              program={program}
              levelId={level?.id}
              moduleId={module?.id}
              onDirty={markDirty}
              onClose={() => {
                if (!dirty || window.confirm('Discard unsaved changes?')) {
                  setDirty(false);
                  setCreating(null);
                }
              }}
              onSaved={async (newId) => {
                setDirty(false);
                setCreating(null);
                await refresh();
                if (creating === 'level') setSelection({ kind: 'level', id: newId });
                if (creating === 'module') setSelection({ kind: 'module', id: newId });
                if (creating === 'lesson') setSelection({ kind: 'lesson', id: newId });
              }}
            />
          ) : selection.kind === 'program' ? (
            <ProgramEditor
              program={program}
              onDirty={markDirty}
              onSaved={async () => {
                await refresh();
              }}
            />
          ) : selection.kind === 'level' && level ? (
            <LevelEditor level={level} onDirty={markDirty} onSaved={refresh} />
          ) : selection.kind === 'module' && module ? (
            <ModuleEditor module={module} onDirty={markDirty} onSaved={refresh} />
          ) : selection.kind === 'lesson' && lesson ? (
            <LessonEditor lesson={lesson} onDirty={markDirty} onSaved={refresh} />
          ) : selection.kind === 'quiz' ? (
            <QuizEditor
              key={`${selection.scope}-${selection.id}`}
              quiz={quiz}
              scope={selection.scope}
              scopeId={selection.id}
              onDirty={markDirty}
              onSaved={refresh}
            />
          ) : null}
        </section>
      </div>
      {importOpen && (
        <ImportPanel
          programId={id}
          onClose={() => setImportOpen(false)}
          onImported={async () => {
            setImportOpen(false);
            await refresh();
          }}
        />
      )}
    </div>
  );
}
function EditorHeader({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="editor-header">
      <div>
        <Eyebrow>{eyebrow}</Eyebrow>
        <h2>{title}</h2>
      </div>
      {children}
    </div>
  );
}
function Status({ draft }: { draft: boolean }) {
  return <Pill tone={draft ? 'orange' : 'lime'}>{draft ? 'Draft · in review' : 'Reviewed'}</Pill>;
}
function ProgramEditor({
  program,
  onDirty,
  onSaved,
}: {
  program: AdminProgramDto;
  onDirty: Dirty;
  onSaved: () => Promise<void>;
}) {
  const { toast, apiError } = useToast();
  const form = useForm<z.input<typeof programEditSchema>, unknown, z.output<typeof programEditSchema>>({
    resolver: zodResolver(programEditSchema),
    defaultValues: {
      title: program.title,
      tagline: program.tagline,
      summary: program.summary,
      descriptionMd: program.descriptionMd,
      category: program.category,
      accent: program.accent,
      icon: program.icon,
      coverPath: program.coverPath ?? '',
      status: program.status,
      priceCents: program.priceCents,
      currency: program.currency,
      sortOrder: program.sortOrder,
      estimatedHours: program.estimatedHours,
      prerequisites: program.prerequisites,
      standards: program.standards,
    },
  });
  useDirty(form, onDirty);
  const prerequisites = form.watch('prerequisites') ?? [];
  const standards = form.watch('standards') ?? [];
  const save = useMutation({
    mutationFn: (values: z.output<typeof programEditSchema>) =>
      api<AdminProgramDto>(`/admin/programs/${program.id}`, { method: 'PATCH', body: values }),
    onSuccess: async () => {
      toast('Program settings saved.', 'success');
      form.reset(form.getValues());
      await onSaved();
    },
    onError: apiError,
  });
  const publish = async (status: ProgramStatus) => {
    try {
      await api(`/admin/programs/${program.id}`, { method: 'PATCH', body: { status } });
      form.setValue('status', status, { shouldDirty: false });
      toast(
        status === 'published' ? 'Program published to the catalog.' : 'Program status updated.',
        'success',
      );
      await onSaved();
    } catch (error) {
      apiError(error);
    }
  };
  return (
    <>
      <EditorHeader eyebrow="Program settings" title="Shape the learning path.">
        <button
          className="button button-primary button-small"
          type="button"
          disabled={form.formState.isSubmitting || save.isPending}
          onClick={() => void form.handleSubmit((values) => save.mutate(values))()}
        >
          Save changes <span aria-hidden="true">→</span>
        </button>
      </EditorHeader>
      <div className="editor-tabs" role="tablist" aria-label="Program settings">
        <button type="button" role="tab" aria-selected="true">
          Essentials
        </button>
        <button
          type="button"
          onClick={() =>
            form.setValue(
              'descriptionMd',
              '## Your learning path\n\nDescribe what learners will build, why it matters and how each level connects.\n\n### What you will learn\n\nAdd clear, practical outcomes and the projects learners will complete.',
              { shouldDirty: true },
            )
          }
        >
          Starter markdown
        </button>
      </div>
      <form onSubmit={form.handleSubmit((values) => save.mutate(values))} noValidate>
        <section className="editor-section">
          <h3>The essentials</h3>
          <p className="muted">The identity and story of this learning program.</p>
          <div className="form-grid">
            <label className="field span-two">
              <span>Program title</span>
              <input {...form.register('title')} maxLength={160} />
              <FieldError id="editor-program-title-error" message={form.formState.errors.title?.message} />
            </label>
            <label className="field span-two">
              <span>Tagline</span>
              <input {...form.register('tagline')} maxLength={200} />
              <FieldError
                id="editor-program-tagline-error"
                message={form.formState.errors.tagline?.message}
              />
            </label>
            <label className="field span-two">
              <span>Summary</span>
              <textarea {...form.register('summary')} rows={3} maxLength={800} />
              <FieldError
                id="editor-program-summary-error"
                message={form.formState.errors.summary?.message}
              />
            </label>
            <label className="field">
              <span>Category</span>
              <input {...form.register('category')} list="program-categories" />
              <datalist id="program-categories">
                {PROGRAM_CATEGORIES.map((category) => (
                  <option key={category}>{category}</option>
                ))}
              </datalist>
              <FieldError
                id="editor-program-category-error"
                message={form.formState.errors.category?.message}
              />
            </label>
            <label className="field">
              <span>Publication status</span>
              <select {...form.register('status')}>
                {PROGRAM_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {titleCase(status)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Accent colour</span>
              <div className="color-input">
                <input
                  type="color"
                  value={form.watch('accent') ?? '#7067ff'}
                  onChange={(event) =>
                    form.setValue('accent', event.target.value, { shouldDirty: true, shouldValidate: true })
                  }
                />
                <input {...form.register('accent')} />
                <FieldError
                  id="editor-program-accent-error"
                  message={form.formState.errors.accent?.message}
                />
              </div>
            </label>
            <label className="field">
              <span>Icon letters</span>
              <input {...form.register('icon')} maxLength={4} />
              <FieldError id="editor-program-icon-error" message={form.formState.errors.icon?.message} />
            </label>
          </div>
        </section>
        <section className="editor-section">
          <h3>Program description</h3>
          <p className="muted">
            Supports Markdown. Tell the learner what they will understand, practise and build.
          </p>
          <label className="field">
            <span className="sr-only">Program description in Markdown</span>
            <textarea
              className="markdown-editor"
              {...form.register('descriptionMd')}
              rows={14}
              maxLength={20000}
            />
            <FieldError
              id="editor-program-description-error"
              message={form.formState.errors.descriptionMd?.message}
            />
          </label>
          <details className="editor-preview">
            <summary>Preview Markdown ↗</summary>
            <Markdown content={form.watch('descriptionMd')} />
          </details>
        </section>
        <section className="editor-section">
          <div className="panel-title">
            <h3>Prerequisites</h3>
            <button
              className="text-button"
              type="button"
              onClick={() => form.setValue('prerequisites', [...prerequisites, ''], { shouldDirty: true })}
            >
              + Add prerequisite
            </button>
          </div>
          {prerequisites.map((_, index) => (
            <div className="array-row" key={index}>
              <label className="field">
                <span className="sr-only">Prerequisite {index + 1}</span>
                <input {...form.register(`prerequisites.${index}`)} maxLength={300} />
              </label>
              <button
                type="button"
                className="icon-button"
                aria-label={`Remove prerequisite ${index + 1}`}
                onClick={() =>
                  form.setValue(
                    'prerequisites',
                    prerequisites.filter((_, position) => position !== index),
                    { shouldDirty: true, shouldValidate: true },
                  )
                }
              >
                ×
              </button>
            </div>
          ))}
          <FieldError
            id="editor-prerequisites-error"
            message={
              form.formState.errors.prerequisites?.message ??
              form.formState.errors.prerequisites?.root?.message
            }
          />
        </section>
        <section className="editor-section">
          <div className="panel-title">
            <h3>Alignment standards</h3>
            <button
              className="text-button"
              type="button"
              onClick={() =>
                form.setValue('standards', [...standards, { name: '', note: '', url: '' }], {
                  shouldDirty: true,
                })
              }
            >
              + Add alignment
            </button>
          </div>
          {standards.map((_, index) => (
            <div className="standard-edit" key={index}>
              <div className="panel-title">
                <span>Alignment {index + 1}</span>
                <button
                  className="icon-button"
                  type="button"
                  aria-label={`Remove alignment ${index + 1}`}
                  onClick={() =>
                    form.setValue(
                      'standards',
                      standards.filter((_, position) => position !== index),
                      { shouldDirty: true, shouldValidate: true },
                    )
                  }
                >
                  ×
                </button>
              </div>
              <div className="form-grid">
                <label className="field">
                  <span>Framework or standard</span>
                  <input {...form.register(`standards.${index}.name`)} maxLength={160} />
                  <FieldError
                    id={`program-standard-${index}-name`}
                    message={form.formState.errors.standards?.[index]?.name?.message}
                  />
                </label>
                <label className="field">
                  <span>Reference URL (optional, https)</span>
                  <input {...form.register(`standards.${index}.url`)} type="url" />
                  <FieldError
                    id={`program-standard-${index}-url`}
                    message={form.formState.errors.standards?.[index]?.url?.message}
                  />
                </label>
                <label className="field span-two">
                  <span>Note (optional)</span>
                  <input {...form.register(`standards.${index}.note`)} maxLength={400} />
                </label>
              </div>
            </div>
          ))}
        </section>
        <section className="editor-section">
          <h3>Access & delivery</h3>
          <div className="form-grid">
            <label className="field">
              <span>Price in minor units (cents)</span>
              <input
                type="number"
                min={0}
                max={1000000}
                {...form.register('priceCents', { valueAsNumber: true })}
              />
              <FieldError id="editor-price-error" message={form.formState.errors.priceCents?.message} />
            </label>
            <label className="field">
              <span>Currency</span>
              <input {...form.register('currency')} maxLength={3} />
              <FieldError id="editor-currency-error" message={form.formState.errors.currency?.message} />
            </label>
            <label className="field">
              <span>Estimated learning hours</span>
              <input
                type="number"
                step="0.5"
                min={0.5}
                max={2000}
                {...form.register('estimatedHours', {
                  setValueAs: (value) => (value === '' ? undefined : Number(value)),
                })}
              />
              <FieldError id="editor-hours-error" message={form.formState.errors.estimatedHours?.message} />
            </label>
            <label className="field">
              <span>Catalog sort order</span>
              <input type="number" min={0} {...form.register('sortOrder', { valueAsNumber: true })} />
            </label>
            <label className="field span-two">
              <span>
                Cover image path <small>(optional)</small>
              </span>
              <input
                {...form.register('coverPath', { setValueAs: (value) => (value === '' ? null : value) })}
                placeholder="/course-illustrations/data-science.webp"
              />
              <FieldError id="editor-cover-error" message={form.formState.errors.coverPath?.message} />
            </label>
          </div>
        </section>
        <FormAlert message={form.formState.errors.root?.message} />
        <div className="editor-save-bar">
          <div>
            <strong>Keep it clear and useful.</strong>
            <p>Saved settings update the learner catalog immediately.</p>
          </div>
          <button className="button button-primary" type="submit" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save program changes'} <span aria-hidden="true">→</span>
          </button>
        </div>
      </form>
      <section className="editor-section publish-section">
        <div>
          <h3>Ready to share?</h3>
          <p>
            Publishing makes this program available in the public catalog. Check the learning path before
            going live.
          </p>
        </div>
        {program.status === 'published' ? (
          <button
            type="button"
            className="button button-outline"
            onClick={() => {
              if (window.confirm('Move this program back to draft?')) void publish('draft');
            }}
          >
            Move to draft
          </button>
        ) : (
          <button
            type="button"
            className="button button-primary"
            onClick={() => {
              if (window.confirm('Publish this program to the learner catalog?')) void publish('published');
            }}
          >
            Publish program ↗
          </button>
        )}
        <button
          type="button"
          className="button button-danger button-small"
          onClick={() => {
            if (window.confirm('Archive this program? Learners will no longer see it publicly.'))
              void publish('archived');
          }}
        >
          Archive
        </button>
      </section>
    </>
  );
}
function LevelEditor({
  level,
  onDirty,
  onSaved,
}: {
  level: EditorLevel;
  onDirty: Dirty;
  onSaved: () => Promise<void>;
}) {
  const { toast, apiError } = useToast();
  const form = useForm<z.input<typeof levelEditSchema>, unknown, z.output<typeof levelEditSchema>>({
    resolver: zodResolver(levelEditSchema),
    defaultValues: {
      title: level.title,
      summary: level.summary,
      outcomes: level.outcomes,
      sortOrder: level.sortOrder,
    },
  });
  useDirty(form, onDirty);
  const outcomes = useFieldArray({ control: form.control, name: 'outcomes' });
  const save = useMutation({
    mutationFn: (values: z.output<typeof levelEditSchema>) =>
      api(`/admin/levels/${level.id}`, { method: 'PATCH', body: values }),
    onSuccess: async () => {
      toast('Learning level saved.', 'success');
      form.reset(form.getValues());
      await onSaved();
    },
    onError: apiError,
  });
  return (
    <>
      <EditorHeader eyebrow={`Level editor · ${levelTitle(level.level)}`} title="Define the next horizon.">
        <button
          type="button"
          className="button button-primary button-small"
          disabled={save.isPending}
          onClick={() => void form.handleSubmit((values) => save.mutate(values))()}
        >
          Save level →
        </button>
      </EditorHeader>
      <form onSubmit={form.handleSubmit((values) => save.mutate(values))} noValidate>
        <section className="editor-section">
          <div className="form-grid">
            <label className="field span-two">
              <span>Level title</span>
              <input {...form.register('title')} maxLength={80} />
              <FieldError id="level-title-error" message={form.formState.errors.title?.message} />
            </label>
            <label className="field span-two">
              <span>Level summary</span>
              <textarea {...form.register('summary')} rows={4} maxLength={600} />
              <FieldError id="level-summary-error" message={form.formState.errors.summary?.message} />
            </label>
            <label className="field">
              <span>Sort order</span>
              <input type="number" min={0} {...form.register('sortOrder', { valueAsNumber: true })} />
            </label>
          </div>
        </section>
        <section className="editor-section">
          <div className="panel-title">
            <h3>Learning outcomes</h3>
            <button
              type="button"
              className="text-button"
              onClick={() => outcomes.append({ text: '', bloom: 'understand' })}
            >
              + Add outcome
            </button>
          </div>
          <p className="muted">A clear outcome begins with an action the learner can demonstrate.</p>
          {outcomes.fields.map((item, index) => (
            <div className="outcome-edit" key={item.id}>
              <label className="field">
                <span>Outcome {index + 1}</span>
                <textarea {...form.register(`outcomes.${index}.text`)} rows={2} maxLength={400} />
              </label>
              <label className="field">
                <span>Bloom level</span>
                <select {...form.register(`outcomes.${index}.bloom`)}>
                  {BLOOM_LEVELS.map((bloom) => (
                    <option value={bloom} key={bloom}>
                      {titleCase(bloom)}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="icon-button"
                aria-label={`Remove outcome ${index + 1}`}
                onClick={() => outcomes.remove(index)}
              >
                ×
              </button>
            </div>
          ))}
        </section>
        <div className="editor-save-bar">
          <div>
            <strong>{outcomes.fields.length} learning outcomes</strong>
            <p>Make each outcome specific and observable.</p>
          </div>
          <button className="button button-primary" type="submit" disabled={save.isPending}>
            Save level changes →
          </button>
        </div>
      </form>
    </>
  );
}
function ModuleEditor({
  module,
  onDirty,
  onSaved,
}: {
  module: AdminModuleDto;
  onDirty: Dirty;
  onSaved: () => Promise<void>;
}) {
  const { toast, apiError } = useToast();
  const form = useForm<z.input<typeof moduleEditSchema>, unknown, z.output<typeof moduleEditSchema>>({
    resolver: zodResolver(moduleEditSchema),
    defaultValues: {
      title: module.title,
      summary: module.summary,
      objectives: module.objectives,
      estimatedMinutes: module.estimatedMinutes,
      standards: module.standards,
      sortOrder: module.sortOrder,
    },
  });
  useDirty(form, onDirty);
  const objectives = useFieldArray({ control: form.control, name: 'objectives' });
  const save = useMutation({
    mutationFn: (values: z.output<typeof moduleEditSchema>) =>
      api(`/admin/modules/${module.id}`, { method: 'PATCH', body: values }),
    onSuccess: async () => {
      toast('Module saved.', 'success');
      form.reset(form.getValues());
      await onSaved();
    },
    onError: apiError,
  });
  return (
    <>
      <EditorHeader eyebrow="Module editor" title="Connect concepts to practice.">
        <button
          type="button"
          className="button button-primary button-small"
          disabled={save.isPending}
          onClick={() => void form.handleSubmit((values) => save.mutate(values))()}
        >
          Save module →
        </button>
      </EditorHeader>
      <form onSubmit={form.handleSubmit((values) => save.mutate(values))} noValidate>
        <section className="editor-section">
          <div className="form-grid">
            <label className="field span-two">
              <span>Module title</span>
              <input {...form.register('title')} maxLength={200} />
              <FieldError id="module-title-error" message={form.formState.errors.title?.message} />
            </label>
            <label className="field span-two">
              <span>Module summary</span>
              <textarea {...form.register('summary')} rows={3} maxLength={600} />
              <FieldError id="module-summary-error" message={form.formState.errors.summary?.message} />
            </label>
            <label className="field">
              <span>Estimated minutes</span>
              <input
                type="number"
                min={0}
                max={5000}
                {...form.register('estimatedMinutes', { valueAsNumber: true })}
              />
            </label>
            <label className="field">
              <span>Sort order</span>
              <input type="number" min={0} {...form.register('sortOrder', { valueAsNumber: true })} />
            </label>
            <p className="field span-two">
              <span className="field-help">
                Slug: /{module.slug} · existing lesson URLs depend on this slug and cannot be edited.
              </span>
            </p>
          </div>
        </section>
        <section className="editor-section">
          <div className="panel-title">
            <h3>Practice objectives</h3>
            <button
              className="text-button"
              type="button"
              onClick={() => objectives.append({ text: '', bloom: 'apply' })}
            >
              + Add objective
            </button>
          </div>
          {objectives.fields.map((item, index) => (
            <div className="outcome-edit" key={item.id}>
              <label className="field">
                <span>Objective {index + 1}</span>
                <textarea {...form.register(`objectives.${index}.text`)} rows={2} maxLength={400} />
              </label>
              <label className="field">
                <span>Bloom level</span>
                <select {...form.register(`objectives.${index}.bloom`)}>
                  {BLOOM_LEVELS.map((bloom) => (
                    <option key={bloom} value={bloom}>
                      {titleCase(bloom)}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="icon-button"
                aria-label={`Remove objective ${index + 1}`}
                onClick={() => objectives.remove(index)}
              >
                ×
              </button>
            </div>
          ))}
        </section>
        <div className="editor-save-bar">
          <div>
            <strong>{module.lessons.length} lessons in this module</strong>
            <p>Add and edit lessons from the content tree.</p>
          </div>
          <button className="button button-primary" type="submit" disabled={save.isPending}>
            Save module changes →
          </button>
        </div>
      </form>
    </>
  );
}
function LessonEditor({
  lesson,
  onDirty,
  onSaved,
}: {
  lesson: AdminLessonDto;
  onDirty: Dirty;
  onSaved: () => Promise<void>;
}) {
  const { toast, apiError } = useToast();
  const [preview, setPreview] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const form = useForm<z.input<typeof lessonEditSchema>, unknown, z.output<typeof lessonEditSchema>>({
    resolver: zodResolver(lessonEditSchema),
    defaultValues: {
      title: lesson.title,
      kind: lesson.kind,
      summary: lesson.summary,
      contentMd: lesson.contentMd,
      videoUrl: lesson.videoUrl,
      durationMin: lesson.durationMin,
      isPreview: lesson.isPreview,
      reviewStatus: lesson.reviewStatus,
      sortOrder: lesson.sortOrder,
    },
  });
  useDirty(form, onDirty);
  const save = useMutation({
    mutationFn: (values: z.output<typeof lessonEditSchema>) =>
      api(`/admin/lessons/${lesson.id}`, { method: 'PATCH', body: values }),
    onSuccess: async () => {
      toast('Lesson saved.', 'success');
      form.reset(form.getValues());
      await onSaved();
    },
    onError: apiError,
  });
  const review = async () => {
    try {
      await api(`/admin/lessons/${lesson.id}`, { method: 'PATCH', body: { reviewStatus: 'reviewed' } });
      form.setValue('reviewStatus', 'reviewed', { shouldDirty: false });
      toast('Lesson marked as reviewed.', 'success');
      await onSaved();
    } catch (error) {
      apiError(error);
    }
  };
  const removeResource = async (id: string) => {
    if (!window.confirm('Remove this resource from the lesson?')) return;
    try {
      await api(`/admin/resources/${id}`, { method: 'DELETE' });
      await onSaved();
      toast('Resource removed.', 'success');
    } catch (error) {
      apiError(error);
    }
  };
  return (
    <>
      <EditorHeader
        eyebrow={`Lesson editor · ${titleCase(lesson.kind)}`}
        title="Turn ideas into understanding."
      >
        <Status draft={lesson.reviewStatus === 'draft'} />
        {lesson.reviewStatus === 'draft' && (
          <button type="button" className="button button-outline button-small" onClick={() => void review()}>
            Mark reviewed ✓
          </button>
        )}
        <button
          className="button button-primary button-small"
          disabled={save.isPending}
          onClick={() => void form.handleSubmit((values) => save.mutate(values))()}
        >
          Save lesson →
        </button>
      </EditorHeader>
      <form onSubmit={form.handleSubmit((values) => save.mutate(values))} noValidate>
        <section className="editor-section">
          <div className="form-grid">
            <label className="field span-two">
              <span>Lesson title</span>
              <input {...form.register('title')} maxLength={160} />
              <FieldError id="lesson-title-error" message={form.formState.errors.title?.message} />
            </label>
            <label className="field">
              <span>Lesson type</span>
              <select {...form.register('kind')}>
                {LESSON_KINDS.map((kind) => (
                  <option value={kind} key={kind}>
                    {titleCase(kind)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Duration (minutes)</span>
              <input
                type="number"
                min={0}
                max={600}
                {...form.register('durationMin', { valueAsNumber: true })}
              />
            </label>
            <label className="field span-two">
              <span>Lesson summary</span>
              <textarea {...form.register('summary')} rows={3} maxLength={600} />
              <FieldError id="lesson-summary-error" message={form.formState.errors.summary?.message} />
            </label>
            <label className="field span-two">
              <span>
                YouTube or Vimeo URL <small>(optional)</small>
              </span>
              <input
                type="url"
                {...form.register('videoUrl')}
                placeholder="https://www.youtube.com/watch?v=…"
              />
              <FieldError id="lesson-video-error" message={form.formState.errors.videoUrl?.message} />
            </label>
          </div>
          <div className="form-between">
            <label className="check-field">
              <input type="checkbox" {...form.register('isPreview')} />
              <span>Open as a free lesson preview</span>
            </label>
            <label className="field compact-field">
              <span>Review status</span>
              <select {...form.register('reviewStatus')}>
                <option value="draft">Draft / in review</option>
                <option value="reviewed">Reviewed</option>
              </select>
            </label>
          </div>
          <p className="small-note">Slug /{lesson.slug} · preserve this URL for existing learner links.</p>
        </section>
        <section className="editor-section">
          <div className="panel-title">
            <div>
              <h3>Learning content</h3>
              <p className="muted">Markdown supports headings, code blocks, tables and links.</p>
            </div>
            <div className="editor-tabs compact-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={!preview} onClick={() => setPreview(false)}>
                Write
              </button>
              <button type="button" role="tab" aria-selected={preview} onClick={() => setPreview(true)}>
                Preview
              </button>
            </div>
          </div>
          {preview ? (
            <div className="editor-markdown-preview">
              <Markdown content={form.watch('contentMd')} />
            </div>
          ) : (
            <>
              <label className="field">
                <span className="sr-only">Lesson learning content in Markdown</span>
                <textarea
                  className="markdown-editor"
                  rows={22}
                  maxLength={60000}
                  {...form.register('contentMd')}
                />
                <FieldError id="lesson-content-error" message={form.formState.errors.contentMd?.message} />
              </label>
              <div className="markdown-hints">
                <button
                  type="button"
                  className="text-button"
                  onClick={() =>
                    form.setValue(
                      'contentMd',
                      `${form.getValues('contentMd')}\n\n## Concept\n\nExplain the idea in plain language.\n\n## Practice\n\nWrite the steps for a practical exercise.`,
                      { shouldDirty: true },
                    )
                  }
                >
                  Insert section
                </button>
                <button
                  type="button"
                  className="text-button"
                  onClick={() =>
                    form.setValue(
                      'contentMd',
                      `${form.getValues('contentMd')}\n\n\`\`\`python\nprint("Build something useful.")\n\`\`\``,
                      { shouldDirty: true },
                    )
                  }
                >
                  Insert code block
                </button>
                <span>Markdown · {form.watch('contentMd')?.length ?? 0} characters</span>
              </div>
            </>
          )}
        </section>
        <div className="editor-save-bar">
          <div>
            <strong>Draft is visible for staff review.</strong>
            <p>Mark the lesson reviewed only after checking the content and outcomes.</p>
          </div>
          <button className="button button-primary" type="submit" disabled={save.isPending}>
            Save lesson changes →
          </button>
        </div>
      </form>
      <section className="editor-section">
        <div className="panel-title">
          <div>
            <h3>Lesson resources</h3>
            <p className="muted">Attach useful guides, notebooks, datasets or tools.</p>
          </div>
        </div>
        {lesson.resources.map((resource) => (
          <div className="resource-edit-row" key={resource.id}>
            <span aria-hidden="true">{resource.kind === 'code' ? '</>' : '↗'}</span>
            <div>
              <a href={resource.url} target="_blank" rel="noopener noreferrer">
                {resource.label} ↗
              </a>
              <small>{titleCase(resource.kind)}</small>
            </div>
            <button
              type="button"
              className="icon-button"
              aria-label={`Remove resource ${resource.label}`}
              onClick={() => void removeResource(resource.id)}
            >
              ×
            </button>
          </div>
        ))}
        <details className="add-resource">
          <summary>+ Add lesson resource</summary>
          <ValidatedForm
            schema={resourceUpsertSchema}
            defaultValues={{ label: '', url: '', kind: 'link', sortOrder: lesson.resources.length }}
            submitLabel="Add resource"
            submit={async (values) => {
              await api(`/admin/lessons/${lesson.id}/resources`, { method: 'POST', body: values });
              toast('Resource added.', 'success');
              await onSaved();
            }}
          >
            {(form) => (
              <div className="form-grid">
                <label className="field">
                  <span>Resource label</span>
                  <input {...form.register('label')} />
                  <FieldError id="resource-label-error" message={form.formState.errors.label?.message} />
                </label>
                <label className="field">
                  <span>Resource type</span>
                  <select {...form.register('kind')}>
                    {RESOURCE_KINDS.map((kind) => (
                      <option key={kind} value={kind}>
                        {titleCase(kind)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field span-two">
                  <span>Secure URL (https)</span>
                  <input type="url" {...form.register('url')} />
                  <FieldError id="resource-url-error" message={form.formState.errors.url?.message} />
                </label>
              </div>
            )}
          </ValidatedForm>
        </details>
      </section>
      <section className="editor-section danger-panel">
        <h3>Remove lesson</h3>
        <p className="muted">
          This permanently removes the lesson and associated resources. Lesson progress and submissions can
          make deletion fail; archive the program if you need to preserve history.
        </p>
        <button
          type="button"
          className="button button-danger button-small"
          onClick={() => setDeleteConfirm(true)}
        >
          Delete lesson
        </button>
      </section>
      <ConfirmDialog
        open={deleteConfirm}
        title="Delete this lesson permanently?"
        danger
        pending={deleting}
        label="Delete lesson"
        onClose={() => setDeleteConfirm(false)}
        onConfirm={async () => {
          setDeleting(true);
          try {
            await api(`/admin/lessons/${lesson.id}`, { method: 'DELETE' });
            form.reset(form.getValues());
            await onSaved();
            toast('Lesson deleted.', 'success');
            setDeleteConfirm(false);
          } catch (error) {
            apiError(error);
          } finally {
            setDeleting(false);
          }
        }}
      >
        <p>This removes “{lesson.title}” and its resources. Existing learner records may prevent deletion.</p>
      </ConfirmDialog>
    </>
  );
}
function QuizEditor({
  quiz,
  scope,
  scopeId,
  onDirty,
  onSaved,
}: {
  quiz: AdminQuizDto | undefined;
  scope: 'module' | 'level' | 'program';
  scopeId: string;
  onDirty: Dirty;
  onSaved: () => Promise<void>;
}) {
  const { toast, apiError } = useToast();
  const form = useForm<z.input<typeof checkedQuizSchema>, unknown, z.output<typeof checkedQuizSchema>>({
    resolver: zodResolver(checkedQuizSchema),
    defaultValues: {
      title: quiz?.title ?? (scope === 'program' ? 'Professional assessment' : 'Knowledge check'),
      kind: quiz?.kind ?? (scope === 'program' || scope === 'level' ? 'exam' : 'quiz'),
      passPercent: quiz?.passPercent ?? 70,
      maxAttempts: quiz?.maxAttempts ?? 3,
      timeLimitMin: quiz?.timeLimitMin ?? null,
      sortOrder: quiz?.sortOrder ?? 0,
      questions:
        quiz?.questions.map((question) => ({
          kind: question.kind,
          promptMd: question.promptMd,
          explanationMd: question.explanationMd,
          points: question.points,
          bloom: question.bloom,
          difficulty: question.difficulty,
          options: question.options.map((option) => ({ label: option.label, correct: option.correct })),
        })) ?? [],
    },
  });
  useDirty(form, onDirty);
  const questions = useFieldArray({ control: form.control, name: 'questions' });
  const save = useMutation({
    mutationFn: (values: z.output<typeof checkedQuizSchema>) =>
      api(
        `/admin/${scope === 'module' ? 'modules' : scope === 'level' ? 'levels' : 'programs'}/${scopeId}/quiz`,
        { method: 'POST', body: values },
      ),
    onSuccess: async () => {
      toast('Assessment saved.', 'success');
      form.reset(form.getValues());
      await onSaved();
    },
    onError: apiError,
  });
  const addQuestion = () =>
    questions.append({
      kind: 'single_choice',
      promptMd: '',
      explanationMd: '',
      points: 1,
      options: [
        { label: '', correct: true },
        { label: '', correct: false },
      ],
    });
  return (
    <>
      <EditorHeader eyebrow={`Assessment editor · ${titleCase(scope)}`} title="Make progress measurable.">
        <button
          type="button"
          className="button button-primary button-small"
          disabled={save.isPending}
          onClick={() => void form.handleSubmit((values) => save.mutate(values))()}
        >
          Save assessment →
        </button>
      </EditorHeader>
      <form onSubmit={form.handleSubmit((values) => save.mutate(values))} noValidate>
        <section className="editor-section">
          <div className="form-grid">
            <label className="field span-two">
              <span>Assessment title</span>
              <input {...form.register('title')} maxLength={200} />
              <FieldError id="quiz-title-error" message={form.formState.errors.title?.message} />
            </label>
            <label className="field">
              <span>Assessment type</span>
              <select {...form.register('kind')}>
                <option value="quiz">Quiz</option>
                <option value="exam">Exam</option>
              </select>
            </label>
            <label className="field">
              <span>Pass mark (%)</span>
              <input
                type="number"
                min={1}
                max={100}
                {...form.register('passPercent', { valueAsNumber: true })}
              />
            </label>
            <label className="field">
              <span>Attempts allowed</span>
              <input
                type="number"
                min={1}
                max={20}
                {...form.register('maxAttempts', { valueAsNumber: true })}
              />
            </label>
            <label className="field">
              <span>Time limit (minutes, optional)</span>
              <input
                type="number"
                min={1}
                max={600}
                {...form.register('timeLimitMin', {
                  setValueAs: (value) => (value === '' ? null : Number(value)),
                })}
              />
            </label>
          </div>
          {quiz && (
            <div className="notice">
              Saving replaces the assessment's questions. Review historical attempts before changing published
              questions; new question IDs can affect existing result details.
            </div>
          )}
        </section>
        <section className="editor-section">
          <div className="panel-title">
            <div>
              <h3>
                Questions <span className="muted">({questions.fields.length})</span>
              </h3>
              <p className="muted">A complete assessment has at least three questions.</p>
            </div>
            <button type="button" className="button button-outline button-small" onClick={addQuestion}>
              + Add question
            </button>
          </div>
          {!questions.fields.length && (
            <EmptyState title="No questions yet." icon="◎">
              <p>Add a question, write a clear prompt and select the correct answers.</p>
            </EmptyState>
          )}
          {questions.fields.map((question, index) => (
            <QuizQuestionEditor
              key={question.id}
              form={form}
              index={index}
              remove={() => questions.remove(index)}
            />
          ))}
          <FieldError
            id="quiz-questions-error"
            message={
              form.formState.errors.questions?.root?.message ??
              (Array.isArray(form.formState.errors.questions)
                ? 'Review each question and its answers.'
                : undefined)
            }
          />
        </section>
        <div className="editor-save-bar">
          <div>
            <strong>
              {questions.fields.length} questions · {form.watch('passPercent')}% to pass
            </strong>
            <p>Assessment criteria are visible to learners before an attempt.</p>
          </div>
          <button className="button button-primary" type="submit" disabled={save.isPending}>
            Save assessment changes →
          </button>
        </div>
      </form>
    </>
  );
}
function QuizQuestionEditor({
  form,
  index,
  remove,
}: {
  form: UseFormReturn<z.input<typeof checkedQuizSchema>, unknown, z.output<typeof checkedQuizSchema>>;
  index: number;
  remove: () => void;
}) {
  const options = useFieldArray({ control: form.control, name: `questions.${index}.options` });
  const kind = form.watch(`questions.${index}.kind`);
  const updateKind = (next: QuestionKind) => {
    form.setValue(`questions.${index}.kind`, next, { shouldDirty: true, shouldValidate: true });
    if (next === 'true_false')
      form.setValue(
        `questions.${index}.options`,
        [
          { label: 'True', correct: true },
          { label: 'False', correct: false },
        ],
        { shouldDirty: true, shouldValidate: true },
      );
  };
  return (
    <article className="question-editor">
      <div className="panel-title">
        <span className="question-editor-number">Question {String(index + 1).padStart(2, '0')}</span>
        <button type="button" className="text-button danger-text" onClick={remove}>
          Remove
        </button>
      </div>
      <div className="form-grid">
        <label className="field">
          <span>Question type</span>
          <select value={kind} onChange={(event) => updateKind(event.target.value as QuestionKind)}>
            {QUESTION_KINDS.map((kind) => (
              <option value={kind} key={kind}>
                {titleCase(kind)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Points</span>
          <input
            type="number"
            min={1}
            max={20}
            {...form.register(`questions.${index}.points`, { valueAsNumber: true })}
          />
        </label>
        <label className="field span-two">
          <span>Prompt (Markdown)</span>
          <textarea rows={3} maxLength={4000} {...form.register(`questions.${index}.promptMd`)} />
          <FieldError
            id={`question-${index}-prompt-error`}
            message={form.formState.errors.questions?.[index]?.promptMd?.message}
          />
        </label>
        <label className="field span-two">
          <span>Explanation shown after submission (Markdown, optional)</span>
          <textarea rows={2} maxLength={4000} {...form.register(`questions.${index}.explanationMd`)} />
        </label>
      </div>
      <div className="options-heading">
        <span>Answer options</span>
        <small>
          {kind === 'multi_choice'
            ? 'Select two or more correct answers'
            : 'Select exactly one correct answer'}
        </small>
        {kind !== 'true_false' && options.fields.length < 8 && (
          <button
            type="button"
            className="text-button"
            onClick={() => options.append({ label: '', correct: false })}
          >
            + Add option
          </button>
        )}
      </div>
      <div className="option-editor-list">
        {options.fields.map((option, optionIndex) => (
          <div className="option-editor-row" key={option.id}>
            <label className="check-field">
              <input
                type="checkbox"
                aria-label={`Option ${optionIndex + 1} is correct`}
                checked={form.watch(`questions.${index}.options.${optionIndex}.correct`)}
                onChange={(event) => {
                  if (kind !== 'multi_choice' && event.target.checked)
                    form.setValue(
                      `questions.${index}.options`,
                      options.fields.map((_, i) => ({
                        label: form.getValues(`questions.${index}.options.${i}.label`) ?? '',
                        correct: i === optionIndex,
                      })),
                      { shouldDirty: true, shouldValidate: true },
                    );
                  else
                    form.setValue(`questions.${index}.options.${optionIndex}.correct`, event.target.checked, {
                      shouldDirty: true,
                      shouldValidate: true,
                    });
                }}
              />
              <span>Correct</span>
            </label>
            <label className="field">
              <span className="sr-only">Option {optionIndex + 1} label</span>
              <input
                {...form.register(`questions.${index}.options.${optionIndex}.label`)}
                readOnly={kind === 'true_false'}
                maxLength={400}
                placeholder="Answer option"
              />
            </label>
            {kind !== 'true_false' && (
              <button
                type="button"
                className="icon-button"
                disabled={options.fields.length <= 2}
                aria-label={`Remove answer option ${optionIndex + 1}`}
                onClick={() => options.remove(optionIndex)}
              >
                ×
              </button>
            )}
          </div>
        ))}
      </div>
      <FieldError
        id={`question-${index}-options-error`}
        message={
          form.formState.errors.questions?.[index]?.options?.root?.message ??
          form.formState.errors.questions?.[index]?.options?.message ??
          (Array.isArray(form.formState.errors.questions?.[index]?.options)
            ? 'Check that the correct answer selection matches the question type.'
            : undefined)
        }
      />
    </article>
  );
}
function CreateEntity({
  kind,
  program,
  levelId,
  moduleId,
  onDirty,
  onClose,
  onSaved,
}: {
  kind: 'level' | 'module' | 'lesson';
  program: AdminProgramDto;
  levelId?: string;
  moduleId?: string;
  onDirty: Dirty;
  onClose: () => void;
  onSaved: (id: string) => Promise<void>;
}) {
  if (kind === 'level')
    return <CreateLevel program={program} onDirty={onDirty} onClose={onClose} onSaved={onSaved} />;
  if (kind === 'module')
    return levelId ? (
      <CreateModule levelId={levelId} onDirty={onDirty} onClose={onClose} onSaved={onSaved} />
    ) : null;
  return moduleId ? (
    <CreateLesson moduleId={moduleId} onDirty={onDirty} onClose={onClose} onSaved={onSaved} />
  ) : null;
}
function CreateLevel({
  program,
  onDirty,
  onClose,
  onSaved,
}: {
  program: AdminProgramDto;
  onDirty: Dirty;
  onClose: () => void;
  onSaved: (id: string) => Promise<void>;
}) {
  const { toast } = useToast();
  const form = useForm<z.input<typeof levelUpsertSchema>, unknown, z.output<typeof levelUpsertSchema>>({
    resolver: zodResolver(levelUpsertSchema),
    defaultValues: {
      level: LEVELS.find((level) => !program.levels.some((item) => item.level === level)) ?? 'beginner',
      title: '',
      summary: '',
      outcomes: [],
      sortOrder: program.levels.length,
    },
  });
  useDirty(form, onDirty);
  return (
    <>
      <EditorHeader eyebrow="New learning level" title="Open a new horizon.">
        <button type="button" className="icon-button" onClick={onClose} aria-label="Cancel new level">
          ×
        </button>
      </EditorHeader>
      <ValidatedForm
        schema={levelUpsertSchema}
        defaultValues={form.getValues()}
        submitLabel="Create learning level"
        submit={async (values) => {
          const result = await api<{ id: string }>('/admin/levels', {
            method: 'POST',
            body: { ...values, programId: program.id },
          });
          toast('Level created.', 'success');
          await onSaved(result.id);
        }}
      >
        {(form) => (
          <section className="editor-section">
            <label className="field">
              <span>Level</span>
              <select {...form.register('level')}>
                {LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {levelTitle(level)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Level title</span>
              <input {...form.register('title')} />
              <FieldError id="new-level-title-error" message={form.formState.errors.title?.message} />
            </label>
            <label className="field">
              <span>Summary</span>
              <textarea rows={4} {...form.register('summary')} />
              <FieldError id="new-level-summary-error" message={form.formState.errors.summary?.message} />
            </label>
          </section>
        )}
      </ValidatedForm>
    </>
  );
}
function CreateModule({
  levelId,
  onDirty,
  onClose,
  onSaved,
}: {
  levelId: string;
  onDirty: Dirty;
  onClose: () => void;
  onSaved: (id: string) => Promise<void>;
}) {
  const { toast } = useToast();
  const form = useForm<z.input<typeof moduleUpsertSchema>>({
    resolver: zodResolver(moduleUpsertSchema),
    defaultValues: {
      slug: '',
      title: '',
      summary: '',
      objectives: [],
      estimatedMinutes: 90,
      standards: [],
      sortOrder: 0,
    },
  });
  useDirty(form, onDirty);
  return (
    <>
      <EditorHeader eyebrow="New practical module" title="Connect learning to doing.">
        <button type="button" className="icon-button" onClick={onClose} aria-label="Cancel new module">
          ×
        </button>
      </EditorHeader>
      <ValidatedForm
        schema={moduleUpsertSchema}
        defaultValues={form.getValues()}
        submitLabel="Create module"
        submit={async (values) => {
          const result = await api<{ id: string }>('/admin/modules', {
            method: 'POST',
            body: { ...values, levelId },
          });
          toast('Module created.', 'success');
          await onSaved(result.id);
        }}
      >
        {(form) => (
          <section className="editor-section">
            <label className="field">
              <span>Module title</span>
              <input {...form.register('title')} />
              <FieldError id="new-module-title-error" message={form.formState.errors.title?.message} />
            </label>
            <label className="field">
              <span>Slug</span>
              <input {...form.register('slug')} placeholder="data-and-decisions" />
              <FieldError id="new-module-slug-error" message={form.formState.errors.slug?.message} />
            </label>
            <label className="field">
              <span>Summary</span>
              <textarea rows={4} {...form.register('summary')} />
              <FieldError id="new-module-summary-error" message={form.formState.errors.summary?.message} />
            </label>
            <label className="field">
              <span>Estimated minutes</span>
              <input type="number" {...form.register('estimatedMinutes', { valueAsNumber: true })} />
            </label>
          </section>
        )}
      </ValidatedForm>
    </>
  );
}
function CreateLesson({
  moduleId,
  onDirty,
  onClose,
  onSaved,
}: {
  moduleId: string;
  onDirty: Dirty;
  onClose: () => void;
  onSaved: (id: string) => Promise<void>;
}) {
  const { toast } = useToast();
  const form = useForm<z.input<typeof lessonUpsertSchema>>({
    resolver: zodResolver(lessonUpsertSchema),
    defaultValues: {
      slug: '',
      title: '',
      kind: 'concept',
      summary: '',
      contentMd: '',
      videoUrl: '',
      durationMin: 15,
      isPreview: false,
      reviewStatus: 'draft',
      sortOrder: 0,
    },
  });
  useDirty(form, onDirty);
  return (
    <>
      <EditorHeader eyebrow="New lesson" title="Give an idea a practical shape.">
        <button type="button" className="icon-button" onClick={onClose} aria-label="Cancel new lesson">
          ×
        </button>
      </EditorHeader>
      <ValidatedForm
        schema={lessonUpsertSchema}
        defaultValues={form.getValues()}
        submitLabel="Create lesson"
        submit={async (values) => {
          const result = await api<{ id: string }>('/admin/lessons', {
            method: 'POST',
            body: { ...values, moduleId },
          });
          toast('Lesson created as a draft.', 'success');
          await onSaved(result.id);
        }}
      >
        {(form) => (
          <section className="editor-section">
            <div className="form-grid">
              <label className="field span-two">
                <span>Lesson title</span>
                <input {...form.register('title')} />
                <FieldError id="new-lesson-title-error" message={form.formState.errors.title?.message} />
              </label>
              <label className="field">
                <span>Slug</span>
                <input {...form.register('slug')} placeholder="your-first-model" />
                <FieldError id="new-lesson-slug-error" message={form.formState.errors.slug?.message} />
              </label>
              <label className="field">
                <span>Lesson type</span>
                <select {...form.register('kind')}>
                  {LESSON_KINDS.map((kind) => (
                    <option value={kind} key={kind}>
                      {titleCase(kind)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field span-two">
                <span>Summary</span>
                <textarea rows={3} {...form.register('summary')} />
                <FieldError id="new-lesson-summary-error" message={form.formState.errors.summary?.message} />
              </label>
              <label className="field">
                <span>Duration (minutes)</span>
                <input type="number" {...form.register('durationMin', { valueAsNumber: true })} />
              </label>
              <label className="check-field">
                <input type="checkbox" {...form.register('isPreview')} />
                <span>Free preview</span>
              </label>
              <label className="field span-two">
                <span>Markdown content</span>
                <textarea
                  className="markdown-editor"
                  rows={14}
                  {...form.register('contentMd')}
                  placeholder="## Start with the idea\n\nWrite your lesson here."
                />
              </label>
            </div>
          </section>
        )}
      </ValidatedForm>
    </>
  );
}
function ImportPanel({
  programId,
  onClose,
  onImported,
}: {
  programId: string;
  onClose: () => void;
  onImported: () => Promise<void>;
}) {
  const { toast } = useToast();
  const [text, setText] = useState('');
  const [format, setFormat] = useState<'json' | 'yaml'>('json');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<'draft' | 'review' | 'published'>('draft');
  const [reviewed, setReviewed] = useState(false);
  const importContent = async () => {
    setError('');
    setPending(true);
    try {
      const raw: unknown = format === 'json' ? JSON.parse(text) : yaml.parse(text);
      const content = contentProgramSchema.parse(raw);
      const issues = validateProgramContent(content);
      if (issues.length) throw new Error(issues.join(' '));
      const parsed = contentProgramSchema.safeParse(raw);
      if (!parsed.success)
        throw new Error(
          parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('\n'),
        );
      await api(`/admin/content/import`, {
        method: 'POST',
        body: { content: parsed.data, status, reviewed },
      });
      toast('Content imported. The program tree is refreshed.', 'success');
      await onImported();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setPending(false);
    }
  };
  return (
    <div
      className="editor-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !pending) onClose();
      }}
    >
      <section className="import-modal" role="dialog" aria-modal="true" aria-label="Import learning content">
        <div className="panel-title">
          <div>
            <Eyebrow>Content portability</Eyebrow>
            <h2>Import a learning program.</h2>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Close import"
            disabled={pending}
          >
            ×
          </button>
        </div>
        <p className="muted">
          Paste JSON or YAML using the content schema. Import creates a new program with all three levels,
          modules, lessons and assessments.
        </p>
        <div className="import-options">
          <label className="field">
            <span>Format</span>
            <select value={format} onChange={(event) => setFormat(event.target.value as 'json' | 'yaml')}>
              <option value="json">JSON</option>
              <option value="yaml">YAML</option>
            </select>
          </label>
          <label className="field">
            <span>Upload a file</span>
            <input
              type="file"
              accept=".json,.yaml,.yml,application/json,text/yaml"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                if (file) {
                  setText(await file.text());
                  setFormat(file.name.endsWith('.yaml') || file.name.endsWith('.yml') ? 'yaml' : 'json');
                }
              }}
            />
          </label>
          <label className="field">
            <span>Import status</span>
            <select value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
              <option value="draft">Draft</option>
              <option value="review">In review</option>
              <option value="published">Published</option>
            </select>
          </label>
          <label className="check-field">
            <input
              type="checkbox"
              checked={reviewed}
              onChange={(event) => setReviewed(event.target.checked)}
            />
            <span>Mark imported lessons reviewed</span>
          </label>
        </div>
        <label className="field">
          <span>Content text</span>
          <textarea
            className="import-textarea"
            rows={14}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={'{\n  "slug": "your-program",\n  "title": "Your program",\n  "levels": [...]\n}'}
            aria-describedby="import-error"
          />
        </label>
        <FormAlert message={error} />
        <div className="modal-actions">
          <button type="button" className="button button-outline" disabled={pending} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="button button-primary"
            disabled={pending || !text.trim()}
            onClick={() => void importContent()}
          >
            {pending ? 'Validating & importing…' : 'Import program ↗'}
          </button>
        </div>
        <p className="small-note">
          Reference program {programId.slice(0, 8)} · Export the current program first to see a complete
          content example.
        </p>
      </section>
    </div>
  );
}
