import { useDeferredValue, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  applicationUpdateSchema,
  awardBadgeSchema,
  badgeUpsertSchema,
  inviteUserSchema,
  projectReviewSchema,
  revokeCertificateSchema,
  userUpdateSchema,
  type AdminApplicationDto,
  type AdminUserDto,
  type AdminUserDto as AdminUser,
  type BadgeDto,
  type OutboxEntryDto,
  type PageDto,
} from '@shared/api';
import { APPLICATION_STATUSES, BADGE_KINDS, BADGE_RULE_TYPES, ROLES } from '@shared/constants';
import { api, downloadApi } from '../api/client';
import { useToast } from '../contexts';
import { badgeArt, date, relative, titleCase } from '../lib/format';
import type { AdminCertificateDto, AdminFeedbackDto, AdminProjectDto } from '../lib/format';
import {
  ConfirmDialog,
  EmptyState,
  Eyebrow,
  FieldError,
  Loading,
  PageHeading,
  Pagination,
  Pill,
  QueryState,
  StarRating,
  ValidatedForm,
} from '../components/ui';

function usePaged<T>(key: string, path: string, query: Record<string, string | number>) {
  const search = new URLSearchParams(
    Object.entries(query)
      .filter(([, value]) => value !== '')
      .map(([key, value]) => [key, String(value)]),
  );
  return useQuery({
    queryKey: ['admin', key, Object.fromEntries(search)],
    queryFn: () => api<PageDto<T>>(`${path}?${search}`),
    placeholderData: (previous) => previous,
  });
}
function Toolbar({
  search,
  setSearch,
  children,
}: {
  search: string;
  setSearch: (value: string) => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="admin-table-toolbar">
      <label className="search-field">
        <span className="sr-only">Search records</span>
        <span aria-hidden="true">⌕</span>
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search name, email or role"
        />
      </label>
      <div>{children}</div>
    </div>
  );
}
function AdminTable<T>({
  data,
  columns,
  children,
}: {
  data: { items: T[]; total: number; page: number; pageSize: number; onPage: (page: number) => void };
  columns: string[];
  children: React.ReactNode;
}) {
  return (
    <>
      {data.total === 0 ? (
        <EmptyState title="No records match this view." icon="○">
          <p>Try another filter or search term.</p>
        </EmptyState>
      ) : (
        <div className="table-wrap">
          <table>
            <caption className="sr-only">Academy records</caption>
            <thead>
              <tr>
                {columns.map((column) => (
                  <th scope="col" key={column}>
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>{children}</tbody>
          </table>
        </div>
      )}
      <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={data.onPage} />
    </>
  );
}
function DownloadButton({ path, filename, label }: { path: string; filename: string; label: string }) {
  const { toast, apiError } = useToast();
  const [pending, setPending] = useState(false);
  return (
    <button
      type="button"
      className="button button-outline button-small"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        try {
          await downloadApi(path, filename);
          toast('Export downloaded.', 'success');
        } catch (error) {
          apiError(error);
        } finally {
          setPending(false);
        }
      }}
    >
      {pending ? 'Exporting…' : label} <span aria-hidden="true">↓</span>
    </button>
  );
}

export function AdminApplications() {
  const [page, setPage] = useState(1),
    [q, setQ] = useState(''),
    [status, setStatus] = useState(''),
    [archived, setArchived] = useState(false);
  const search = useDeferredValue(q);
  const query = usePaged<AdminApplicationDto>('applications', '/admin/applications', {
    page,
    pageSize: 20,
    q: search,
    status,
    archived: String(archived),
  });
  return (
    <>
      <PageHeading
        eyebrow="People operations"
        title={
          <>
            The people <em>behind the work.</em>
          </>
        }
        description="Review internship applications, keep useful notes and move the recruitment pipeline forward."
        action={
          <DownloadButton
            path="/admin/applications/export.csv"
            filename="internship-applications.csv"
            label="Export CSV"
          />
        }
      />
      <Toolbar
        search={q}
        setSearch={(value) => {
          setQ(value);
          setPage(1);
        }}
      >
        <label className="select-field">
          <span>Status</span>
          <select
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            {APPLICATION_STATUSES.map((value) => (
              <option key={value} value={value}>
                {titleCase(value)}
              </option>
            ))}
          </select>
        </label>
        <label className="check-field">
          <input
            type="checkbox"
            checked={archived}
            onChange={(event) => {
              setArchived(event.target.checked);
              setPage(1);
            }}
          />
          <span>Archived only</span>
        </label>
      </Toolbar>
      <div className="admin-data-note">
        <span aria-hidden="true">⌁</span>
        <p>Applicant information is confidential. Access and retain it only for recruitment purposes.</p>
      </div>
      {query.isPending ? (
        <Loading />
      ) : query.error ? (
        <QueryState error={query.error} retry={() => void query.refetch()} />
      ) : (
        query.data && (
          <AdminTable
            data={{ ...query.data, onPage: setPage }}
            columns={['Applicant / role', 'Status', 'Submitted', 'Portfolio', 'Review']}
          >
            {query.data.items.map((application) => (
              <ApplicationReview key={application.id} application={application} />
            ))}
          </AdminTable>
        )
      )}
    </>
  );
}
function ApplicationReview({ application }: { application: AdminApplicationDto }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  return (
    <>
      <tr>
        <td>
          <strong>{application.name}</strong>
          <small>
            {application.email} · {application.role.title}
          </small>
        </td>
        <td>
          <Pill
            tone={
              application.status === 'hired'
                ? 'lime'
                : application.status === 'rejected'
                  ? 'orange'
                  : 'default'
            }
          >
            {titleCase(application.status)}
          </Pill>
          {application.archived && <small>Archived</small>}
        </td>
        <td>
          {date(application.submittedAt)}
          <small>{relative(application.submittedAt)}</small>
        </td>
        <td>
          {application.portfolioUrl ? (
            <a href={application.portfolioUrl} target="_blank" rel="noopener noreferrer">
              View portfolio ↗
            </a>
          ) : (
            '—'
          )}
        </td>
        <td>
          <button
            type="button"
            className="button button-outline button-small"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? 'Close review' : 'Review applicant'} →
          </button>
        </td>
      </tr>
      {open && (
        <tr className="expanded-row">
          <td colSpan={5}>
            <section className="applicant-review">
              <div className="review-summary">
                <div>
                  <h3>{application.name}</h3>
                  <p>
                    {application.email}
                    {application.phone && ` · ${application.phone}`}
                  </p>
                </div>
                <div>
                  <Pill>{application.role.title}</Pill>
                </div>
              </div>
              <div className="application-contact">
                <a href={`mailto:${application.email}`}>Contact by email ↗</a>
                {application.linkedinUrl && (
                  <a href={application.linkedinUrl} target="_blank" rel="noopener noreferrer">
                    LinkedIn profile ↗
                  </a>
                )}
                {application.portfolioUrl && (
                  <a href={application.portfolioUrl} target="_blank" rel="noopener noreferrer">
                    Portfolio ↗
                  </a>
                )}
              </div>
              <blockquote>{application.message}</blockquote>
              <ValidatedForm
                schema={applicationUpdateSchema}
                defaultValues={{
                  status: application.status,
                  adminNotes: application.adminNotes,
                  archived: application.archived,
                }}
                submitLabel="Save review"
                submit={async (values) => {
                  await api(`/admin/applications/${application.id}`, { method: 'PATCH', body: values });
                  toast('Application review saved.', 'success');
                  await queryClient.invalidateQueries({ queryKey: ['admin', 'applications'] });
                  await queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
                }}
              >
                {(form) => (
                  <div className="form-grid">
                    <label className="field">
                      <span>Pipeline status</span>
                      <select {...form.register('status')}>
                        {APPLICATION_STATUSES.map((value) => (
                          <option key={value} value={value}>
                            {titleCase(value)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="check-field">
                      <input type="checkbox" {...form.register('archived')} />
                      <span>Archive application</span>
                    </label>
                    <label className="field span-two">
                      <span>Private reviewer notes</span>
                      <textarea rows={3} maxLength={4000} {...form.register('adminNotes')} />
                      <FieldError
                        id={`application-${application.id}-notes`}
                        message={form.formState.errors.adminNotes?.message}
                      />
                    </label>
                  </div>
                )}
              </ValidatedForm>
            </section>
          </td>
        </tr>
      )}
    </>
  );
}
export function AdminUsers() {
  const [page, setPage] = useState(1),
    [q, setQ] = useState(''),
    [role, setRole] = useState('');
  const search = useDeferredValue(q);
  const query = usePaged<AdminUserDto>('users', '/admin/users', { page, pageSize: 20, q: search, role });
  return (
    <>
      <PageHeading
        eyebrow="People & access"
        title={
          <>
            A clearer <em>learning community.</em>
          </>
        }
        description="Search accounts, invite the academy team and manage role-based access."
        action={
          <a href="#invite-user" className="button button-primary">
            Invite user <span aria-hidden="true">+</span>
          </a>
        }
      />
      <Toolbar
        search={q}
        setSearch={(value) => {
          setQ(value);
          setPage(1);
        }}
      >
        <label className="select-field">
          <span>Role</span>
          <select
            value={role}
            onChange={(event) => {
              setRole(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All roles</option>
            {ROLES.map((value) => (
              <option value={value} key={value}>
                {titleCase(value)}
              </option>
            ))}
          </select>
        </label>
      </Toolbar>
      {query.isPending ? (
        <Loading />
      ) : query.error ? (
        <QueryState error={query.error} retry={() => void query.refetch()} />
      ) : (
        query.data && (
          <AdminTable
            data={{ ...query.data, onPage: setPage }}
            columns={['Person', 'Role / status', 'Enrolments', 'Last login', 'Access']}
          >
            {query.data.items.map((user) => (
              <UserRow key={user.id} user={user} />
            ))}
          </AdminTable>
        )
      )}
      <InviteUser />
    </>
  );
}
function UserRow({ user }: { user: AdminUserDto }) {
  const { toast, apiError } = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const verifyActions = async (action: 'resend' | 'verify') => {
    setBusy(true);
    try {
      if (action === 'resend') {
        await api(`/admin/users/${user.id}/resend-verification`, { method: 'POST' });
        toast('Verification email queued. Its link is available in Notification outbox.', 'success');
        await queryClient.invalidateQueries({ queryKey: ['admin', 'outbox'] });
      } else {
        await api(`/admin/users/${user.id}`, { method: 'PATCH', body: { verifyEmail: true } });
        toast('Email marked as verified.', 'success');
        await queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      }
    } catch (error) {
      apiError(error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <tr>
        <td>
          <strong>{user.name}</strong>
          <small>{user.email}</small>
          {user.emailVerified && <Pill tone="lime">Verified</Pill>}
        </td>
        <td>
          <Pill
            tone={
              ['admin', 'owner'].includes(user.role)
                ? 'orange'
                : user.role === 'instructor'
                  ? 'cyan'
                  : 'default'
            }
          >
            {titleCase(user.role)}
          </Pill>
          <small>{titleCase(user.status)}</small>
        </td>
        <td>{user.enrollments}</td>
        <td>{date(user.lastLoginAt, true)}</td>
        <td>
          <button
            type="button"
            className="button button-outline button-small"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? 'Close access' : 'Manage access'} →
          </button>
        </td>
      </tr>
      {open && (
        <tr className="expanded-row">
          <td colSpan={5}>
            <div className="user-edit">
              <ValidatedForm
                schema={userUpdateSchema}
                defaultValues={{
                  role: user.role,
                  status: user.status === 'deleted' ? undefined : user.status,
                }}
                submitLabel="Save access settings"
                submit={async (values) => {
                  await api(`/admin/users/${user.id}`, { method: 'PATCH', body: values });
                  toast('User access updated.', 'success');
                  await queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
                }}
              >
                {(form) => (
                  <>
                    <label className="field">
                      <span>Role</span>
                      <select {...form.register('role')}>
                        {ROLES.map((value) => (
                          <option key={value} value={value}>
                            {titleCase(value)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span>Account status</span>
                      <select {...form.register('status')}>
                        <option value="active">Active</option>
                        <option value="suspended">Suspended</option>
                      </select>
                    </label>
                  </>
                )}
              </ValidatedForm>
              {!user.emailVerified && (
                <div className="verification-actions">
                  <p className="small-note">
                    <strong>Email not verified.</strong> If the learner cannot receive mail, resend the
                    verification email (its link appears in Notification outbox) or mark the address as
                    verified yourself.
                  </p>
                  <button
                    type="button"
                    className="button button-outline button-small"
                    disabled={busy}
                    onClick={() => void verifyActions('resend')}
                  >
                    Resend verification email
                  </button>
                  <button
                    type="button"
                    className="button button-primary button-small"
                    disabled={busy}
                    onClick={() => void verifyActions('verify')}
                  >
                    Mark email as verified
                  </button>
                </div>
              )}
              <p className="small-note">
                You cannot change your own role or status. Only an owner may grant owner access. At least one
                active owner must remain.
              </p>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
function InviteUser() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  return (
    <section id="invite-user" className="admin-panel create-panel">
      <Eyebrow>Grow the academy team</Eyebrow>
      <h2>Invite a user.</h2>
      <p className="muted">
        Create an invited account and send a secure invitation link. No temporary password is needed.
      </p>
      <ValidatedForm
        schema={inviteUserSchema}
        defaultValues={{ email: '', name: '', role: 'instructor' }}
        submitLabel="Send invitation"
        submit={async (values) => {
          await api('/admin/users/invite', { method: 'POST', body: values });
          toast('Invitation requested. Check the outbox for delivery.', 'success');
          await queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
          await queryClient.invalidateQueries({ queryKey: ['admin', 'outbox'] });
        }}
      >
        {(form) => (
          <div className="form-grid">
            <label className="field">
              <span>Full name</span>
              <input {...form.register('name')} autoComplete="name" />
              <FieldError id="invite-user-name-error" message={form.formState.errors.name?.message} />
            </label>
            <label className="field">
              <span>Email address</span>
              <input type="email" {...form.register('email')} autoComplete="email" />
              <FieldError id="invite-user-email-error" message={form.formState.errors.email?.message} />
            </label>
            <label className="field">
              <span>Role</span>
              <select {...form.register('role')}>
                <option value="learner">Learner</option>
                <option value="instructor">Instructor · content only</option>
                <option value="admin">Admin · full operations</option>
                <option value="owner">Owner · owner-level access</option>
              </select>
            </label>
          </div>
        )}
      </ValidatedForm>
    </section>
  );
}
export function AdminBadges() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['admin', 'badges'],
    queryFn: () => api<{ items: (BadgeDto & { status: string; awards: number })[] }>('/admin/badges'),
  });
  const [create, setCreate] = useState(false);
  const [selected, setSelected] = useState<BadgeDto | null>(null);
  const [award, setAward] = useState<BadgeDto | null>(null);
  const [archive, setArchive] = useState<BadgeDto | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <>
      <PageHeading
        eyebrow="Recognition that means something"
        title={
          <>
            Make progress <em>visible.</em>
          </>
        }
        description="Define badges, connect them to learning rules and recognise learner achievement."
        action={
          <button
            className="button button-primary"
            type="button"
            onClick={() => {
              setCreate(!create);
              setSelected(null);
            }}
          >
            New badge <span aria-hidden="true">+</span>
          </button>
        }
      />
      {create && (
        <BadgeForm
          onClose={() => setCreate(false)}
          onSaved={async () => {
            setCreate(false);
            await queryClient.invalidateQueries({ queryKey: ['admin', 'badges'] });
          }}
        />
      )}
      {selected && (
        <BadgeForm
          badge={selected}
          onClose={() => setSelected(null)}
          onSaved={async () => {
            setSelected(null);
            await queryClient.invalidateQueries({ queryKey: ['admin', 'badges'] });
          }}
        />
      )}
      {query.isPending ? (
        <Loading />
      ) : query.error ? (
        <QueryState error={query.error} retry={() => void query.refetch()} />
      ) : !query.data?.items.length ? (
        <EmptyState
          title="Create your first badge."
          icon="☆"
          action={
            <button className="button button-outline" onClick={() => setCreate(true)}>
              Create badge
            </button>
          }
        />
      ) : (
        <div className="badge-grid admin-badge-grid">
          {query.data.items.map((badge) => (
            <article className={`badge-card ${badge.status}`} key={badge.id}>
              {badge.imageUrl && (
                <img
                  src={badge.imageUrl}
                  alt={`${badge.name} badge artwork`}
                  onError={(event) => {
                    event.currentTarget.hidden = true;
                  }}
                />
              )}
              <span className="badge-art" aria-hidden="true">
                {badgeArt(badge)}
              </span>
              <div className="panel-title">
                <Pill
                  tone={
                    badge.status === 'published' ? 'lime' : badge.status === 'archived' ? 'orange' : 'default'
                  }
                >
                  {titleCase(badge.status)}
                </Pill>
                <small>{titleCase(badge.kind)}</small>
              </div>
              <h3>{badge.name}</h3>
              <p>{badge.criteriaMd}</p>
              <small>{badge.awards} awards</small>
              <div className="badge-actions">
                <button
                  className="button button-outline button-small"
                  type="button"
                  onClick={() => {
                    setSelected(badge);
                    setCreate(false);
                  }}
                >
                  Edit
                </button>
                <button
                  className="button button-outline button-small"
                  type="button"
                  onClick={() => setAward(badge)}
                >
                  Award learner
                </button>
                <button
                  className="button text-button danger-text"
                  type="button"
                  onClick={() => setArchive(badge)}
                >
                  Archive
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
      <ConfirmDialog
        open={!!archive}
        title="Archive this badge?"
        danger
        pending={pending}
        label="Archive badge"
        onClose={() => setArchive(null)}
        onConfirm={async () => {
          if (!archive) return;
          setPending(true);
          try {
            await api(`/admin/badges/${archive.id}`, { method: 'DELETE' });
            toast('Badge archived.', 'success');
            await queryClient.invalidateQueries({ queryKey: ['admin', 'badges'] });
            setArchive(null);
          } catch (error) {
            toast(error instanceof Error ? error.message : 'Could not archive badge.', 'error');
          } finally {
            setPending(false);
          }
        }}
      >
        <p>
          Archived badges are removed from learner collections. Existing awards and historical records are
          preserved.
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={!!award}
        title="Award a learner badge"
        pending={pending}
        label="Close"
        onClose={() => setAward(null)}
        onConfirm={() => setAward(null)}
      >
        {award && <AwardBadge badge={award} onSaved={() => setAward(null)} />}
      </ConfirmDialog>
    </>
  );
}
function BadgeForm({
  badge,
  onClose,
  onSaved,
}: {
  badge?: BadgeDto;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { toast } = useToast();
  return (
    <section className="admin-panel create-panel">
      <div className="panel-title">
        <div>
          <Eyebrow>{badge ? 'Edit recognition' : 'New recognition'}</Eyebrow>
          <h2>{badge ? 'Shape a badge.' : 'Create a learning badge.'}</h2>
        </div>
        <button className="icon-button" type="button" onClick={onClose} aria-label="Close badge editor">
          ×
        </button>
      </div>
      <ValidatedForm
        schema={badgeUpsertSchema}
        defaultValues={{
          slug: badge?.slug ?? '',
          name: badge?.name ?? '',
          descriptionMd: badge?.descriptionMd ?? '',
          criteriaMd: badge?.criteriaMd ?? '',
          imageUrl: badge?.imageUrl ?? '',
          kind: badge?.kind ?? 'skill',
          status: 'published',
          rule: { type: 'manual' },
        }}
        submitLabel={badge ? 'Save badge' : 'Create badge'}
        submit={async (values) => {
          if (badge) {
            const { slug: _slug, ...payload } = values;
            void _slug;
            await api(`/admin/badges/${badge.id}`, { method: 'PATCH', body: payload });
          } else await api('/admin/badges', { method: 'POST', body: values });
          toast('Badge saved.', 'success');
          await onSaved();
        }}
      >
        {(form) => (
          <div className="form-grid">
            <label className="field">
              <span>Badge name</span>
              <input {...form.register('name')} />
              <FieldError id="badge-name-error" message={form.formState.errors.name?.message} />
            </label>
            <label className="field">
              <span>Slug</span>
              <input {...form.register('slug')} readOnly={!!badge} />
              <FieldError id="badge-slug-error" message={form.formState.errors.slug?.message} />
            </label>
            <label className="field">
              <span>Badge kind</span>
              <select {...form.register('kind')}>
                {BADGE_KINDS.map((kind) => (
                  <option key={kind}>{kind}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Rule type</span>
              <select {...form.register('rule.type')}>
                {BADGE_RULE_TYPES.map((rule) => (
                  <option key={rule} value={rule}>
                    {titleCase(rule)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Status</span>
              <select {...form.register('status')}>
                <option value="published">Published</option>
                <option value="draft">Draft</option>
                <option value="archived">Archived</option>
              </select>
            </label>
            <label className="field">
              <span>Image URL (optional)</span>
              <input {...form.register('imageUrl')} placeholder="HTTPS or academy asset path" />
            </label>
            {form.watch('rule.type') === 'lesson_complete' ||
            form.watch('rule.type') === 'project_approved' ? (
              <label className="field">
                <span>Lesson ID (UUID)</span>
                <input {...form.register('rule.lessonId')} />
                <FieldError id="badge-lesson-error" message={form.formState.errors.rule?.lessonId?.message} />
              </label>
            ) : null}
            {form.watch('rule.type') === 'module_complete' && (
              <label className="field">
                <span>Module ID (UUID)</span>
                <input {...form.register('rule.moduleId')} />
                <FieldError id="badge-module-error" message={form.formState.errors.rule?.moduleId?.message} />
              </label>
            )}
            {form.watch('rule.type') === 'quiz_pass' && (
              <label className="field">
                <span>Quiz ID (UUID)</span>
                <input {...form.register('rule.quizId')} />
                <FieldError id="badge-quiz-error" message={form.formState.errors.rule?.quizId?.message} />
              </label>
            )}
            {form.watch('rule.type') === 'level_complete' && (
              <label className="field">
                <span>Level ID (UUID)</span>
                <input {...form.register('rule.levelId')} />
                <FieldError id="badge-level-error" message={form.formState.errors.rule?.levelId?.message} />
              </label>
            )}
            {form.watch('rule.type') === 'program_complete' && (
              <label className="field">
                <span>Program ID (UUID)</span>
                <input {...form.register('rule.programId')} />
                <FieldError
                  id="badge-program-error"
                  message={form.formState.errors.rule?.programId?.message}
                />
              </label>
            )}
            <label className="field span-two">
              <span>Description (Markdown)</span>
              <textarea rows={3} {...form.register('descriptionMd')} />
            </label>
            <label className="field span-two">
              <span>Achievement criteria (Markdown, 10+ characters)</span>
              <textarea rows={3} {...form.register('criteriaMd')} />
              <FieldError id="badge-criteria-error" message={form.formState.errors.criteriaMd?.message} />
            </label>
          </div>
        )}
      </ValidatedForm>
      <details className="small-note">
        <summary>Badge ID reference</summary>
        <p>
          Use IDs from the content editor export or API. Rules require the relevant ID. Manual badges are
          awarded by staff.
        </p>
      </details>
    </section>
  );
}
function AwardBadge({ badge, onSaved }: { badge: BadgeDto; onSaved: () => void }) {
  const { toast } = useToast();
  const [q, setQ] = useState('');
  const search = useDeferredValue(q);
  const users = useQuery({
    queryKey: ['admin', 'users', 'badge-search', search],
    queryFn: () =>
      api<PageDto<AdminUser>>('/admin/users?q=' + encodeURIComponent(search) + '&pageSize=100&page=1'),
  });
  const mutation = useMutation({
    mutationFn: (values: { userId: string }) =>
      api(`/admin/badges/${badge.id}/award`, {
        method: 'POST',
        body: awardBadgeSchema.pick({ userId: true }).parse(values),
      }),
    onSuccess: () => {
      toast('Badge awarded. The learner has been notified.', 'success');
      onSaved();
    },
  });
  return (
    <div className="award-panel">
      <p>
        Award <strong>{badge.name}</strong> to an active academy learner.
      </p>
      <label className="field">
        <span>Search learners</span>
        <input
          type="search"
          value={q}
          onChange={(event) => setQ(event.target.value)}
          placeholder="Name or email"
        />
      </label>
      <ValidatedForm
        schema={awardBadgeSchema.pick({ userId: true })}
        defaultValues={{ userId: '' }}
        submitLabel="Award badge"
        submit={async (values) => {
          await mutation.mutateAsync(values);
        }}
      >
        {(form) => (
          <label className="field">
            <span>Select a user</span>
            <select {...form.register('userId')}>
              <option value="">Choose an account</option>
              {users.data?.items.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.name} · {user.email}
                </option>
              ))}
            </select>
            <FieldError id="award-user-error" message={form.formState.errors.userId?.message} />
          </label>
        )}
      </ValidatedForm>
      {users.isPending && <Loading rows={1} />}
      {users.error && <QueryState error={users.error} retry={() => void users.refetch()} />}
      <div className="notice">
        This manual award does not require the badge's rule. The server prevents duplicate active awards.
      </div>
      <p className="small-note">
        User ID /{badge.id.slice(0, 8)} · Revoke awards through user administration support as needed.
      </p>
    </div>
  );
}
export function AdminProjects() {
  const [status, setStatus] = useState('submitted');
  const [q, setQ] = useState('');
  const search = useDeferredValue(q);
  const query = useQuery({
    queryKey: ['admin', 'projects', status],
    queryFn: () => api<{ items: AdminProjectDto[] }>(`/admin/project-submissions?status=${status}`),
  });
  const items = (query.data?.items ?? []).filter((item) =>
    `${item.user.name} ${item.user.email} ${item.lessonTitle}`.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <>
      <PageHeading
        eyebrow="Project review"
        title={
          <>
            Practice becomes <em>proof.</em>
          </>
        }
        description="Review learner work, leave clear feedback and approve the projects that demonstrate the outcome."
      />
      <div className="admin-table-toolbar">
        <label className="search-field">
          <span className="sr-only">Search project submissions</span>
          <input
            type="search"
            value={q}
            onChange={(event) => setQ(event.target.value)}
            placeholder="Search learner or lesson"
          />
        </label>
        <label className="select-field">
          <span>Status</span>
          <select value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="submitted">Awaiting review</option>
            <option value="approved">Approved</option>
            <option value="revision_requested">Revision requested</option>
          </select>
        </label>
      </div>
      {query.isPending ? (
        <Loading />
      ) : query.error ? (
        <QueryState error={query.error} retry={() => void query.refetch()} />
      ) : !items.length ? (
        <EmptyState
          title={search ? 'No submissions match your search.' : 'No submissions in this view.'}
          icon="↗"
        >
          <p>Learner project submissions will appear here for review.</p>
        </EmptyState>
      ) : (
        <div className="project-review-grid">
          {items.map((project) => (
            <ProjectReview key={project.id} project={project} />
          ))}
        </div>
      )}
      <p className="small-note">
        The API returns the latest 100 submissions for each status. Use status filters and search to review a
        focused queue.
      </p>
    </>
  );
}
function ProjectReview({ project }: { project: AdminProjectDto }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  return (
    <article className="admin-panel project-review-card">
      <div className="panel-title">
        <div>
          <h2>{project.lessonTitle}</h2>
          <p className="muted">
            {project.user.name} · {project.user.email}
          </p>
        </div>
        <Pill
          tone={
            project.status === 'approved'
              ? 'lime'
              : project.status === 'revision_requested'
                ? 'orange'
                : 'default'
          }
        >
          {titleCase(project.status)}
        </Pill>
      </div>
      <a className="project-work-link" href={project.url} target="_blank" rel="noopener noreferrer">
        <span aria-hidden="true">↗</span>
        <div>
          <strong>Open submitted project</strong>
          <small>{project.url}</small>
        </div>
      </a>
      <p className="small-note">Submitted {date(project.submittedAt, true)}</p>
      {project.notes && <blockquote>{project.notes}</blockquote>}
      <ValidatedForm
        schema={projectReviewSchema}
        defaultValues={{ status: 'approved', reviewNotes: '' }}
        submitLabel="Save project review"
        submit={async (values, form) => {
          if (values.status === 'revision_requested' && values.reviewNotes.length < 3) {
            form.setError('reviewNotes', {
              message: 'Explain the revision needed before requesting changes.',
            });
            return;
          }
          await api(`/admin/project-submissions/${project.id}`, { method: 'PATCH', body: values });
          toast('Project review saved.', 'success');
          await queryClient.invalidateQueries({ queryKey: ['admin', 'projects'] });
        }}
      >
        {(form) => (
          <>
            <label className="field">
              <span>Review outcome</span>
              <select {...form.register('status')}>
                <option value="approved">Approve project</option>
                <option value="revision_requested">Request revision</option>
              </select>
            </label>
            <label className="field">
              <span>Learner-facing review notes</span>
              <textarea
                rows={4}
                maxLength={2000}
                {...form.register('reviewNotes')}
                placeholder="What worked well? What could the learner improve?"
              />
              <FieldError
                id={`project-${project.id}-notes`}
                message={form.formState.errors.reviewNotes?.message}
              />
            </label>
          </>
        )}
      </ValidatedForm>
    </article>
  );
}
export function AdminOutbox() {
  const [page, setPage] = useState(1),
    [status, setStatus] = useState('');
  const query = usePaged<OutboxEntryDto>('outbox', '/admin/outbox', { page, pageSize: 20, status });
  const queryClient = useQueryClient();
  const { toast, apiError } = useToast();
  const retry = useMutation({
    mutationFn: (id: string) => api(`/admin/outbox/${id}/retry`, { method: 'POST' }),
    onSuccess: () => {
      toast('Message queued for another delivery attempt.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'outbox'] });
    },
    onError: apiError,
  });
  const copyLink = async (id: string) => {
    try {
      const entry = await api<OutboxEntryDto>(`/admin/outbox/${id}`);
      if (!entry.actionUrl) {
        toast('This message has no action link.', 'info');
        return;
      }
      await navigator.clipboard.writeText(entry.actionUrl);
      toast('Action link copied. Send it to the learner by WhatsApp, SMS or email.', 'success');
    } catch (error) {
      apiError(error);
    }
  };
  return (
    <>
      <PageHeading
        eyebrow="Notification outbox"
        title={
          <>
            Keep the <em>signal moving.</em>
          </>
        }
        description="Monitor email delivery, inspect failures and retry messages without losing the audit trail."
        action={
          <div className="heading-button-group">
            <DownloadButton
              path="/admin/xapi/export?format=json"
              filename="xapi-statements.json"
              label="xAPI JSON"
            />
            <DownloadButton
              path="/admin/xapi/export?format=csv"
              filename="xapi-statements.csv"
              label="xAPI CSV"
            />
          </div>
        }
      />
      <Toolbar search="" setSearch={() => undefined}>
        <label className="select-field">
          <span>Delivery status</span>
          <select
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            <option value="pending">Pending</option>
            <option value="sent">Sent</option>
            <option value="failed">Failed</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </label>
      </Toolbar>
      {query.isPending ? (
        <Loading />
      ) : query.error ? (
        <QueryState error={query.error} retry={() => void query.refetch()} />
      ) : (
        query.data && (
          <AdminTable
            data={{ ...query.data, onPage: setPage }}
            columns={['Message / recipient', 'Type', 'Status', 'Attempts', 'Created', 'Actions']}
          >
            {query.data.items.map((entry) => (
              <tr key={entry.id}>
                <td>
                  <strong>{entry.subject}</strong>
                  <small>{entry.recipient}</small>
                  {entry.lastError && (
                    <details>
                      <summary>Last error ↗</summary>
                      <p className="error-text">{entry.lastError}</p>
                    </details>
                  )}
                </td>
                <td>{titleCase(entry.kind)}</td>
                <td>
                  <Pill
                    tone={entry.status === 'sent' ? 'lime' : entry.status === 'failed' ? 'orange' : 'default'}
                  >
                    {titleCase(entry.status)}
                  </Pill>
                  <small>{date(entry.sentAt, true)}</small>
                </td>
                <td>{entry.attempts}</td>
                <td>{date(entry.createdAt, true)}</td>
                <td>
                  <div className="row-actions">
                    <button
                      className="button button-outline button-small"
                      type="button"
                      onClick={() => void copyLink(entry.id)}
                    >
                      Copy link ⧉
                    </button>
                    <button
                      className="button button-outline button-small"
                      type="button"
                      disabled={entry.status === 'sent' || entry.status === 'cancelled' || retry.isPending}
                      onClick={() => retry.mutate(entry.id)}
                    >
                      Retry ↻
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </AdminTable>
        )
      )}
      <div className="admin-data-note">
        <span aria-hidden="true">⌁</span>
        <p>
          xAPI exports contain the latest 5,000 learning statements. Console mail mode queues messages; Copy
          link works even when no email provider is configured: paste the verification link into WhatsApp or
          SMS for the learner. Production email delivery needs RESEND_API_KEY and a verified MAIL_FROM domain.
        </p>
      </div>
    </>
  );
}
export function AdminAudit() {
  const [page, setPage] = useState(1);
  const query = usePaged<import('@shared/api').AuditEntryDto>('audit', '/admin/audit', {
    page,
    pageSize: 20,
  });
  return (
    <>
      <PageHeading
        eyebrow="Audit trail"
        title={
          <>
            Accountable by <em>design.</em>
          </>
        }
        description="A chronological record of important academy actions and administrative changes."
      />
      {query.isPending ? (
        <Loading />
      ) : query.error ? (
        <QueryState error={query.error} retry={() => void query.refetch()} />
      ) : (
        query.data && (
          <AdminTable
            data={{ ...query.data, onPage: setPage }}
            columns={['Action', 'Actor', 'Entity', 'Date', 'Details']}
          >
            {query.data.items.map((entry) => (
              <tr key={entry.id}>
                <td>
                  <strong>{titleCase(entry.action.replaceAll('.', ' / '))}</strong>
                  <small className="serial">{entry.id.slice(0, 8)}</small>
                </td>
                <td>{entry.actor?.name ?? 'Academy system'}</td>
                <td>
                  {entry.entityType ?? '—'}
                  <small>{entry.entityId?.slice(0, 18) ?? '—'}</small>
                </td>
                <td>{date(entry.createdAt, true)}</td>
                <td>
                  <details className="audit-data">
                    <summary>Inspect data ↗</summary>
                    <pre>{JSON.stringify(entry.data, null, 2)}</pre>
                  </details>
                </td>
              </tr>
            ))}
          </AdminTable>
        )
      )}
    </>
  );
}
export function AdminCertificates() {
  const { toast } = useToast();
  const [page, setPage] = useState(1),
    [q, setQ] = useState('');
  const query = usePaged<AdminCertificateDto>('certificates', '/admin/certificates', { page, pageSize: 20 });
  const [revoke, setRevoke] = useState<AdminCertificateDto | null>(null);
  const queryClient = useQueryClient();
  const items = (query.data?.items ?? []).filter((cert) =>
    `${cert.title} ${cert.recipient} ${cert.email} ${cert.serial}`.toLowerCase().includes(q.toLowerCase()),
  );
  return (
    <>
      <PageHeading
        eyebrow="Certificate registry"
        title={
          <>
            Credentials with <em>a clear record.</em>
          </>
        }
        description="Inspect issued certificates, open verification records and revoke credentials when needed."
      />
      <Toolbar search={q} setSearch={setQ} />
      {query.isPending ? (
        <Loading />
      ) : query.error ? (
        <QueryState error={query.error} retry={() => void query.refetch()} />
      ) : (
        query.data && (
          <>
            <div className="table-wrap">
              <table>
                <caption className="sr-only">Issued certificates</caption>
                <thead>
                  <tr>
                    <th scope="col">Credential / recipient</th>
                    <th scope="col">Type</th>
                    <th scope="col">Issued / expiry</th>
                    <th scope="col">Status</th>
                    <th scope="col">Verify</th>
                    <th scope="col">Revoke</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((cert) => (
                    <tr key={cert.serial}>
                      <td>
                        <strong>{cert.title}</strong>
                        <small>
                          {cert.recipient} · {cert.email}
                        </small>
                        <span className="serial">{cert.serial}</span>
                      </td>
                      <td>{titleCase(cert.kind)}</td>
                      <td>
                        {date(cert.issuedAt)}
                        <small>Valid until {date(cert.expiresAt)}</small>
                      </td>
                      <td>
                        <Pill tone={cert.revokedAt ? 'orange' : 'lime'}>
                          {cert.revokedAt ? 'Revoked' : 'Active'}
                        </Pill>
                      </td>
                      <td>
                        <Link className="text-link" to={`/verify/${cert.serial}`}>
                          Verify ↗
                        </Link>
                      </td>
                      <td>
                        <button
                          className="button button-outline button-small"
                          disabled={!!cert.revokedAt}
                          onClick={() => setRevoke(cert)}
                        >
                          Revoke
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!items.length && <EmptyState title="No credentials match your search." icon="✦" />}
            <Pagination
              page={query.data.page}
              pageSize={query.data.pageSize}
              total={query.data.total}
              onPage={setPage}
            />
          </>
        )
      )}
      <ConfirmDialog
        open={!!revoke}
        title="Revoke this credential?"
        danger
        label="Close"
        onClose={() => setRevoke(null)}
        onConfirm={() => setRevoke(null)}
      >
        {revoke && (
          <>
            <div className="notice">
              The public registry will immediately show this credential as revoked. This action cannot be
              undone through this interface.
            </div>
            <p>
              <strong>{revoke.title}</strong>
              <br />
              <span className="serial">{revoke.serial}</span>
            </p>
            <ValidatedForm
              schema={revokeCertificateSchema}
              defaultValues={{ reason: '' }}
              submitLabel="Permanently revoke credential"
              submit={async (values) => {
                await api(`/admin/certificates/${encodeURIComponent(revoke.serial)}/revoke`, {
                  method: 'POST',
                  body: values,
                });
                toast('Certificate revoked. The public registry is updated.', 'success');
                await queryClient.invalidateQueries({ queryKey: ['admin', 'certificates'] });
                await queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
                setRevoke(null);
              }}
            >
              {(form) => (
                <label className="field">
                  <span>Revocation reason</span>
                  <textarea rows={3} minLength={3} maxLength={300} {...form.register('reason')} />
                  <FieldError id="revoke-reason-error" message={form.formState.errors.reason?.message} />
                </label>
              )}
            </ValidatedForm>
          </>
        )}
      </ConfirmDialog>
    </>
  );
}
export function AdminFeedback() {
  const query = useQuery({
    queryKey: ['admin', 'feedback'],
    queryFn: () => api<{ items: AdminFeedbackDto[] }>('/admin/feedback'),
  });
  const [rating, setRating] = useState(0);
  const items = (query.data?.items ?? []).filter((item) => !rating || item.rating === rating);
  const average = query.data?.items.length
    ? (query.data.items.reduce((sum, item) => sum + item.rating, 0) / query.data.items.length).toFixed(1)
    : '—';
  return (
    <>
      <PageHeading
        eyebrow="Learner feedback"
        title={
          <>
            Listen. Learn. <em>Improve.</em>
          </>
        }
        description="Turn learner experiences into a clearer, more useful curriculum."
      />
      <div className="feedback-overview">
        <div>
          <span>Average rating</span>
          <strong>{average}</strong>
          <StarRating value={Math.round(Number(average) || 0)} />
        </div>
        <div>
          <span>Responses</span>
          <strong>{query.data?.items.length ?? '—'}</strong>
          <small>Latest 200 feedback entries</small>
        </div>
        <label className="field">
          <span>Filter rating</span>
          <select value={rating} onChange={(event) => setRating(Number(event.target.value))}>
            <option value={0}>All ratings</option>
            {[5, 4, 3, 2, 1].map((value) => (
              <option key={value} value={value}>
                {value} stars
              </option>
            ))}
          </select>
        </label>
      </div>
      {query.isPending ? (
        <Loading />
      ) : query.error ? (
        <QueryState error={query.error} retry={() => void query.refetch()} />
      ) : !items.length ? (
        <EmptyState title="No feedback in this view." icon="◇">
          <p>Ask learners to share their experience from their program page or learning dashboard.</p>
        </EmptyState>
      ) : (
        <div className="feedback-grid">
          {items.map((item) => (
            <article className="feedback-card" key={item.id}>
              <div className="panel-title">
                <StarRating value={item.rating} />
                <small>{date(item.createdAt)}</small>
              </div>
              <Eyebrow>{item.programTitle}</Eyebrow>
              <p>{item.comments || 'No written comments provided.'}</p>
              <small>Shared by {item.userName}</small>
            </article>
          ))}
        </div>
      )}
    </>
  );
}
