import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import {
  useForm,
  type DefaultValues,
  type FieldValues,
  type Path,
  type Resolver,
  type UseFormReturn,
} from 'react-hook-form';
import { useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import { passwordStrength } from '@shared/validation';
import { feedbackSchema } from '@shared/api';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import type { z } from 'zod';
import { ApiError, api } from '../api/client';
import { useToast } from '../contexts';
import { initials, errorMessage } from '../lib/format';
import { staff, administrator } from '../lib/format';
import { useSession } from '../contexts';

export type IconName =
  | 'compass'
  | 'route'
  | 'play'
  | 'award'
  | 'clock'
  | 'sparkles'
  | 'lock'
  | 'check'
  | 'arrow'
  | 'book'
  | 'chart';
export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, React.ReactNode> = {
    compass: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="m15 9-2 4-4 2 2-4 4-2Z" />
      </>
    ),
    route: (
      <>
        <circle cx="5" cy="6" r="2" />
        <circle cx="19" cy="18" r="2" />
        <path d="M5 8v5a5 5 0 0 0 5 5h7M7 6h7a3 3 0 0 1 0 6h-4" />
      </>
    ),
    play: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="m10 8 6 4-6 4V8Z" />
      </>
    ),
    award: (
      <>
        <circle cx="12" cy="9" r="5" />
        <path d="m8 13-2 8 6-3 6 3-2-8m-4-8V2m0 3v2" />
      </>
    ),
    clock: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </>
    ),
    sparkles: (
      <>
        <path d="m12 3 1.5 5.5L19 10l-5.5 1.5L12 17l-1.5-5.5L5 10l5.5-1.5L12 3ZM19 16l.7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7L19 16Z" />
      </>
    ),
    lock: (
      <>
        <rect x="5" y="10" width="14" height="11" rx="3" />
        <path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2" />
      </>
    ),
    check: <path d="m5 12 4 4L19 6" />,
    arrow: <path d="M4 12h16m-6-6 6 6-6 6" />,
    book: (
      <>
        <path d="M4 4h6a3 3 0 0 1 3 3v13a3 3 0 0 0-3-3H4V4Zm16 0h-6a3 3 0 0 0-3 3v13a3 3 0 0 1 3-3h6V4Z" />
      </>
    ),
    chart: (
      <>
        <path d="M4 20V11m6 9V4m6 16v-6m6 6V8" />
        <path d="M2 20h20" />
      </>
    ),
  };
  return (
    <svg
      className="ui-icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths[name]}
    </svg>
  );
}
export function CoverImage({
  src,
  alt = '',
  icon,
  fallbackText = 'Start. Practice. Grow.',
}: {
  src?: string | null;
  alt?: string;
  icon: string;
  fallbackText?: string;
}) {
  const [imageState, setImageState] = useState<'loading' | 'loaded' | 'failed'>('loading');
  return (
    <span className={`media-image-layer ${imageState === 'loaded' ? 'loaded' : ''}`}>
      <span className="media-fallback">
        <span aria-hidden="true">{icon}</span>
        <small>{fallbackText}</small>
      </span>
      {src && imageState !== 'failed' && (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          onLoad={() => setImageState('loaded')}
          onError={() => setImageState('failed')}
        />
      )}
    </span>
  );
}

export function PageTitle({ children, title }: { children?: string; title?: string }) {
  useEffect(() => {
    document.title = `${title ?? (typeof children === 'string' ? children : 'Academy')} · Intelligence Systems`;
  }, [title, children]);
  return null;
}
export function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="eyebrow">{children}</p>;
}
export function PageHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        {eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
        <h1>{title}</h1>
        {description && <p className="page-description">{description}</p>}
      </div>
      {action && <div className="heading-action">{action}</div>}
    </div>
  );
}
export function Pill({ children, tone = 'default' }: { children: ReactNode; tone?: string }) {
  return <span className={`pill pill-${tone}`}>{children}</span>;
}
export function Avatar({ name, size = 42 }: { name: string; size?: number }) {
  return (
    <span className="avatar" style={{ width: size, height: size }} aria-hidden="true">
      {initials(name)}
    </span>
  );
}
export function Progress({ value, label }: { value: number; label?: string }) {
  const id = useId();
  const amount = Math.max(0, Math.min(100, value));
  return (
    <div className="progress-wrap">
      {label && (
        <div className="progress-label">
          <span>{label}</span>
          <strong>{amount}%</strong>
        </div>
      )}
      <div
        className="progress-track"
        role="progressbar"
        aria-label={label ?? 'Course progress'}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={amount}
        aria-describedby={label ? id : undefined}
      >
        <span style={{ width: `${amount}%` }} />
      </div>
      {label && (
        <span id={id} className="sr-only">
          {amount} percent complete
        </span>
      )}
    </div>
  );
}
export function EmptyState({
  icon = '◎',
  title,
  children,
  action,
}: {
  icon?: string;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="empty-icon" aria-hidden="true">
        {icon}
      </span>
      <h2>{title}</h2>
      {children && <div className="empty-text">{children}</div>}
      {action}
    </div>
  );
}
export function Loading({ label = 'Loading…', rows = 3 }: { label?: string; rows?: number }) {
  return (
    <div className="loading-state" role="status" aria-live="polite" aria-label={label}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <div className="skeleton skeleton-row" key={i} />
      ))}
    </div>
  );
}
export function QueryState({ error, retry }: { error: unknown; retry?: () => void }) {
  const message = errorMessage(error);
  return (
    <div className="error-state" role="alert">
      <span aria-hidden="true">!</span>
      <div>
        <h2>
          {error instanceof ApiError && error.status === 404
            ? 'This page is outside the curriculum.'
            : 'We hit a small system error.'}
        </h2>
        <p>{message}</p>
        {retry && (
          <button className="button button-outline" type="button" onClick={retry}>
            Try again
          </button>
        )}
      </div>
    </div>
  );
}
export function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? (
    <p id={id} className="field-error" role="alert">
      {message}
    </p>
  ) : null;
}
export function FormAlert({ message }: { message?: string }) {
  return message ? (
    <div className="form-alert" role="alert">
      {message}
    </div>
  ) : null;
}
export function PasswordStrength({ value }: { value: string }) {
  if (!value) return null;
  const strength = passwordStrength(value);
  const labels = ['Very weak', 'Weak', 'Fair', 'Strong', 'Very strong'];
  return (
    <div className="strength">
      <div className={`strength-track strength-${strength}`} aria-hidden="true">
        {Array.from({ length: 4 }, (_, i) => (
          <span key={i} className={i < strength ? 'filled' : ''} />
        ))}
      </div>
      <span>Strength: {labels[strength]}</span>
      <small>12+ characters · at least 6 different characters</small>
    </div>
  );
}
export function ValidatedForm<T extends z.ZodType<FieldValues, FieldValues>>({
  schema,
  defaultValues,
  submit,
  children,
  submitLabel = 'Continue',
  className = '',
}: {
  schema: T;
  defaultValues?: DefaultValues<z.input<T>>;
  submit: (values: z.output<T>, form: UseFormReturn<z.input<T>, unknown, z.output<T>>) => Promise<void>;
  children: (form: UseFormReturn<z.input<T>, unknown, z.output<T>>) => ReactNode;
  submitLabel?: string;
  className?: string;
}) {
  const form = useForm<z.input<T>, unknown, z.output<T>>({
    resolver: zodResolver(schema) as unknown as Resolver<z.input<T>, unknown, z.output<T>>,
    defaultValues,
    mode: 'onTouched',
  });
  const { toast } = useToast();
  const [serverError, setServerError] = useStateSafe<string>();
  const submitForm = async (values: z.output<T>) => {
    setServerError(undefined);
    form.clearErrors();
    try {
      await submit(values, form);
    } catch (error) {
      if (error instanceof ApiError && error.fields) {
        for (const [key, message] of Object.entries(error.fields)) {
          if (key in form.getValues()) form.setError(key as Path<z.input<T>>, { type: 'server', message });
        }
      }
      setServerError(errorMessage(error));
      if (!(error instanceof ApiError && error.fields)) toast(errorMessage(error), 'error');
    }
  };
  const invalid = form.formState.submitCount > 0 && Object.keys(form.formState.errors).length > 0;
  return (
    <form
      className={`form ${className}`}
      onSubmit={form.handleSubmit(submitForm)}
      noValidate
      aria-label={submitLabel}
    >
      {children(form)}
      <FormAlert
        message={
          serverError ??
          form.formState.errors.root?.message ??
          (invalid ? 'Please correct the highlighted fields before saving.' : undefined)
        }
      />
      {invalid && (
        <p className="sr-only" aria-live="polite">
          Please correct the highlighted fields.
        </p>
      )}
      <button
        className="button button-primary form-submit"
        type="submit"
        disabled={form.formState.isSubmitting}
      >
        {form.formState.isSubmitting ? 'Saving…' : submitLabel}
        <span aria-hidden="true">→</span>
      </button>
    </form>
  );
}
function useStateSafe<T>(): [T | undefined, (value: T | undefined) => void] {
  // Local state kept in a tiny hook avoids repeating error handling in every form.
  return useLocalState<T | undefined>(undefined);
}
const useLocalState = useState;
export function ConfirmDialog({
  open,
  title,
  children,
  onClose,
  onConfirm,
  label = 'Confirm',
  pending = false,
  danger = false,
  hideConfirm = false,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  onClose: () => void;
  onConfirm: () => void;
  label?: string;
  pending?: boolean;
  danger?: boolean;
  hideConfirm?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="modal"
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === ref.current && !pending) onClose();
      }}
    >
      <div className="modal-header">
        <h2>{title}</h2>
        <button type="button" className="icon-button" aria-label="Close dialog" onClick={onClose}>
          ×
        </button>
      </div>
      <div className="modal-body">{children}</div>
      <div className="modal-actions">
        <button type="button" className="button button-outline" onClick={onClose} disabled={pending}>
          Cancel
        </button>
        {!hideConfirm && (
          <button
            type="button"
            className={`button ${danger ? 'button-danger' : 'button-primary'}`}
            onClick={onConfirm}
            disabled={pending}
          >
            {pending ? 'Saving…' : label}
          </button>
        )}
      </div>
    </dialog>
  );
}
export function Markdown({ content, className = '' }: { content?: string | null; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId().replaceAll(':', '');
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    root.querySelectorAll('a[href]').forEach((link) => {
      const href = link.getAttribute('href') ?? '';
      if (/^https?:\/\//i.test(href)) {
        link.setAttribute('target', '_blank');
        link.setAttribute('rel', 'noopener noreferrer');
      }
    });
    const handlers: (() => void)[] = [];
    root.querySelectorAll('pre').forEach((pre) => {
      if (pre.querySelector('.code-copy')) return;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'code-copy';
      button.textContent = 'Copy code';
      button.setAttribute('aria-label', 'Copy this code block');
      const copy = async () => {
        try {
          await navigator.clipboard.writeText(
            pre.querySelector('code')?.textContent ?? pre.textContent ?? '',
          );
          button.textContent = 'Copied';
        } catch {
          button.textContent = 'Select and copy';
        }
      };
      button.addEventListener('click', copy);
      pre.append(button);
      handlers.push(() => button.removeEventListener('click', copy));
    });
    return () => handlers.forEach((remove) => remove());
  }, [content]);
  const html = DOMPurify.sanitize(marked.parse(content ?? '', { async: false }), {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['style', 'iframe', 'object', 'form'],
  });
  return (
    <div
      id={`markdown-${id}`}
      ref={ref}
      className={`markdown ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
export function Pagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <nav className="pagination" aria-label="Pagination">
      <p>
        {total === 0
          ? 'No results'
          : `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} of ${total}`}
      </p>
      <div>
        <button
          type="button"
          className="button button-outline button-small"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          ← Previous
        </button>
        <span aria-current="page">
          Page {page} / {pages}
        </span>
        <button
          type="button"
          className="button button-outline button-small"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
        >
          Next →
        </button>
      </div>
    </nav>
  );
}
export function StarRating({
  value,
  onChange,
  label = 'Rating',
}: {
  value: number;
  onChange?: (rating: number) => void;
  label?: string;
}) {
  return (
    <fieldset className="star-rating">
      <legend>{label}</legend>
      <div>
        {Array.from({ length: 5 }, (_, i) => (
          <label key={i}>
            <input
              type="radio"
              value={i + 1}
              checked={value === i + 1}
              onChange={() => onChange?.(i + 1)}
              disabled={!onChange}
              required
            />
            <span aria-label={`${i + 1} out of 5 stars`}>★</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
export function FeedbackForm({ slug }: { slug: string }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  return (
    <ValidatedForm
      schema={feedbackSchema}
      defaultValues={{ rating: 5, comments: '' }}
      submitLabel="Share feedback"
      submit={async (values) => {
        await api('/programs/' + encodeURIComponent(slug) + '/feedback', { method: 'POST', body: values });
        toast('Thank you. Your feedback helps shape the academy.', 'success');
        await queryClient.invalidateQueries({ queryKey: ['learning'] });
      }}
    >
      {(form) => (
        <>
          <StarRating
            value={Number(form.watch('rating'))}
            onChange={(rating) => form.setValue('rating', rating, { shouldValidate: true })}
          />
          <label className="field">
            <span>
              What could we improve? <small>(optional)</small>
            </span>
            <textarea {...form.register('comments')} rows={3} maxLength={2000} />
            <FieldError id="feedback-comments-error" message={form.formState.errors.comments?.message} />
          </label>
        </>
      )}
    </ValidatedForm>
  );
}
export function AuthGuard({
  children,
  minimum = 'learner',
}: {
  children: ReactNode;
  minimum?: 'learner' | 'staff' | 'admin';
}) {
  const session = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const signedOut = !session.loading && !session.error && !session.user;
  // Signed-out visitors are sent to sign in and brought back to the page they asked for.
  // Signed-in users with insufficient roles see the access-denied page instead.
  useEffect(() => {
    if (signedOut) {
      const next = location.pathname + location.search;
      navigate(`/login?next=${encodeURIComponent(next)}`, { replace: true });
    }
  }, [signedOut, navigate, location.pathname, location.search]);
  if (session.loading || signedOut)
    return (
      <div className="page-shell">
        <Loading label={signedOut ? 'Taking you to sign in…' : 'Checking your session…'} />
      </div>
    );
  if (session.error)
    return (
      <div className="page-shell">
        <QueryState error={session.error} retry={() => void session.refresh()} />
      </div>
    );
  if (!session.user) return null;
  if (minimum === 'staff' && !staff(session.user.role)) return <AccessDenied />;
  if (minimum === 'admin' && !administrator(session.user.role)) return <AccessDenied />;
  return children;
}
export function AccessDenied({
  title = 'This space is reserved for the academy team.',
  message = 'Your account does not have the required access. If you need help, contact the academy team.',
  signIn = false,
}: {
  title?: string;
  message?: string;
  signIn?: boolean;
}) {
  return (
    <div className="page-shell">
      <PageHeading eyebrow="Access control" title="Not quite <em>your space.</em>" description={title} />
      <EmptyState title="403 · Access denied" icon="⌁">
        <p>{message}</p>
        {signIn ? (
          <Link className="button button-primary" to="/login">
            Sign in
          </Link>
        ) : (
          <Link className="button button-outline" to="/dashboard">
            Return to dashboard
          </Link>
        )}
      </EmptyState>
    </div>
  );
}
