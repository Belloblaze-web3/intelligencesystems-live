import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { programUpsertSchema, type AdminProgramDto, type AdminStatsDto } from '@shared/api';
import { api } from '../api/client';
import { useSession } from '../contexts';
import { administrator, date, money, titleCase } from '../lib/format';
import type { AdminProgramListItem } from '../lib/format';
import {
  Avatar,
  EmptyState,
  Eyebrow,
  FieldError,
  Loading,
  PageHeading,
  Pill,
  QueryState,
  ValidatedForm,
} from '../components/ui';

export function AdminLayout() {
  const { user } = useSession();
  const nav = [
    ['', 'Overview', '⌂'],
    ['programs', 'Content studio', '▤'],
    ...(administrator(user?.role)
      ? [
          ['applications', 'Applications', '↗'],
          ['users', 'People & access', '○'],
          ['badges', 'Badges', '☆'],
          ['projects', 'Project review', '⌁'],
          ['certificates', 'Certificates', '✦'],
          ['outbox', 'Notification outbox', '↗'],
          ['audit', 'Audit trail', '◎'],
          ['feedback', 'Learner feedback', '◇'],
          ['selar', 'Selar store', '₦'],
          ['billing', 'Billing & revenue', '₵'],
          ['usdt-payments', 'USDT payments', '◈'],
          ['partners', 'Partners & employers', '↗'],
          ['cohorts', 'Cohorts', '▤'],
        ]
      : []),
  ];
  return (
    <div className="admin-workspace">
      <aside className="admin-sidebar">
        <div className="admin-brand">
          <span className="admin-brand-mark" aria-hidden="true">
            ✦
          </span>
          <span>
            INTELLIGENCE SYSTEMS<small>STAFF WORKSPACE</small>
          </span>
        </div>
        <Link to="/" className="admin-return">
          ← Back to the academy
        </Link>
        <nav aria-label="Staff navigation">
          {nav.map(([path, label, icon]) => (
            <NavLink key={path} to={`/admin${path ? '/' + path : ''}`} end={!path}>
              <span aria-hidden="true">{icon}</span>
              {label}
              <span aria-hidden="true">›</span>
            </NavLink>
          ))}
        </nav>
        <div className="admin-sidebar-foot">
          <span>ACADEMY OPERATIONS</span>
          <p>
            Make the learning
            <br />
            experience better.
          </p>
          <Link to="/policies">Learning policy →</Link>
        </div>
      </aside>
      <div className="admin-main">
        <header className="admin-topbar">
          <div>
            <span className="live-dot" /> Academy connected <small>· v2</small>
          </div>
          <div>
            <Link to="/dashboard">My dashboard</Link>
            <Avatar name={user?.name ?? 'Staff'} size={30} />
          </div>
        </header>
        <div className="admin-page-content">
          <Outlet />
        </div>
      </div>
    </div>
  );
}
export function AdminOverview() {
  const { user } = useSession();
  const query = useQuery({
    queryKey: ['admin', 'stats'],
    queryFn: () => api<AdminStatsDto>('/admin/stats'),
    enabled: administrator(user?.role),
  });
  if (!administrator(user?.role)) return <AdminContentOverview />;
  if (query.isPending) return <Loading label="Loading academy operations…" rows={6} />;
  if (query.error) return <QueryState error={query.error} retry={() => void query.refetch()} />;
  const stats = query.data;
  if (!stats) return null;
  const cards = [
    ['Learners', stats.users.total, `${stats.users.verified} email-verified`, 'users'],
    ['Published programs', stats.programs.published, `${stats.programs.draft} drafts in review`, 'programs'],
    ['Enrolments', stats.enrollments.total, `${stats.enrollments.completed} completed`, 'programs'],
    [
      'Certificates issued',
      stats.certificates.issued,
      `${stats.certificates.active} currently active`,
      'certificates',
    ],
    ['Badges awarded', stats.badges.awarded, 'Active awards', 'badges'],
    ['Applications', stats.applications.total, `${stats.applications.new} awaiting review`, 'applications'],
  ] as const;
  return (
    <>
      <PageHeading
        eyebrow="Academy command centre"
        title={
          <>
            Build the <em>next system.</em>
          </>
        }
        description="A clear view of learning, content and the people behind the academy."
        action={
          <Link className="button button-outline" to="/admin/programs">
            Open content studio ↗
          </Link>
        }
      />
      {!stats.mail?.delivering && (
        <div className="notice notice-warning admin-mail-warning" role="status">
          <strong>Email delivery is off.</strong> No messages leave the server until RESEND_API_KEY and a
          verified MAIL_FROM domain are set. New learners can still be verified: open{' '}
          <Link to="/admin/outbox">Notification outbox</Link>, press <em>Copy link</em> on their verification
          email and send the link by WhatsApp, SMS or email.
        </div>
      )}
      <div className="admin-stats-grid">
        {cards.map(([label, value, note, path]) => (
          <Link className="admin-stat-card" to={`/admin/${path}`} key={label}>
            <div className="admin-stat-top">
              <span>{label}</span>
              <span aria-hidden="true">↗</span>
            </div>
            <strong>{value}</strong>
            <small>{note}</small>
            <span className="stat-glow" aria-hidden="true" />
          </Link>
        ))}
      </div>
      <div className="admin-overview-grid">
        <section className="admin-panel">
          <div className="panel-title">
            <div>
              <Eyebrow>Growing community</Eyebrow>
              <h2>Recent signups</h2>
            </div>
            <span>{stats.users.newLast30Days} new in 30 days</span>
          </div>
          {!stats.recentSignups.length ? (
            <EmptyState title="Your learning community is growing." icon="○" />
          ) : (
            <div className="recent-users">
              {stats.recentSignups.map((item) => (
                <div key={item.id}>
                  <Avatar name={item.name} size={36} />
                  <div>
                    <strong>{item.name}</strong>
                    <small>{item.email}</small>
                  </div>
                  <span>{date(item.createdAt)}</span>
                </div>
              ))}
            </div>
          )}
          <Link to="/admin/users" className="panel-link">
            Manage people & access <span aria-hidden="true">→</span>
          </Link>
        </section>
        <section className="admin-panel admin-attention">
          <Eyebrow>Needs your attention</Eyebrow>
          <h2>A useful next step.</h2>
          <Link to="/admin/applications">
            <span className="attention-number">{stats.applications.new}</span>
            <div>
              <strong>Applications awaiting review</strong>
              <small>Shortlist, review and connect.</small>
            </div>
            <span aria-hidden="true">→</span>
          </Link>
          <Link to="/admin/outbox">
            <span className="attention-number orange">{stats.outbox.failed}</span>
            <div>
              <strong>Failed notifications</strong>
              <small>{stats.outbox.pending} messages pending delivery.</small>
            </div>
            <span aria-hidden="true">→</span>
          </Link>
          <Link to="/admin/projects">
            <span className="attention-number cyan">↗</span>
            <div>
              <strong>Review learner projects</strong>
              <small>Approve work or request a revision.</small>
            </div>
            <span aria-hidden="true">→</span>
          </Link>
          <div className="admin-system-note">
            <span aria-hidden="true">⌁</span>
            <p>
              <strong>Keep the learning loop healthy.</strong>
              <br />
              Draft content stays visible for staff review.
            </p>
            <Link to="/admin/programs">Review content →</Link>
          </div>
        </section>
      </div>
      <section className="admin-panel admin-activity-panel">
        <div className="panel-title">
          <div>
            <Eyebrow>Governance & accountability</Eyebrow>
            <h2>Recent staff activity</h2>
          </div>
          <Link className="text-link" to="/admin/audit">
            Open full audit trail ↗
          </Link>
        </div>
        {!stats.recentActivity.length ? (
          <EmptyState title="No administrative activity has been recorded yet." icon="◎" />
        ) : (
          <div className="admin-activity-list">
            {stats.recentActivity.map((item) => (
              <div className="admin-activity-item" key={item.id}>
                <span className="activity-mark" aria-hidden="true">
                  ◎
                </span>
                <div>
                  <strong>{titleCase(item.action.replaceAll('.', ' '))}</strong>
                  <small>
                    {item.actorName} · {item.entityType ? titleCase(item.entityType) : 'System'}
                  </small>
                </div>
                <time dateTime={item.createdAt}>{date(item.createdAt)}</time>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
function AdminContentOverview() {
  return (
    <>
      <PageHeading
        eyebrow="Content studio"
        title={
          <>
            Make learning <em>worth keeping.</em>
          </>
        }
        description="Edit the curriculum, review drafts and shape a clearer path from foundations to expert."
        action={
          <Link className="button button-primary" to="/admin/programs">
            Open content studio ↗
          </Link>
        }
      />
      <div className="admin-panel studio-welcome">
        <span className="studio-icon" aria-hidden="true">
          ▤
        </span>
        <div>
          <Eyebrow>Your editing space</Eyebrow>
          <h2>Programs. Lessons. Practice.</h2>
          <p>
            Use the content studio to edit program details, lesson markdown, resources and assessments.
            Learner account operations are reserved for academy administrators.
          </p>
          <Link className="button button-outline" to="/admin/programs">
            Explore programs →
          </Link>
        </div>
      </div>
    </>
  );
}
export function AdminPrograms() {
  const query = useQuery({
    queryKey: ['admin', 'programs'],
    queryFn: () => api<{ items: AdminProgramListItem[] }>('/admin/programs'),
  });
  const [create, setCreate] = useState(false);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return (
    <>
      <PageHeading
        eyebrow="Content studio"
        title={
          <>
            Programs, <em>in motion.</em>
          </>
        }
        description="Manage the curriculum and open each program in the visual content editor."
        action={
          <button type="button" className="button button-primary" onClick={() => setCreate(!create)}>
            New program <span aria-hidden="true">+</span>
          </button>
        }
      />
      {create && (
        <section className="admin-panel create-panel">
          <div className="panel-title">
            <h2>Create a learning program.</h2>
            <button
              type="button"
              className="icon-button"
              aria-label="Close create program"
              onClick={() => setCreate(false)}
            >
              ×
            </button>
          </div>
          <p className="muted">
            Start with the essentials. You can add levels, modules and lessons in the studio.
          </p>
          <ValidatedForm
            schema={programUpsertSchema}
            defaultValues={{
              slug: '',
              title: '',
              tagline: '',
              summary: '',
              descriptionMd: '',
              category: 'Foundations',
              accent: '#7067ff',
              icon: 'IS',
              status: 'draft',
              priceCents: 0,
              currency: 'USD',
              sortOrder: 0,
              prerequisites: [],
              standards: [],
            }}
            submitLabel="Create program"
            submit={async (values) => {
              const program = await api<AdminProgramDto>('/admin/programs', { method: 'POST', body: values });
              await queryClient.invalidateQueries({ queryKey: ['admin', 'programs'] });
              navigate(`/admin/programs/${program.id}`);
            }}
          >
            {(form) => (
              <div className="form-grid">
                <label className="field span-two">
                  <span>Program title</span>
                  <input {...form.register('title')} maxLength={160} />
                  <FieldError id="create-title-error" message={form.formState.errors.title?.message} />
                </label>
                <label className="field">
                  <span>Slug</span>
                  <input {...form.register('slug')} placeholder="python-programming" />
                  <FieldError id="create-slug-error" message={form.formState.errors.slug?.message} />
                </label>
                <label className="field">
                  <span>Category</span>
                  <input {...form.register('category')} />
                </label>
                <label className="field span-two">
                  <span>Tagline</span>
                  <input {...form.register('tagline')} maxLength={200} />
                </label>
                <label className="field span-two">
                  <span>Summary</span>
                  <textarea {...form.register('summary')} rows={3} maxLength={800} />
                </label>
                <label className="field span-two">
                  <span>Description (Markdown)</span>
                  <textarea {...form.register('descriptionMd')} rows={5} maxLength={20000} />
                </label>
                <label className="field">
                  <span>Price (cents)</span>
                  <input type="number" {...form.register('priceCents', { valueAsNumber: true })} min={0} />
                </label>
                <label className="field">
                  <span>Currency</span>
                  <input {...form.register('currency')} maxLength={3} />
                </label>
                <label className="field">
                  <span>Accent colour</span>
                  <input {...form.register('accent')} />
                </label>
                <label className="field">
                  <span>Icon letters</span>
                  <input {...form.register('icon')} maxLength={4} />
                </label>
              </div>
            )}
          </ValidatedForm>
        </section>
      )}
      <div className="admin-table-toolbar">
        <p>{query.data?.items.length ?? '—'} programs in the curriculum</p>
        <Link className="text-link" to="/programs">
          Preview public catalog ↗
        </Link>
      </div>
      {query.isPending ? (
        <Loading />
      ) : query.error ? (
        <QueryState error={query.error} retry={() => void query.refetch()} />
      ) : !query.data?.items.length ? (
        <EmptyState
          title="Start with your first program."
          icon="▤"
          action={
            <button className="button button-outline" onClick={() => setCreate(true)}>
              Create program
            </button>
          }
        />
      ) : (
        <div className="table-wrap">
          <table>
            <caption className="sr-only">Academy programs</caption>
            <thead>
              <tr>
                <th scope="col">Program</th>
                <th scope="col">Status</th>
                <th scope="col">Curriculum</th>
                <th scope="col">Price</th>
                <th scope="col">Updated</th>
                <th scope="col">
                  <span className="sr-only">Edit</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {query.data.items.map((program) => (
                <tr key={program.id}>
                  <td>
                    <Link className="table-primary" to={`/admin/programs/${program.id}`}>
                      {program.title}
                    </Link>
                    <small>
                      {program.category} · /{program.slug}
                    </small>
                  </td>
                  <td>
                    <Pill
                      tone={
                        program.status === 'published'
                          ? 'lime'
                          : program.status === 'review'
                            ? 'orange'
                            : 'default'
                      }
                    >
                      {titleCase(program.status)}
                    </Pill>
                  </td>
                  <td>
                    {program.counts.levels} levels · {program.counts.modules} modules
                    <small>{program.counts.lessons} lessons</small>
                  </td>
                  <td>{program.priceCents ? money(program.priceCents) : 'Free'}</td>
                  <td>{date(program.updatedAt)}</td>
                  <td>
                    <Link
                      className="button button-outline button-small"
                      to={`/admin/programs/${program.id}`}
                      aria-label={`Edit ${program.title}`}
                    >
                      Edit ↗
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
