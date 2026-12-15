import '../employer.css';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UseFormReturn } from 'react-hook-form';
import type { z } from 'zod';
import {
  apiKeyCreateSchema,
  employerApplicationUpdateSchema,
  organizationCreateSchema,
  organizationUpdateSchema,
  orgMemberInviteSchema,
  orgMemberUpdateSchema,
  orgRoleUpsertSchema,
  type ApiKeyDto,
  type B2bInvoiceDto,
  type EmployerApplicationDto,
  type MetaDto,
  type OrganizationDetailDto,
  type OrganizationSummaryDto,
  type OrgMemberDto,
  type OrgRoleDto,
  type PageDto,
  type PlacementDto,
} from '@shared/api';
import { APPLICATION_STATUS_LABELS } from '@shared/constants';
import {
  EMPLOYER_PLANS,
  EMPLOYER_PLACEMENT_FEE_CENTS,
  INTERNSHIP_ECONOMICS_NOTE,
  SPONSOR_PACKAGES,
} from '@shared/pricing';
import { api, ApiError } from '../api/client';
import { useSession, useToast } from '../contexts';
import { date, money, relative, titleCase } from '../lib/format';
import { BrandLockup, BrandMark } from '../components/Logo';
import {
  Avatar,
  ConfirmDialog,
  EmptyState,
  Eyebrow,
  FieldError,
  Icon,
  Loading,
  Markdown,
  PageHeading,
  PageTitle,
  Pagination,
  Pill,
  QueryState,
  ValidatedForm,
} from '../components/ui';

type OrgAccessRole = NonNullable<OrganizationDetailDto['myRole']>;
type RoleForm = UseFormReturn<
  z.input<typeof orgRoleUpsertSchema>,
  unknown,
  z.output<typeof orgRoleUpsertSchema>
>;
type ApplicantUpdate = z.output<typeof employerApplicationUpdateSchema>;
type EditableApplicantStatus = ApplicantUpdate['status'];
interface ApiKeyCreateResponse {
  key: string;
  id?: string;
  prefix?: string;
  dto?: ApiKeyDto;
}
interface ConfirmAction {
  title: string;
  description: string;
  label: string;
  success: string;
  action: () => Promise<unknown>;
  onSuccess?: () => void;
}

const planLabels: Record<OrganizationDetailDto['plan'], string> = {
  free: 'Launch partner',
  posting: 'Pay per post',
  talent: 'Talent partner',
  corporate: 'Corporate partner',
};

function roleLabel(role: OrgAccessRole) {
  return titleCase(role);
}

function statusTone(status: string): string {
  switch (status) {
    case 'approved':
    case 'paid':
    case 'completed':
    case 'hired':
    case 'accepted':
    case 'open':
      return 'lime';
    case 'pending':
    case 'draft':
    case 'new':
    case 'reviewing':
    case 'shortlisted':
    case 'active':
      return 'cyan';
    case 'suspended':
    case 'offered':
    case 'uncollectible':
      return 'orange';
    default:
      return 'default';
  }
}

function safeLink(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? value : null;
  } catch {
    return null;
  }
}

function editableApplicantStatus(status: EmployerApplicationDto['status']): EditableApplicantStatus {
  switch (status) {
    case 'reviewing':
    case 'shortlisted':
    case 'offered':
    case 'rejected':
      return status;
    default:
      return 'reviewing';
  }
}

/* ------------------------------ public marketing ------------------------------ */

export function ForEmployers() {
  const session = useSession();
  const [faq, setFaq] = useState<number | null>(0);
  const meta = useQuery({
    queryKey: ['meta'],
    queryFn: () => api<MetaDto>('/meta'),
  });
  const accountPath = session.user ? '/employer' : '/register?next=/employer';
  const questions = [
    {
      question: 'What does it cost to work with the academy?',
      answer: `Partnerships have clear, published prices: a launch partner can post free during launch, pay per post is US$29 per role, and a talent partnership is US$99 per month. The standard placement fee is ${money(EMPLOYER_PLACEMENT_FEE_CENTS)} per hire and is configurable. Sponsor funding is separate and agreed with the academy team. Learners never pay to apply or accept an internship.`,
    },
    {
      question: 'Who can apply for internship roles?',
      answer:
        'Academy learners and graduates with the skills relevant to the role can apply through the internship board. You review the applications candidates consent to share with your organisation; the academy team reviews roles before they are published.',
    },
    {
      question: 'What candidate data can we see?',
      answer:
        'You see only the recruitment information a candidate explicitly consents to share with your organisation. Candidates control that consent. Keep candidate information confidential, use it for recruitment only, and do not add it to unrelated systems or marketing lists.',
    },
    {
      question: 'How do we verify a credential?',
      answer:
        'Use the public verification page to check a certificate by its serial number. Approved partners can also create an API key in their workspace and verify credentials through the batch verification endpoint. A credential confirms the academy record; it is not an externally accredited degree or professional licence.',
    },
  ];

  return (
    <div className="page-shell emp-page emp-marketing">
      <PageTitle title="For employers & sponsors" />
      <Link className="emp-brand" to="/">
        <BrandLockup />
      </Link>

      <section className="emp-hero" aria-labelledby="emp-hero-title">
        <div className="emp-hero-copy">
          <Eyebrow>For employers & sponsors</Eyebrow>
          <h1 id="emp-hero-title">
            Hire proven builders.<span>Build the next system.</span>
          </h1>
          <p className="emp-hero-lede">
            Connect with people who learn by building. Post internship roles, review consented applications
            and work with the academy to turn practical learning into a supported placement.
          </p>
          <div className="emp-hero-actions">
            <Link className="button button-primary" to={accountPath}>
              Create an employer account <span aria-hidden="true">→</span>
            </Link>
            <Link className="button button-outline" to="/programs">
              See the curriculum <span aria-hidden="true">↗</span>
            </Link>
          </div>
          <p className="emp-hero-note">
            Want to fund opportunities instead of hiring? You can register a sponsor partnership.
          </p>
        </div>
        <div className="emp-hero-image">
          <img
            src="/images/employers.jpg"
            alt="A mentor and interns working together on a project around a shared desk."
          />
          <div className="emp-hero-card">
            <Icon name="award" />
            <div>
              <span>Academy-connected placements</span>
              <strong>Learn → Build → Verify</strong>
            </div>
          </div>
        </div>
      </section>

      <section className="emp-section" aria-labelledby="emp-how-title">
        <div className="emp-section-heading">
          <Eyebrow>From first conversation to completed placement</Eyebrow>
          <h2 id="emp-how-title">A clear path to a new teammate.</h2>
          <p>Start with a role. Build a fair, consent-led recruitment process around it.</p>
        </div>
        <ol className="emp-steps">
          {[
            [
              '01',
              'Create a partner profile',
              'Tell the academy about your organisation and the people who will review applications.',
            ],
            [
              '02',
              'Post internship roles',
              'Describe the work, requirements, location and stipend. New roles are reviewed by the academy team before publishing.',
            ],
            [
              '03',
              'Review consented applications',
              'See candidate introductions and portfolio links only when they consent to share their application with your organisation.',
            ],
            [
              '04',
              'Hire and confirm placement',
              'Work with the academy to confirm the placement. Completed internships can receive a verified internship certificate.',
            ],
          ].map(([number, title, description]) => (
            <li className="emp-step" key={number}>
              <span className="emp-step-number" aria-hidden="true">
                {number}
              </span>
              <h3>{title}</h3>
              <p>{description}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="emp-section" aria-labelledby="emp-pricing-title">
        <div className="emp-section-heading">
          <Eyebrow>Transparent partnership pricing</Eyebrow>
          <h2 id="emp-pricing-title">Start with the work, not a sales call.</h2>
          <p>
            Published starting prices for employers. Sponsorship packages are arranged with the academy team.
          </p>
        </div>
        <div className="emp-plans">
          {EMPLOYER_PLANS.map((plan) => (
            <article
              className={`emp-plan ${plan.code === 'talent' ? 'emp-plan-featured' : ''}`}
              key={plan.code}
            >
              {plan.code === 'talent' && <Pill tone="cyan">For repeat hiring</Pill>}
              <h3>{plan.name}</h3>
              <p className="emp-price">{plan.price}</p>
              <p className="emp-plan-blurb">{plan.blurb}</p>
              <ul className="emp-check-list">
                {plan.features.map((feature) => (
                  <li key={feature}>{feature}</li>
                ))}
              </ul>
              <Link
                className={plan.code === 'talent' ? 'button button-primary' : 'button button-outline'}
                to={accountPath}
              >
                Choose a partnership <span aria-hidden="true">→</span>
              </Link>
            </article>
          ))}
        </div>
        <p className="emp-pricing-footnote">
          Placement fee: <strong>{money(EMPLOYER_PLACEMENT_FEE_CENTS)} per hire at the standard rate</strong>,
          configurable by agreement. Plan availability and any discounted placement fees are confirmed when
          your partnership is set up.
        </p>
        <div className="emp-sponsor-intro">
          <div>
            <Eyebrow>Fund the next opportunity</Eyebrow>
            <h3>Sponsors make internships possible.</h3>
          </div>
          <p>
            Sponsor partners receive aggregate impact reporting and can have their name on the certificate for
            the roles they fund. Named programs and cohort scholarships can support learners beyond a single
            placement.
          </p>
        </div>
        <div className="emp-plans emp-sponsor-plans">
          {SPONSOR_PACKAGES.map((sponsor) => (
            <article className="emp-plan emp-sponsor-plan" key={sponsor.name}>
              <h3>{sponsor.name}</h3>
              <p className="emp-price">{sponsor.price}</p>
              <p className="emp-plan-blurb">{sponsor.blurb}</p>
              <a
                className="button button-outline"
                href="mailto:internships@intelligencesystems.in?subject=Sponsor%20partnership"
              >
                Discuss sponsorship <span aria-hidden="true">↗</span>
              </a>
            </article>
          ))}
        </div>
        <div className="emp-economics">
          <span className="emp-economics-label">The funding model</span>
          <p>
            Learners never pay to apply for or accept internships. Employers and sponsors fund stipends and
            the academy program.
          </p>
          <p className="small-note">{INTERNSHIP_ECONOMICS_NOTE}</p>
        </div>
      </section>

      <section className="emp-section emp-credentials" aria-labelledby="emp-credentials-title">
        <div>
          <div className="emp-brandmark">
            <BrandMark size={58} />
          </div>
          <Eyebrow>Beyond the introduction</Eyebrow>
          <h2 id="emp-credentials-title">Verify any candidate credential by serial.</h2>
          <p className="emp-section-copy">
            Check a signed academy credential against its public registry record. Approved partners can create
            a verification key in their organisation workspace for batch checks.
          </p>
          <ul className="emp-check-list">
            <li>Public verification for candidates and employers</li>
            <li>Academy-issued internship completion certificates</li>
            <li>API access for approved employer and sponsor partners</li>
          </ul>
          <Link className="button button-primary" to="/verify">
            Open credential verification <span aria-hidden="true">↗</span>
          </Link>
        </div>
        <div className="emp-api-example">
          <span className="emp-api-label">Partner API · verify a batch</span>
          <pre>{`POST /api/v1/verification/batch
Authorization: Bearer <your-key>

{
  "serials": ["YOUR_SERIAL"]
}`}</pre>
          <p>
            Up to 100 serials per request. API keys are shown once and can be revoked by an owner or admin.
          </p>
          <p className="small-note">
            {meta.isPending
              ? 'Loading registry details…'
              : meta.error
                ? 'Registry details could not be loaded. You can still open the public verification page.'
                : `Credential registry issuer: ${meta.data?.issuer ?? 'Intelligence Systems Academy'}`}
          </p>
        </div>
      </section>

      <section className="emp-section emp-faq-section" aria-labelledby="emp-faq-title">
        <div className="emp-faq-intro">
          <Eyebrow>Good to know</Eyebrow>
          <h2 id="emp-faq-title">Partnership questions, answered.</h2>
          <p>Clear expectations from the first application to the final credential.</p>
          <a className="text-link" href="mailto:internships@intelligencesystems.in">
            Still have a question? Talk to us <span aria-hidden="true">↗</span>
          </a>
        </div>
        <div className="emp-faq-list">
          {questions.map((item, index) => (
            <div className={`emp-faq-item ${faq === index ? 'emp-faq-open' : ''}`} key={item.question}>
              <button
                type="button"
                aria-expanded={faq === index}
                aria-controls={`emp-faq-answer-${index}`}
                onClick={() => setFaq(faq === index ? null : index)}
              >
                <span>{item.question}</span>
                <span aria-hidden="true">{faq === index ? '−' : '+'}</span>
              </button>
              {faq === index && <p id={`emp-faq-answer-${index}`}>{item.answer}</p>}
            </div>
          ))}
        </div>
      </section>

      <section className="emp-contact-cta">
        <div>
          <Eyebrow>Let's build a partnership</Eyebrow>
          <h2>Meet the people behind the next system.</h2>
          <p>Tell us about your team or the opportunities you want to fund.</p>
        </div>
        <a className="button button-primary" href="mailto:internships@intelligencesystems.in">
          Contact the partnerships team <span aria-hidden="true">↗</span>
        </a>
      </section>
    </div>
  );
}

/* ------------------------------ organisation hub ------------------------------ */

export function EmployerHub() {
  const session = useSession();
  const { user, loading, error, refresh } = session;
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [showRegister, setShowRegister] = useState(false);
  const [registerKind, setRegisterKind] = useState<'employer' | 'sponsor'>('employer');
  const [created, setCreated] = useState<OrganizationDetailDto | null>(null);
  const organizations = useQuery({
    queryKey: ['employer', 'organizations'],
    queryFn: () => api<OrganizationSummaryDto[]>('/me/organizations'),
    enabled: Boolean(user),
  });
  const register = useMutation({
    mutationFn: (values: z.output<typeof organizationCreateSchema>) =>
      api<OrganizationDetailDto>('/employer/organizations', { method: 'POST', body: values }),
    onSuccess: async (_organization) => {
      toast('Partnership registration received.', 'success');
      await queryClient.invalidateQueries({ queryKey: ['employer', 'organizations'] });
    },
  });

  if (loading)
    return (
      <div className="page-shell">
        <Loading label="Checking your session…" />
      </div>
    );
  if (error)
    return (
      <div className="page-shell">
        <QueryState error={error} retry={() => void refresh()} />
      </div>
    );
  if (!user) {
    return (
      <div className="page-shell emp-page">
        <PageTitle title="Your partnerships" />
        <PageHeading
          eyebrow="Employer & sponsor workspace"
          title="Your partnerships"
          description="Sign in to manage your organisation, roles and partnership impact."
        />
        <EmptyState
          title="Sign in to build a partnership."
          action={
            <Link className="button button-primary" to="/login?next=/employer">
              Sign in to the academy
            </Link>
          }
        >
          Your organisations, applications and team are kept in your signed-in workspace.
        </EmptyState>
      </div>
    );
  }
  if (organizations.isPending)
    return (
      <div className="page-shell">
        <Loading label="Loading your partnerships…" />
      </div>
    );
  if (organizations.error)
    return (
      <div className="page-shell">
        <QueryState error={organizations.error} retry={() => void organizations.refetch()} />
      </div>
    );

  return (
    <div className="page-shell emp-page emp-hub">
      <PageTitle title="Your partnerships" />
      <PageHeading
        eyebrow="Employer & sponsor workspace"
        title="Your partnerships"
        description="Prepare internship roles, review consented applications and keep your team connected."
        action={
          <button
            type="button"
            className="button button-primary"
            onClick={() => {
              setCreated(null);
              setRegisterKind('employer');
              setShowRegister(true);
            }}
          >
            Register a partnership <span aria-hidden="true">→</span>
          </button>
        }
      />

      {created && (
        <div className="notice emp-pending-notice" role="status">
          <strong>Registration received — pending review.</strong>
          <p>
            Your organisation is awaiting academy approval. You can prepare the partner profile and team now.
          </p>
          <Link className="text-link" to={`/employer/${created.slug}`}>
            Open your new organisation <span aria-hidden="true">→</span>
          </Link>
        </div>
      )}

      {!organizations.data?.length && !created && !showRegister ? (
        <EmptyState
          title="Your next partnership starts here."
          action={
            <button className="button button-primary" type="button" onClick={() => setShowRegister(true)}>
              Create a partner profile
            </button>
          }
        >
          Register an employer or sponsor organisation, then build your team and prepare your first role.
        </EmptyState>
      ) : (
        <div className="emp-org-grid">
          {organizations.data?.map((organization) => (
            <article className="emp-org-card" key={organization.id}>
              <div className="emp-card-top">
                <Pill>{titleCase(organization.kind)}</Pill>
                <Pill tone={statusTone(organization.status)}>{titleCase(organization.status)}</Pill>
              </div>
              <h2>
                <Link to={`/employer/${organization.slug}`}>{organization.name}</Link>
              </h2>
              <p className="emp-card-role">
                {roleLabel(organization.role)} · {planLabels[organization.plan]}
              </p>
              <div className="emp-org-counts">
                <span>
                  <strong>{organization.openRoles}</strong>Open roles
                </span>
                <span>
                  <strong>{organization.openApplications}</strong>Open applications
                </span>
              </div>
              <Link className="text-link" to={`/employer/${organization.slug}`}>
                Open organisation workspace <span aria-hidden="true">→</span>
              </Link>
            </article>
          ))}
        </div>
      )}

      {showRegister && (
        <section className="settings-panel emp-panel emp-register-panel" aria-labelledby="emp-register-title">
          <div className="settings-title">
            <div>
              <Eyebrow>New partnership</Eyebrow>
              <h2 id="emp-register-title">Create a partner profile.</h2>
              <p className="muted">
                New registrations are reviewed by the academy team before roles or API keys can go live.
              </p>
            </div>
            <button
              type="button"
              className="button button-outline button-small"
              onClick={() => setShowRegister(false)}
            >
              Close form
            </button>
          </div>
          {!user.emailVerified && (
            <p className="notice">Verify your email address before registering a partnership.</p>
          )}
          <ValidatedForm
            key={`register-${registerKind}`}
            schema={organizationCreateSchema}
            defaultValues={{
              name: '',
              kind: registerKind,
              website: '',
              contactEmail: user.email,
              country: '',
              descriptionMd: '',
              websiteHoneypot: '',
            }}
            submitLabel="Submit partnership registration"
            submit={async (values) => {
              const organization = await register.mutateAsync(values);
              setCreated(organization);
              setShowRegister(false);
            }}
          >
            {(form) => (
              <>
                <div className="form-grid">
                  <label className="field">
                    <span>Organisation name</span>
                    <input
                      {...form.register('name')}
                      maxLength={120}
                      autoComplete="organization"
                      aria-invalid={!!form.formState.errors.name}
                      aria-describedby="emp-org-name-error"
                    />
                    <FieldError id="emp-org-name-error" message={form.formState.errors.name?.message} />
                  </label>
                  <label className="field">
                    <span>Partnership type</span>
                    <select {...form.register('kind')} aria-describedby="emp-org-kind-error">
                      <option value="employer">Employer — hire interns</option>
                      <option value="sponsor">Sponsor — fund opportunities</option>
                    </select>
                    <FieldError id="emp-org-kind-error" message={form.formState.errors.kind?.message} />
                  </label>
                  <label className="field">
                    <span>Partnership contact email</span>
                    <input
                      {...form.register('contactEmail')}
                      type="email"
                      maxLength={254}
                      autoComplete="email"
                      aria-invalid={!!form.formState.errors.contactEmail}
                      aria-describedby="emp-org-email-error"
                    />
                    <FieldError
                      id="emp-org-email-error"
                      message={form.formState.errors.contactEmail?.message}
                    />
                  </label>
                  <label className="field">
                    <span>
                      Website <small>(optional)</small>
                    </span>
                    <input
                      {...form.register('website')}
                      type="url"
                      placeholder="https://yourorganisation.com"
                      maxLength={2048}
                      aria-invalid={!!form.formState.errors.website}
                      aria-describedby="emp-org-website-error"
                    />
                    <FieldError id="emp-org-website-error" message={form.formState.errors.website?.message} />
                  </label>
                  <label className="field">
                    <span>
                      Country code <small>(optional, two letters)</small>
                    </span>
                    <input
                      {...form.register('country', { setValueAs: (value) => value.trim().toUpperCase() })}
                      maxLength={2}
                      placeholder="NG"
                      autoComplete="country"
                      aria-invalid={!!form.formState.errors.country}
                      aria-describedby="emp-org-country-error"
                    />
                    <FieldError id="emp-org-country-error" message={form.formState.errors.country?.message} />
                  </label>
                  <label className="field span-two">
                    <span>About your organisation</span>
                    <textarea
                      {...form.register('descriptionMd')}
                      rows={4}
                      maxLength={4000}
                      placeholder="Describe your mission, your team and the kind of opportunities you want to create."
                      aria-describedby="emp-org-description-help"
                    />
                    <span id="emp-org-description-help" className="small-note">
                      Supports Markdown. The academy team uses this to understand your partnership.
                    </span>
                  </label>
                  <label className="honeypot" aria-hidden="true" tabIndex={-1}>
                    Website
                    <input {...form.register('websiteHoneypot')} tabIndex={-1} autoComplete="off" />
                  </label>
                </div>
              </>
            )}
          </ValidatedForm>
        </section>
      )}

      <section className="emp-sponsor-callout">
        <div>
          <Eyebrow>Want to sponsor internships instead?</Eyebrow>
          <h2>Fund opportunity. Report your impact.</h2>
          <p>
            Register a sponsor organisation to support stipends, cohorts and named programs. Sponsors receive
            aggregate impact reporting rather than candidate personal data.
          </p>
        </div>
        <button
          type="button"
          className="button button-outline"
          onClick={() => {
            setCreated(null);
            setRegisterKind('sponsor');
            setShowRegister(true);
          }}
        >
          Register as a sponsor <span aria-hidden="true">→</span>
        </button>
      </section>
    </div>
  );
}

/* ------------------------------ organisation workspace ------------------------------ */

export function EmployerOrg() {
  const session = useSession();
  const { user, loading, error, refresh } = session;
  const { slug } = useParams<{ slug: string }>();
  const organization = useQuery({
    queryKey: ['employer', 'organization', slug],
    queryFn: () => api<OrganizationDetailDto>(`/employer/organizations/${encodeURIComponent(slug ?? '')}`),
    enabled: Boolean(user && slug),
    retry: false,
  });

  if (loading)
    return (
      <div className="page-shell">
        <Loading label="Checking your session…" />
      </div>
    );
  if (error)
    return (
      <div className="page-shell">
        <QueryState error={error} retry={() => void refresh()} />
      </div>
    );
  if (!user) {
    return (
      <div className="page-shell emp-page">
        <EmptyState
          title="Sign in to your partnership workspace."
          action={
            <Link className="button button-primary" to="/login?next=/employer">
              Sign in to the academy
            </Link>
          }
        />
      </div>
    );
  }
  if (!slug)
    return (
      <div className="page-shell">
        <EmptyState
          title="Choose an organisation to continue."
          action={
            <Link className="button button-outline" to="/employer">
              Your partnerships
            </Link>
          }
        />
      </div>
    );
  if (organization.isPending)
    return (
      <div className="page-shell">
        <Loading label="Loading organisation workspace…" rows={5} />
      </div>
    );
  if (organization.error) {
    if (organization.error instanceof ApiError && [403, 404].includes(organization.error.status)) {
      return (
        <div className="page-shell emp-page">
          <EmptyState
            title="This workspace is not available to your account."
            action={
              <Link className="button button-outline" to="/employer">
                Return to your partnerships
              </Link>
            }
          >
            The organisation may not exist, or your account may not be a member. Contact the partnership owner
            if you need access.
          </EmptyState>
        </div>
      );
    }
    return (
      <div className="page-shell">
        <QueryState error={organization.error} retry={() => void organization.refetch()} />
      </div>
    );
  }
  if (!organization.data) return null;
  return (
    <EmployerWorkspace
      key={organization.data.id}
      organization={organization.data}
      userId={user.id}
      emailVerified={user.emailVerified}
    />
  );
}

const workspaceTabs = ['Overview', 'Roles', 'Applicants', 'Team', 'Billing'] as const;
type WorkspaceTab = (typeof workspaceTabs)[number];

function EmployerWorkspace({
  organization,
  userId,
  emailVerified,
}: {
  organization: OrganizationDetailDto;
  userId: string;
  emailVerified: boolean;
}) {
  const queryClient = useQueryClient();
  const { toast, apiError } = useToast();
  const [tab, setTab] = useState<WorkspaceTab>('Overview');
  const [confirm, setConfirm] = useState<ConfirmAction | null>(null);
  const myRole = organization.myRole ?? 'recruiter';
  const canManage = myRole === 'owner' || myRole === 'admin';
  const isOwner = myRole === 'owner';
  const confirmMutation = useMutation({
    mutationFn: (action: ConfirmAction) => action.action(),
    onSuccess: async (_result, action) => {
      action.onSuccess?.();
      setConfirm(null);
      toast(action.success, 'success');
      await queryClient.invalidateQueries({ queryKey: ['employer'] });
    },
    onError: apiError,
  });

  return (
    <div className="page-shell emp-page emp-workspace">
      <PageTitle title={organization.name} />
      <Link className="emp-back-link" to="/employer">
        ← Your partnerships
      </Link>
      <PageHeading
        eyebrow={`${titleCase(organization.kind)} partnership · ${roleLabel(myRole)}`}
        title={organization.name}
        description="A shared workspace for opportunities, people and measurable impact."
        action={<Pill tone={statusTone(organization.status)}>{titleCase(organization.status)}</Pill>}
      />
      {organization.status === 'pending' && (
        <div className="notice emp-pending-notice" role="status">
          Your organisation is awaiting academy approval. You can prepare roles now.
          <p>New roles are reviewed and published by the academy team.</p>
        </div>
      )}
      {organization.status === 'suspended' && (
        <p className="notice">
          This partnership is suspended. Contact the academy team before publishing roles or creating API
          keys.
        </p>
      )}
      {!canManage && (
        <p className="notice">
          Recruiter access is read-only for organisation details, roles and team management. You can review
          applications where allowed.
        </p>
      )}

      <nav className="emp-tabs" aria-label="Organisation workspace">
        {workspaceTabs.map((name) => (
          <button
            type="button"
            key={name}
            className="emp-tab"
            aria-expanded={tab === name}
            aria-controls={`emp-workspace-${name.toLowerCase()}`}
            onClick={() => setTab(name)}
          >
            {name}
          </button>
        ))}
      </nav>

      <section id="emp-workspace-overview" aria-label="Organisation overview" hidden={tab !== 'Overview'}>
        <OverviewPanel organization={organization} canManage={canManage} />
      </section>
      <section id="emp-workspace-roles" aria-label="Internship roles" hidden={tab !== 'Roles'}>
        <RolePanel
          organization={organization}
          canManage={canManage}
          verified={emailVerified}
          requestConfirm={(action) => setConfirm(action)}
        />
      </section>
      <section
        id="emp-workspace-applicants"
        aria-label="Candidate applications"
        hidden={tab !== 'Applicants'}
      >
        <ApplicantPanel organization={organization} verified={emailVerified} />
      </section>
      <section id="emp-workspace-team" aria-label="Organisation team" hidden={tab !== 'Team'}>
        <TeamPanel
          organization={organization}
          canManage={canManage}
          isOwner={isOwner}
          userId={userId}
          requestConfirm={(action) => setConfirm(action)}
        />
      </section>
      <section id="emp-workspace-billing" aria-label="Billing and API keys" hidden={tab !== 'Billing'}>
        <BillingPanel
          organization={organization}
          canManage={canManage}
          emailVerified={emailVerified}
          requestConfirm={(action) => setConfirm(action)}
        />
      </section>

      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.title ?? 'Confirm action'}
        label={confirm?.label}
        pending={confirmMutation.isPending}
        danger
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          if (confirm) confirmMutation.mutate(confirm);
        }}
      >
        <p>{confirm?.description}</p>
      </ConfirmDialog>
    </div>
  );
}

function ImpactGrid({ organization }: { organization: OrganizationDetailDto }) {
  const stats = [
    ['Funded roles', organization.impact.fundedRoles],
    ['Stipends committed', money(organization.impact.stipendsCommittedCents)],
    ['Hires', organization.impact.hires],
    ['Completions', organization.impact.completions],
    ['Credentials issued', organization.impact.credentialsIssued],
  ];
  return (
    <div className="emp-impact-grid" aria-label="Partnership impact">
      {stats.map(([label, value]) => (
        <div className="emp-stat" key={label}>
          <strong>{value}</strong>
          <span>{label}</span>
        </div>
      ))}
    </div>
  );
}

function OverviewPanel({
  organization,
  canManage,
}: {
  organization: OrganizationDetailDto;
  canManage: boolean;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const update = useMutation({
    mutationFn: (values: z.output<typeof organizationUpdateSchema>) =>
      api<OrganizationDetailDto>(`/employer/organizations/${organization.id}`, {
        method: 'PATCH',
        body: values,
      }),
    onSuccess: async (updated) => {
      queryClient.setQueryData(['employer', 'organization', updated.slug], updated);
      toast('Organisation profile saved.', 'success');
      await queryClient.invalidateQueries({ queryKey: ['employer'] });
    },
  });
  return (
    <>
      <div className="emp-panel-heading">
        <div>
          <Eyebrow>Your impact</Eyebrow>
          <h2>Opportunity, in perspective.</h2>
        </div>
        <Pill tone="cyan">{planLabels[organization.plan]}</Pill>
      </div>
      <ImpactGrid organization={organization} />
      {organization.kind === 'sponsor' && (
        <p className="small-note emp-reporting-note">
          Sponsors receive aggregate impact reporting. Candidate personal data is not shown in sponsored
          application review.
        </p>
      )}
      <section className="settings-panel emp-panel" aria-labelledby="emp-profile-title">
        <div className="settings-title">
          <div>
            <h3 id="emp-profile-title">Organisation profile</h3>
            <p className="muted">The academy team uses this information to understand your partnership.</p>
          </div>
        </div>
        <dl className="emp-detail-list">
          <div>
            <dt>Partnership type</dt>
            <dd>{titleCase(organization.kind)}</dd>
          </div>
          <div>
            <dt>Contact email</dt>
            <dd>
              <a href={`mailto:${encodeURIComponent(organization.contactEmail)}`}>
                {organization.contactEmail}
              </a>
            </dd>
          </div>
          <div>
            <dt>Website</dt>
            <dd>
              {safeLink(organization.website) ? (
                <a href={organization.website} target="_blank" rel="noopener noreferrer">
                  Visit organisation website ↗
                </a>
              ) : (
                '—'
              )}
            </dd>
          </div>
          <div>
            <dt>Country code</dt>
            <dd>{organization.country || '—'}</dd>
          </div>
          <div>
            <dt>Registered</dt>
            <dd>{date(organization.createdAt)}</dd>
          </div>
        </dl>
        <Markdown content={organization.descriptionMd || 'No profile description provided yet.'} />
        {canManage ? (
          <ValidatedForm
            key={`${organization.id}-${organization.name}-${organization.contactEmail}-${organization.website}-${organization.descriptionMd}`}
            schema={organizationUpdateSchema}
            defaultValues={{
              name: organization.name,
              website: organization.website,
              contactEmail: organization.contactEmail,
              descriptionMd: organization.descriptionMd,
            }}
            submitLabel="Save organisation profile"
            submit={async (values) => {
              await update.mutateAsync(values);
            }}
          >
            {(form) => (
              <div className="form-grid">
                <label className="field">
                  <span>Organisation name</span>
                  <input {...form.register('name')} maxLength={120} autoComplete="organization" />
                  <FieldError id="emp-profile-name-error" message={form.formState.errors.name?.message} />
                </label>
                <label className="field">
                  <span>Contact email</span>
                  <input
                    {...form.register('contactEmail')}
                    type="email"
                    maxLength={254}
                    autoComplete="email"
                  />
                  <FieldError
                    id="emp-profile-email-error"
                    message={form.formState.errors.contactEmail?.message}
                  />
                </label>
                <label className="field span-two">
                  <span>
                    Website <small>(optional)</small>
                  </span>
                  <input
                    {...form.register('website')}
                    type="url"
                    placeholder="https://yourorganisation.com"
                    maxLength={2048}
                  />
                  <FieldError
                    id="emp-profile-website-error"
                    message={form.formState.errors.website?.message}
                  />
                </label>
                <label className="field span-two">
                  <span>About your organisation</span>
                  <textarea {...form.register('descriptionMd')} rows={5} maxLength={4000} />
                  <span className="small-note">Supports Markdown.</span>
                </label>
              </div>
            )}
          </ValidatedForm>
        ) : (
          <p className="small-note">Ask an owner or admin to update the organisation profile.</p>
        )}
      </section>
    </>
  );
}

/* ------------------------------ roles ------------------------------ */

function RolePanel({
  organization,
  canManage,
  verified,
  requestConfirm,
}: {
  organization: OrganizationDetailDto;
  canManage: boolean;
  verified: boolean;
  requestConfirm: (action: ConfirmAction) => void;
}) {
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<OrgRoleDto | null>(null);
  if (organization.kind !== 'employer') {
    return (
      <EmptyState title="Sponsorship is about funding, not direct hiring.">
        Sponsor partners support academy internships through stipend, cohort and program funding. Contact the
        academy team to arrange sponsored roles and impact reporting.
      </EmptyState>
    );
  }
  return (
    <>
      <div className="emp-panel-heading">
        <div>
          <Eyebrow>Internship opportunities</Eyebrow>
          <h2>Make room for a new builder.</h2>
          <p className="muted">New roles are reviewed and published by the academy team.</p>
        </div>
        {canManage && (
          <button
            type="button"
            className="button button-primary"
            onClick={() => {
              setCreating(true);
              setEditing(null);
            }}
          >
            Create a draft role <span aria-hidden="true">→</span>
          </button>
        )}
      </div>
      {canManage && !verified && (
        <p className="notice">Verify your email address before creating or editing roles.</p>
      )}
      {(creating || editing) && canManage && (
        <section
          className="settings-panel emp-panel emp-role-form-panel"
          aria-label={editing ? 'Edit internship role' : 'Create internship role'}
        >
          <div className="settings-title">
            <div>
              <h3>{editing ? 'Edit internship role' : 'Create an internship role'}</h3>
              <p className="muted">
                Describe the real work and the support available to the intern. The academy reviews new roles
                before publishing.
              </p>
            </div>
            <button
              type="button"
              className="button button-outline button-small"
              onClick={() => {
                setCreating(false);
                setEditing(null);
              }}
            >
              Close form
            </button>
          </div>
          <OrgRoleForm
            organizationId={organization.id}
            role={editing ?? undefined}
            verified={verified}
            onDone={() => {
              setCreating(false);
              setEditing(null);
            }}
          />
        </section>
      )}
      {!organization.roles.length ? (
        <EmptyState
          title="Your first internship role starts with a clear brief."
          action={
            canManage ? (
              <button
                type="button"
                className="button button-outline"
                onClick={() => {
                  setCreating(true);
                  setEditing(null);
                }}
              >
                Create a role
              </button>
            ) : undefined
          }
        >
          Describe the project, who will mentor the intern and how your organisation will support the stipend.
        </EmptyState>
      ) : (
        <div className="emp-role-list">
          {organization.roles.map((role) => (
            <article className="emp-role-card" key={role.id}>
              <div className="emp-role-heading">
                <div>
                  <div className="emp-card-top">
                    <Pill tone={statusTone(role.status)}>{titleCase(role.status)}</Pill>
                    <Pill>{titleCase(role.fundingType)} funding</Pill>
                  </div>
                  <h3>{role.title}</h3>
                </div>
                <Pill tone="cyan">
                  {role.positions} {role.positions === 1 ? 'position' : 'positions'}
                </Pill>
              </div>
              <p className="emp-card-meta">
                {titleCase(role.workType)} · {role.location}
              </p>
              <p className="emp-role-stipend">
                Stipend:{' '}
                <strong>
                  {role.stipendCents === 0
                    ? 'Discussed during interview'
                    : money(role.stipendCents, role.stipendCurrency)}
                </strong>
              </p>
              <details className="emp-role-details">
                <summary>Role description & requirements</summary>
                <Markdown content={role.descriptionMd} />
                <h4>What we are looking for</h4>
                <Markdown
                  content={role.requirementsMd || 'Requirements will be shared by the organisation.'}
                />
              </details>
              {canManage && role.status !== 'closed' && (
                <div className="emp-actions">
                  <button
                    type="button"
                    className="button button-outline button-small"
                    onClick={() => {
                      setEditing(role);
                      setCreating(false);
                    }}
                    disabled={!verified}
                  >
                    Edit role
                  </button>
                  <button
                    type="button"
                    className="button button-danger button-small"
                    onClick={() =>
                      requestConfirm({
                        title: `Close “${role.title}”?`,
                        description:
                          'This removes the role from the internship board. You will no longer be able to edit it.',
                        label: 'Close role',
                        success: 'Internship role closed.',
                        action: () => api(`/employer/roles/${role.id}`, { method: 'DELETE' }),
                        onSuccess: () => {
                          setEditing(null);
                          setCreating(false);
                        },
                      })
                    }
                  >
                    Close role
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </>
  );
}

function OrgRoleForm({
  organizationId,
  role,
  verified,
  onDone,
}: {
  organizationId: string;
  role?: OrgRoleDto;
  verified: boolean;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const save = useMutation({
    mutationFn: (values: z.output<typeof orgRoleUpsertSchema>) => {
      const body = {
        title: values.title,
        location: values.location,
        workType: values.workType,
        stipendCents: values.stipendCents,
        stipendCurrency: values.stipendCurrency,
        positions: values.positions,
        descriptionMd: values.descriptionMd,
        requirementsMd: values.requirementsMd,
        ...(!role
          ? {
              slug: values.slug,
              duration: values.duration,
              programSlug: values.programSlug,
              mentorName: values.mentorName,
            }
          : {}),
      };
      return api<{ id: string; status: 'draft'; slug: string } | { ok: true }>(
        role ? `/employer/roles/${role.id}` : `/employer/organizations/${organizationId}/roles`,
        { method: role ? 'PATCH' : 'POST', body },
      );
    },
    onSuccess: async () => {
      toast(role ? 'Internship role changes saved.' : 'Internship role saved as a draft.', 'success');
      await queryClient.invalidateQueries({ queryKey: ['employer'] });
    },
  });
  return (
    <ValidatedForm
      schema={orgRoleUpsertSchema}
      defaultValues={{
        slug: role?.slug,
        title: role?.title ?? '',
        location: role?.location ?? 'Remote',
        workType: role?.workType ?? 'remote',
        duration: '',
        stipendCents: role ? role.stipendCents / 100 : 0,
        stipendCurrency: role?.stipendCurrency === 'USD' ? 'USD' : 'USD',
        positions: role?.positions ?? 1,
        descriptionMd: role?.descriptionMd ?? '',
        requirementsMd: role?.requirementsMd ?? '',
        programSlug: undefined,
        mentorName: '',
      }}
      submitLabel={role ? 'Save role changes' : 'Create draft role'}
      submit={async (values) => {
        await save.mutateAsync(values);
        onDone();
      }}
    >
      {(form: RoleForm) => (
        <>
          {!verified && (
            <p className="notice">Email verification is required before this role can be saved.</p>
          )}
          <div className="form-grid">
            <label className="field span-two">
              <span>Role title</span>
              <input
                {...form.register('title')}
                minLength={3}
                maxLength={160}
                aria-invalid={!!form.formState.errors.title}
                aria-describedby="emp-role-title-error"
              />
              <FieldError id="emp-role-title-error" message={form.formState.errors.title?.message} />
            </label>
            {!role && (
              <label className="field span-two">
                <span>
                  Role URL slug <small>(optional)</small>
                </span>
                <input
                  {...form.register('slug')}
                  maxLength={80}
                  placeholder="machine-learning-intern"
                  aria-describedby="emp-role-slug-help"
                />
                <span id="emp-role-slug-help" className="small-note">
                  Use lowercase letters, numbers and single hyphens. The academy can also create one from the
                  title.
                </span>
                <FieldError id="emp-role-slug-error" message={form.formState.errors.slug?.message} />
              </label>
            )}
            <label className="field">
              <span>Location</span>
              <input {...form.register('location')} maxLength={120} />
              <FieldError id="emp-role-location-error" message={form.formState.errors.location?.message} />
            </label>
            <label className="field">
              <span>Work type</span>
              <select {...form.register('workType')}>
                <option value="remote">Remote</option>
                <option value="hybrid">Hybrid</option>
                <option value="onsite">Onsite</option>
              </select>
            </label>
            <label className="field">
              <span>Duration</span>
              <input {...form.register('duration')} maxLength={80} placeholder="12 weeks" />
            </label>
            <label className="field">
              <span>Number of positions</span>
              <input
                {...form.register('positions', { valueAsNumber: true })}
                type="number"
                min={1}
                max={50}
                step={1}
                aria-invalid={!!form.formState.errors.positions}
                aria-describedby="emp-role-positions-error"
              />
              <FieldError id="emp-role-positions-error" message={form.formState.errors.positions?.message} />
            </label>
            <label className="field">
              <span>Stipend (US$)</span>
              <input
                {...form.register('stipendCents', {
                  setValueAs: (value) => (value === '' ? 0 : Math.round(Number(value) * 100)),
                })}
                type="number"
                min={0}
                max={100000}
                step="0.01"
                aria-invalid={!!form.formState.errors.stipendCents}
                aria-describedby="emp-role-stipend-help"
              />
              <span id="emp-role-stipend-help" className="small-note">
                Use 0 for “discussed during interview”. The learner is never charged.
              </span>
              <FieldError id="emp-role-stipend-error" message={form.formState.errors.stipendCents?.message} />
            </label>
            <label className="field">
              <span>Stipend currency</span>
              <select {...form.register('stipendCurrency')}>
                <option value="USD">USD — US dollars</option>
              </select>
            </label>
            <label className="field span-two">
              <span>Role description</span>
              <textarea
                {...form.register('descriptionMd')}
                rows={6}
                minLength={20}
                maxLength={8000}
                placeholder="Describe the project, responsibilities and what the intern will build."
                aria-invalid={!!form.formState.errors.descriptionMd}
                aria-describedby="emp-role-description-error"
              />
              <span className="small-note">At least 20 characters. Supports Markdown.</span>
              <FieldError
                id="emp-role-description-error"
                message={form.formState.errors.descriptionMd?.message}
              />
            </label>
            <label className="field span-two">
              <span>Requirements</span>
              <textarea
                {...form.register('requirementsMd')}
                rows={4}
                maxLength={8000}
                placeholder="Describe relevant skills, portfolio expectations and support available."
              />
              <span className="small-note">Supports Markdown.</span>
            </label>
            {!role && (
              <label className="field">
                <span>
                  Academy program slug <small>(optional)</small>
                </span>
                <input {...form.register('programSlug')} maxLength={80} placeholder="python-programming" />
                <span className="small-note">Link to a published academy program.</span>
                <FieldError
                  id="emp-role-program-error"
                  message={form.formState.errors.programSlug?.message}
                />
              </label>
            )}
            {!role && (
              <label className="field">
                <span>
                  Mentor name <small>(optional)</small>
                </span>
                <input {...form.register('mentorName')} maxLength={120} autoComplete="name" />
              </label>
            )}
          </div>
          <p className="notice">New roles are reviewed and published by the academy team.</p>
        </>
      )}
    </ValidatedForm>
  );
}

/* ------------------------------ applications ------------------------------ */

function ApplicantPanel({
  organization,
  verified,
}: {
  organization: OrganizationDetailDto;
  verified: boolean;
}) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [roleId, setRoleId] = useState('');
  const pageSize = 20;
  const applications = useQuery({
    queryKey: ['employer', 'applications', organization.id, page, pageSize, status, roleId],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      if (status) params.set('status', status);
      if (roleId) params.set('roleId', roleId);
      return api<PageDto<EmployerApplicationDto>>(
        `/employer/organizations/${organization.id}/applications?${params.toString()}`,
      );
    },
    enabled: organization.kind !== 'sponsor' && organization.status === 'approved',
  });

  if (organization.kind === 'sponsor')
    return (
      <EmptyState title="Aggregate impact only.">
        Sponsor partners receive impact reporting rather than candidate personal data. Contact the academy
        team for a sponsorship report.
      </EmptyState>
    );
  if (organization.status === 'pending')
    return (
      <EmptyState title="Applications open after approval.">
        Your organisation is awaiting academy approval. Prepare your profile and team, then review consented
        applications when the academy enables recruitment access.
      </EmptyState>
    );
  if (organization.status === 'suspended')
    return (
      <EmptyState title="Recruitment access is paused.">
        This partnership is suspended. Contact the academy team before reviewing applications.
      </EmptyState>
    );
  return (
    <>
      <div className="emp-panel-heading">
        <div>
          <Eyebrow>Consented introductions</Eyebrow>
          <h2>Review the people behind the work.</h2>
          <p className="muted">
            Candidates choose what to share. Only applications with recruitment consent appear here.
          </p>
        </div>
      </div>
      {!verified && (
        <p className="notice">
          Verify your email address before updating an application or sending an offer.
        </p>
      )}
      <div className="emp-filters">
        <label className="field">
          <span>Filter by role</span>
          <select
            value={roleId}
            onChange={(event) => {
              setRoleId(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All internship roles</option>
            {organization.roles.map((role) => (
              <option value={role.id} key={role.id}>
                {role.title}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Filter by status</span>
          <select
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            {['new', 'reviewing', 'shortlisted', 'offered', 'accepted', 'hired', 'completed', 'rejected'].map(
              (value) => (
                <option value={value} key={value}>
                  {APPLICATION_STATUS_LABELS[value as keyof typeof APPLICATION_STATUS_LABELS]}
                </option>
              ),
            )}
          </select>
        </label>
      </div>
      {applications.isPending ? (
        <Loading label="Loading consented applications…" />
      ) : applications.error ? (
        <QueryState error={applications.error} retry={() => void applications.refetch()} />
      ) : !applications.data?.items.length ? (
        <EmptyState
          title={
            status || roleId
              ? 'No applications match these filters.'
              : 'No consented applications to review yet.'
          }
        >
          Applications will appear here after candidates consent to share their recruitment information with
          your organisation.
        </EmptyState>
      ) : (
        <>
          <div className="emp-application-list">
            {applications.data.items.map((application) => (
              <ApplicantCard key={application.id} application={application} verified={verified} />
            ))}
          </div>
          <Pagination page={page} pageSize={pageSize} total={applications.data.total} onPage={setPage} />
        </>
      )}
    </>
  );
}

function ApplicantCard({
  application,
  verified,
}: {
  application: EmployerApplicationDto;
  verified: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const update = useMutation({
    mutationFn: (values: ApplicantUpdate) =>
      api(`/employer/applications/${application.id}`, { method: 'PATCH', body: values }),
    onSuccess: async () => {
      toast('Application updated.', 'success');
      setExpanded(false);
      await queryClient.invalidateQueries({ queryKey: ['employer'] });
    },
  });
  const portfolio = safeLink(application.candidate.portfolioUrl);
  const linkedin = safeLink(application.candidate.linkedinUrl);
  const defaultStatus = editableApplicantStatus(application.status);
  return (
    <article className="emp-applicant-card">
      <div className="emp-applicant-heading">
        <div className="emp-person">
          <Avatar name={application.candidate.name} size={44} />
          <div>
            <h3>{application.candidate.name}</h3>
            <a href={`mailto:${encodeURIComponent(application.candidate.email)}`}>
              {application.candidate.email}
            </a>
          </div>
        </div>
        <Pill tone={statusTone(application.status)}>{APPLICATION_STATUS_LABELS[application.status]}</Pill>
      </div>
      <div className="emp-card-meta">
        {application.role.title} · Shared {relative(application.sharedWithOrgAt ?? application.submittedAt)}
      </div>
      <p className="emp-applicant-message">{application.candidate.message}</p>
      <div className="emp-actions">
        {portfolio && (
          <a className="text-link" href={portfolio} target="_blank" rel="noopener noreferrer">
            Portfolio ↗
          </a>
        )}
        {linkedin && (
          <a className="text-link" href={linkedin} target="_blank" rel="noopener noreferrer">
            LinkedIn ↗
          </a>
        )}
        {application.candidate.phone && (
          <a className="text-link" href={`tel:${application.candidate.phone}`}>
            Call candidate
          </a>
        )}
        {application.offerCents !== null && <Pill tone="orange">Offer: {money(application.offerCents)}</Pill>}
      </div>
      {application.recruiterNotes && (
        <p className="emp-recruiter-notes">
          <strong>Team notes</strong>
          {application.recruiterNotes}
        </p>
      )}
      {(['accepted', 'hired', 'completed', 'declined', 'withdrawn'] as const).some(
        (value) => value === application.status,
      ) ? (
        <p className="small-note">
          The candidate has responded. Placement and completion status are confirmed by the academy team.
        </p>
      ) : (
        <>
          <button
            type="button"
            className="button button-outline button-small"
            aria-expanded={expanded}
            aria-controls={`emp-applicant-form-${application.id}`}
            disabled={!verified}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? 'Close review' : 'Update application'}{' '}
            <span aria-hidden="true">{expanded ? '−' : '+'}</span>
          </button>
          {expanded && (
            <div id={`emp-applicant-form-${application.id}`} className="emp-applicant-form">
              <ValidatedForm
                key={`${application.id}-${application.updatedAt}`}
                schema={employerApplicationUpdateSchema}
                defaultValues={{
                  status: defaultStatus,
                  notes: application.recruiterNotes,
                  offerCents: application.offerCents === null ? undefined : application.offerCents / 100,
                }}
                submitLabel={application.status === 'offered' ? 'Update application' : 'Save review'}
                submit={async (values) => {
                  const body = {
                    status: values.status,
                    notes: values.notes,
                    ...(values.status === 'offered' ? { offerCents: values.offerCents } : {}),
                  };
                  await update.mutateAsync(body);
                }}
              >
                {(form) => (
                  <>
                    <label className="field">
                      <span>Review status</span>
                      <select {...form.register('status')}>
                        <option value="reviewing">In review</option>
                        <option value="shortlisted">Shortlisted</option>
                        <option value="offered">Send an offer</option>
                        <option value="rejected">Not selected</option>
                      </select>
                      <FieldError
                        id={`emp-applicant-status-error-${application.id}`}
                        message={form.formState.errors.status?.message}
                      />
                    </label>
                    <label className="field">
                      <span>Recruiter notes</span>
                      <textarea
                        {...form.register('notes')}
                        rows={4}
                        maxLength={2000}
                        placeholder="Private notes for your organisation's recruitment team."
                      />
                      <FieldError
                        id={`emp-applicant-notes-error-${application.id}`}
                        message={form.formState.errors.notes?.message}
                      />
                    </label>
                    {form.watch('status') === 'offered' && (
                      <label className="field">
                        <span>Offer stipend (US$)</span>
                        <input
                          {...form.register('offerCents', {
                            setValueAs: (value) =>
                              value === '' ? undefined : Math.round(Number(value) * 100),
                          })}
                          type="number"
                          min={0}
                          max={100000}
                          step="0.01"
                        />
                        <span className="small-note">
                          Leave blank to use the posted stipend. Sending an offer notifies the candidate;
                          hiring and placement are confirmed by the academy.
                        </span>
                        <FieldError
                          id={`emp-applicant-offer-error-${application.id}`}
                          message={form.formState.errors.offerCents?.message}
                        />
                      </label>
                    )}
                  </>
                )}
              </ValidatedForm>
            </div>
          )}
        </>
      )}
    </article>
  );
}

/* ------------------------------ team ------------------------------ */

function TeamPanel({
  organization,
  canManage,
  isOwner,
  userId,
  requestConfirm,
}: {
  organization: OrganizationDetailDto;
  canManage: boolean;
  isOwner: boolean;
  userId: string;
  requestConfirm: (action: ConfirmAction) => void;
}) {
  return (
    <>
      <div className="emp-panel-heading">
        <div>
          <Eyebrow>People behind the partnership</Eyebrow>
          <h2>A small team. Shared responsibility.</h2>
          <p className="muted">Admins manage roles, people and billing. Recruiters review applications.</p>
        </div>
      </div>
      {canManage && (
        <section className="settings-panel emp-panel" aria-labelledby="emp-invite-title">
          <h3 id="emp-invite-title">Invite team member</h3>
          <p className="muted">
            Send an academy invitation to an admin or recruiter. Existing academy accounts can also be added.
          </p>
          <ValidatedForm
            schema={orgMemberInviteSchema}
            defaultValues={{ email: '', role: 'recruiter' }}
            submitLabel="Send invitation"
            submit={async (values) => {
              await api(`/employer/organizations/${organization.id}/members`, {
                method: 'POST',
                body: values,
              });
            }}
          >
            {(form) => (
              <div className="form-grid">
                <label className="field">
                  <span>Email address</span>
                  <input {...form.register('email')} type="email" autoComplete="email" maxLength={254} />
                  <FieldError id="emp-invite-email-error" message={form.formState.errors.email?.message} />
                </label>
                <label className="field">
                  <span>Organisation role</span>
                  <select {...form.register('role')}>
                    <option value="recruiter">Recruiter</option>
                    <option value="admin">Admin</option>
                  </select>
                </label>
              </div>
            )}
          </ValidatedForm>
        </section>
      )}
      {!organization.members.length ? (
        <EmptyState title="Build your partnership team.">
          Invite people who will help review candidates and run the internship.
        </EmptyState>
      ) : (
        <div className="emp-member-list">
          {organization.members.map((member) => (
            <MemberRow
              key={`${member.userId}:${member.role}`}
              member={member}
              organizationId={organization.id}
              canManage={canManage}
              isOwner={isOwner}
              isCurrentUser={member.userId === userId}
              isOwnerMember={member.userId === organization.ownerUserId || member.role === 'owner'}
              requestConfirm={requestConfirm}
            />
          ))}
        </div>
      )}
      {isOwner && (
        <p className="small-note">Only the owner can change teammate roles. The owner cannot be removed.</p>
      )}
      {canManage && !isOwner && (
        <p className="small-note">
          Only the owner can change teammate roles. Admins can invite or remove non-owner members.
        </p>
      )}
    </>
  );
}

function MemberRow({
  member,
  organizationId,
  canManage,
  isOwner,
  isCurrentUser,
  isOwnerMember,
  requestConfirm,
}: {
  member: OrgMemberDto;
  organizationId: string;
  canManage: boolean;
  isOwner: boolean;
  isCurrentUser: boolean;
  isOwnerMember: boolean;
  requestConfirm: (action: ConfirmAction) => void;
}) {
  const queryClient = useQueryClient();
  const { toast, apiError } = useToast();
  const [role, setRole] = useState<OrgMemberDto['role']>(member.role);
  const changeRole = useMutation({
    mutationFn: (nextRole: OrgMemberDto['role']) =>
      api(`/employer/organizations/${organizationId}/members/${member.userId}`, {
        method: 'PATCH',
        body: orgMemberUpdateSchema.parse({ role: nextRole }),
      }),
    onSuccess: async () => {
      toast('Teammate role updated.', 'success');
      await queryClient.invalidateQueries({ queryKey: ['employer'] });
    },
    onError: (error) => {
      setRole(member.role);
      apiError(error);
    },
  });
  return (
    <div className="emp-member-row">
      <div className="emp-person">
        <Avatar name={member.name} size={40} />
        <div>
          <strong>
            {member.name}
            {isCurrentUser && <span className="emp-you">You</span>}
          </strong>
          <a href={`mailto:${encodeURIComponent(member.email)}`}>{member.email}</a>
        </div>
      </div>
      <div className="emp-member-role">
        {isOwner && !isOwnerMember ? (
          <label className="field">
            <span>Teammate role</span>
            <select
              value={role}
              disabled={changeRole.isPending}
              onChange={(event) => {
                const nextRole = orgMemberUpdateSchema.parse({ role: event.target.value }).role;
                setRole(nextRole);
                changeRole.mutate(nextRole);
              }}
              aria-label={`Role for ${member.name}`}
            >
              <option value="recruiter">Recruiter</option>
              <option value="admin">Admin</option>
            </select>
          </label>
        ) : (
          <Pill tone={member.role === 'owner' ? 'lime' : member.role === 'admin' ? 'cyan' : 'default'}>
            {roleLabel(member.role)}
          </Pill>
        )}
        <span className="small-note">Joined {date(member.createdAt)}</span>
      </div>
      {canManage && !isOwnerMember && !isCurrentUser && (
        <button
          type="button"
          className="button button-danger button-small"
          onClick={() =>
            requestConfirm({
              title: `Remove ${member.name}?`,
              description: 'They will no longer be able to access this organisation workspace.',
              label: 'Remove member',
              success: 'Organisation member removed.',
              action: () =>
                api(`/employer/organizations/${organizationId}/members/${member.userId}`, {
                  method: 'DELETE',
                }),
            })
          }
        >
          Remove
        </button>
      )}
      {isOwnerMember && <span className="small-note">Owner</span>}
    </div>
  );
}

/* ------------------------------ billing, placements and API keys ------------------------------ */

function BillingPanel({
  organization,
  canManage,
  emailVerified,
  requestConfirm,
}: {
  organization: OrganizationDetailDto;
  canManage: boolean;
  emailVerified: boolean;
  requestConfirm: (action: ConfirmAction) => void;
}) {
  return (
    <>
      <div className="emp-panel-heading">
        <div>
          <Eyebrow>Partnership operations</Eyebrow>
          <h2>Billing, placements and verification.</h2>
          <p className="muted">
            Academy-confirmed placements and invoices live here. Hiring and completion status are managed by
            the academy team.
          </p>
        </div>
      </div>
      <section className="settings-panel emp-panel" aria-labelledby="emp-invoices-title">
        <div className="settings-title">
          <div>
            <h3 id="emp-invoices-title">Invoices</h3>
            <p className="muted">Partnership billing from the academy team.</p>
          </div>
        </div>
        {!organization.invoices.length ? (
          <EmptyState title="No invoices yet.">
            Invoices for placements or sponsorship arrangements will appear here when issued by the academy.
          </EmptyState>
        ) : (
          <div className="table-wrap">
            <table>
              <caption className="sr-only">Organisation invoices</caption>
              <thead>
                <tr>
                  <th scope="col">Description</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Status</th>
                  <th scope="col">Dates</th>
                  <th scope="col">Invoice</th>
                </tr>
              </thead>
              <tbody>
                {organization.invoices.map((invoice) => (
                  <InvoiceRow key={invoice.id} invoice={invoice} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="settings-panel emp-panel" aria-labelledby="emp-placements-title">
        <div className="settings-title">
          <div>
            <h3 id="emp-placements-title">Placements</h3>
            <p className="muted">Read-only placement records confirmed by the academy.</p>
          </div>
        </div>
        {!organization.placements.length ? (
          <EmptyState title="No confirmed placements yet.">
            When the academy confirms an internship placement, its progress, mentor and completion credential
            will appear here.
          </EmptyState>
        ) : (
          <div className="table-wrap">
            <table>
              <caption className="sr-only">Organisation internship placements</caption>
              <thead>
                <tr>
                  <th scope="col">Role</th>
                  {organization.kind !== 'sponsor' && <th scope="col">Candidate</th>}
                  <th scope="col">Status</th>
                  <th scope="col">Dates</th>
                  <th scope="col">Hours & mentor</th>
                  <th scope="col">Placement fee</th>
                  <th scope="col">Certificate</th>
                </tr>
              </thead>
              <tbody>
                {organization.placements.map((placement) => (
                  <PlacementRow
                    key={placement.id}
                    placement={placement}
                    sponsor={organization.kind === 'sponsor'}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {canManage ? (
        <ApiKeysPanel
          organization={organization}
          emailVerified={emailVerified}
          requestConfirm={requestConfirm}
        />
      ) : (
        <section className="settings-panel emp-panel">
          <h3>API keys</h3>
          <p className="muted">API key management is available to organisation owners and admins.</p>
        </section>
      )}
    </>
  );
}

function InvoiceRow({ invoice }: { invoice: B2bInvoiceDto }) {
  const hostedUrl = invoice.hostedUrl ? safeLink(invoice.hostedUrl) : null;
  return (
    <tr>
      <td>
        <strong>{invoice.description}</strong>
        <small>Created {date(invoice.createdAt)}</small>
      </td>
      <td>
        <strong>{money(invoice.amountCents, invoice.currency)}</strong>
      </td>
      <td>
        <Pill tone={statusTone(invoice.status)}>{titleCase(invoice.status)}</Pill>
      </td>
      <td>
        <small>Due {date(invoice.dueDate)}</small>
        <small>Paid {date(invoice.paidAt)}</small>
      </td>
      <td>
        {hostedUrl ? (
          <a href={hostedUrl} target="_blank" rel="noopener noreferrer">
            View invoice ↗
          </a>
        ) : (
          '—'
        )}
      </td>
    </tr>
  );
}

function PlacementRow({ placement, sponsor }: { placement: PlacementDto; sponsor: boolean }) {
  return (
    <tr>
      <td>
        <strong>{placement.role.title}</strong>
        <small>Created {date(placement.createdAt)}</small>
      </td>
      {!sponsor && (
        <td>
          {placement.candidate ? (
            <>
              <strong>{placement.candidate.name}</strong>
              <small>
                <a href={`mailto:${encodeURIComponent(placement.candidate.email)}`}>
                  {placement.candidate.email}
                </a>
              </small>
            </>
          ) : (
            '—'
          )}
        </td>
      )}
      <td>
        <Pill tone={statusTone(placement.status)}>{titleCase(placement.status)}</Pill>
        {placement.completedAt && <small>Completed {date(placement.completedAt)}</small>}
      </td>
      <td>
        <small>
          {date(placement.startsOn)} — {date(placement.endsOn)}
        </small>
      </td>
      <td>
        <strong>{placement.hours ? `${placement.hours} hours` : '—'}</strong>
        <small>Mentor: {placement.mentorName || '—'}</small>
      </td>
      <td>
        <strong>{money(placement.feeCents)}</strong>
        <small>{placement.feePaid ? 'Fee paid' : 'Not marked paid'}</small>
      </td>
      <td>
        {placement.certificateSerial ? (
          <Link to={`/verify/${encodeURIComponent(placement.certificateSerial)}`}>Certificate issued ↗</Link>
        ) : (
          'Not issued'
        )}
      </td>
    </tr>
  );
}

function ApiKeysPanel({
  organization,
  emailVerified,
  requestConfirm,
}: {
  organization: OrganizationDetailDto;
  emailVerified: boolean;
  requestConfirm: (action: ConfirmAction) => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [revealed, setRevealed] = useState<{ key: string; id: string; prefix: string; name: string } | null>(
    null,
  );
  const keys = useQuery({
    queryKey: ['employer', 'api-keys', organization.id],
    queryFn: () => api<ApiKeyDto[]>(`/employer/organizations/${organization.id}/api-keys`),
    enabled: emailVerified,
  });
  const create = useMutation({
    mutationFn: (values: z.output<typeof apiKeyCreateSchema>) =>
      api<ApiKeyCreateResponse>(`/employer/organizations/${organization.id}/api-keys`, {
        method: 'POST',
        body: values,
      }),
    onSuccess: async (created, values) => {
      setRevealed({
        key: created.key,
        id: created.dto?.id ?? created.id ?? '',
        prefix: created.dto?.prefix ?? created.prefix ?? '',
        name: values.name,
      });
      toast('Verification API key created.', 'success');
      await queryClient.invalidateQueries({ queryKey: ['employer', 'api-keys', organization.id] });
    },
  });
  async function copyKey() {
    if (!revealed) return;
    try {
      await navigator.clipboard.writeText(revealed.key);
      toast('API key copied.', 'success');
    } catch {
      toast('Copy failed. Select the key and copy it manually.', 'error');
    }
  }
  return (
    <section className="settings-panel emp-panel" aria-labelledby="emp-api-title">
      <div className="settings-title">
        <div>
          <h3 id="emp-api-title">Credential verification API</h3>
          <p className="muted">Verify candidate credentials with POST /api/v1/verification/batch.</p>
        </div>
        <Icon name="lock" size={24} />
      </div>
      <p className="emp-api-copy">
        Use an owner or admin API key in the <code>Authorization: Bearer &lt;key&gt;</code> header. Up to 100
        serials can be checked per request. Approved partners can create keys for credential verification.
      </p>
      {!emailVerified && (
        <p className="notice">Verify your email address before creating or viewing API keys.</p>
      )}
      {revealed && (
        <div className="emp-secret-box" role="status">
          <div className="emp-card-top">
            <strong>Your new key: {revealed.name}</strong>
            <Pill tone="orange">Shown once</Pill>
          </div>
          <p>Store this key safely now. You will not be able to view it again.</p>
          <code className="emp-secret-value">{revealed.key}</code>
          <div className="emp-actions">
            <button
              type="button"
              className="button button-outline button-small"
              onClick={() => void copyKey()}
            >
              Copy key
            </button>
            <button
              type="button"
              className="button button-outline button-small"
              onClick={() => setRevealed(null)}
            >
              Hide key
            </button>
          </div>
          {revealed.prefix && <small>Key prefix: {revealed.prefix}</small>}
        </div>
      )}
      {organization.status !== 'approved' && (
        <p className="notice">
          Your organisation must be approved by the academy before a new API key can be created.
        </p>
      )}
      {emailVerified && organization.status === 'approved' && (
        <ValidatedForm
          schema={apiKeyCreateSchema}
          defaultValues={{ name: 'Verification key' }}
          submitLabel="Create API key"
          submit={async (values) => {
            await create.mutateAsync(values);
          }}
        >
          {(form) => (
            <label className="field">
              <span>Key name</span>
              <input
                {...form.register('name')}
                minLength={2}
                maxLength={60}
                placeholder="Recruitment verification"
              />
              <FieldError id="emp-api-name-error" message={form.formState.errors.name?.message} />
            </label>
          )}
        </ValidatedForm>
      )}
      {emailVerified &&
        (keys.isPending ? (
          <Loading label="Loading verification keys…" rows={2} />
        ) : keys.error ? (
          <QueryState error={keys.error} retry={() => void keys.refetch()} />
        ) : !keys.data?.length ? (
          <EmptyState title="No API keys created yet.">
            Create a verification key when you are ready to integrate candidate credential checks.
          </EmptyState>
        ) : (
          <div className="table-wrap emp-key-table">
            <table>
              <caption className="sr-only">Organisation verification API keys</caption>
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Prefix</th>
                  <th scope="col">Created</th>
                  <th scope="col">Last used</th>
                  <th scope="col">Status</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {keys.data.map((key) => (
                  <tr key={key.id}>
                    <td>
                      <strong>{key.name}</strong>
                    </td>
                    <td>
                      <code>{key.prefix}</code>
                    </td>
                    <td>
                      <small>{date(key.createdAt)}</small>
                    </td>
                    <td>
                      <small>{key.lastUsedAt ? relative(key.lastUsedAt) : 'Never'}</small>
                    </td>
                    <td>
                      <Pill tone={key.revokedAt ? 'orange' : 'lime'}>
                        {key.revokedAt ? 'Revoked' : 'Active'}
                      </Pill>
                    </td>
                    <td>
                      {key.revokedAt ? (
                        '—'
                      ) : (
                        <button
                          type="button"
                          className="button button-danger button-small"
                          onClick={() =>
                            requestConfirm({
                              title: `Revoke “${key.name}”?`,
                              description:
                                'This immediately disables the key. Any integration using it will stop working.',
                              label: 'Revoke key',
                              success: 'API key revoked.',
                              action: () =>
                                api(`/employer/organizations/${organization.id}/api-keys/${key.id}`, {
                                  method: 'DELETE',
                                }),
                              onSuccess: () => {
                                if (revealed?.id === key.id) setRevealed(null);
                              },
                            })
                          }
                        >
                          Revoke
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
    </section>
  );
}
