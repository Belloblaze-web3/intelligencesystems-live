import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  usdtOrderSchema,
  usdtSubmitSchema,
  type BillingStatusDto,
  type CohortDto,
  type EntitlementsDto,
  type LearningDto,
  type MyCohortDto,
  type CourseCredentialProgressDto,
  type CredentialProgressDto,
  type CredentialTrackDto,
  type ProgramSummaryDto,
  type UsdtOptionDto,
  type UsdtPaymentDto,
} from '@shared/api';
import {
  CREDENTIAL_TIERS,
  EXPERT_CERTIFICATE,
  INTERNSHIP_CREDENTIAL_PACK,
  PRO_FEATURES,
  FREE_FEATURES,
  PRO_PLANS,
  annualSavingPercent,
  formatNaira,
  formatUsdt,
  usdtCentsFor,
} from '@shared/pricing';
import { CERTIFICATE_KIND_LABELS } from '@shared/constants';
import { api } from '../api/client';
import { useSession, useToast } from '../contexts';
import { date, money } from '../lib/format';
import { BadgeArtwork } from '../components/BadgeArtwork';
import { CertificateArtwork, type CertificateArtKind } from '../components/CertificateArtwork';
import {
  EmptyState,
  Eyebrow,
  FieldError,
  Loading,
  Markdown,
  PageHeading,
  PageTitle,
  Pill,
  Progress,
  QueryState,
  ValidatedForm,
} from '../components/ui';

/* =====================================================================================
 * Certificate preview: the same classic design as the downloadable PDF (ivory paper, navy and
 * gold engraved borders, serif typography, foil seal, signatures and QR verification).
 * =================================================================================== */
const PREVIEW_ART: Record<string, CertificateArtKind> = {
  program: 'completion',
  completion: 'completion',
  associate: 'associate',
  expert: 'expert',
  internship: 'internship',
};

export function CertificatePreview({
  kind = 'program',
  title = 'Professional Certificate',
  name = 'Your name',
  className = '',
}: {
  kind?: 'program' | 'associate' | 'expert' | 'internship';
  title?: string;
  name?: string;
  serial?: string;
  className?: string;
}) {
  return (
    <figure className={`cert-art-frame ${className}`}>
      <CertificateArtwork kind={PREVIEW_ART[kind] ?? 'completion'} title={title} name={name} />
    </figure>
  );
}

/* =====================================================================================
 * Credential ladder
 * =================================================================================== */
export function CredentialTiers({ compact = false }: { compact?: boolean }) {
  return (
    <ol className="tier-ladder" aria-label="Credential levels">
      {CREDENTIAL_TIERS.map((tier, index) => (
        <li key={tier.code} className={`tier-step ${tier.code === 'expert' ? 'premium' : ''}`}>
          <span className="tier-badge" aria-hidden="true">
            {tier.code === 'badge'
              ? '01'
              : tier.code === 'completion'
                ? '02'
                : tier.code === 'associate'
                  ? '03'
                  : '04'}
          </span>
          <h3>{tier.title}</h3>
          {!compact && <p>{tier.blurb}</p>}
          <p className="tier-count">{tier.requirement}</p>
          <small>{tier.price}</small>
          {tier.code === 'expert' && !compact && (
            <Link className="text-link" to="/credentials#expert">
              Upgrade to expert <span aria-hidden="true">→</span>
            </Link>
          )}
          <span className="sr-only">
            Level {index + 1} of {CREDENTIAL_TIERS.length}
          </span>
        </li>
      ))}
    </ol>
  );
}

/* =====================================================================================
 * USDT payment panel
 * =================================================================================== */
export function UsdtPayPanel({
  option,
  programSlug,
  serial,
}: {
  option: Pick<UsdtOptionDto, 'kind' | 'title' | 'amountNgnKobo' | 'usdtCents'>;
  programSlug?: string;
  serial?: string;
}) {
  const { toast, apiError } = useToast();
  const queryClient = useQueryClient();
  const payments = useQuery({
    queryKey: ['usdt', 'mine'],
    queryFn: () => api<UsdtPaymentDto[]>('/me/usdt-payments'),
    refetchInterval: (query) =>
      (query.state.data ?? []).some((item) => item.status === 'submitted') ? 20_000 : false,
  });
  const open = useMemo(
    () =>
      (payments.data ?? []).find(
        (item) =>
          item.kind === option.kind &&
          (item.status === 'pending' || item.status === 'submitted') &&
          (option.kind === 'expert_certificate'
            ? item.title.startsWith(option.title.split(':')[0] ?? option.title)
            : true),
      ),
    [payments.data, option],
  );
  const [copied, setCopied] = useState(false);
  const create = useMutation({
    mutationFn: () =>
      api<UsdtPaymentDto>('/payments/usdt/orders', {
        method: 'POST',
        body:
          option.kind === 'expert_certificate'
            ? usdtOrderSchema.parse({ kind: 'expert_certificate', programSlug: programSlug ?? '' })
            : usdtOrderSchema.parse({ kind: 'internship_pack', serial: serial ?? '' }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['usdt', 'mine'] });
      toast('Payment request created. Send the exact amount below.', 'success');
    },
    onError: apiError,
  });
  const payment = open ?? null;
  const copy = async () => {
    if (!payment) return;
    try {
      await navigator.clipboard.writeText(payment.walletAddress);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      /* clipboard may be blocked; the address is still selectable */
    }
  };
  return (
    <div className="usdt-panel usdt-pay" aria-live="polite">
      <div className="plan-card-head">
        <div>
          <Eyebrow>Pay with USDT</Eyebrow>
          <h3 style={{ margin: '4px 0 0' }}>{option.title}</h3>
        </div>
        <Pill tone="lime">Network: {payment?.network ?? 'TRC20'}</Pill>
      </div>
      {payments.isPending ? (
        <Loading rows={2} />
      ) : !payment ? (
        <>
          <p className="muted">
            Pay {formatUsdt(option.usdtCents)} USDT ({formatNaira(option.amountNgnKobo)} at the current rate)
            to unlock this credential. Your payment is reviewed by the academy team before it is confirmed.
          </p>
          <button
            className="button button-primary"
            type="button"
            disabled={create.isPending || (option.kind === 'expert_certificate' ? !programSlug : !serial)}
            onClick={() => create.mutate()}
          >
            {create.isPending
              ? 'Preparing…'
              : `Create USDT payment request · ${formatUsdt(option.usdtCents)} USDT`}
          </button>
        </>
      ) : (
        <>
          <div className="usdt-amount">{formatUsdt(payment.usdtCents)} USDT</div>
          <p className="muted">
            Send exactly this amount on the <strong>{payment.network}</strong> network. Quoted at ₦
            {payment.rate.toLocaleString()} per USDT for {formatNaira(payment.amountNgnKobo)}.
          </p>
          <ol className="usdt-steps">
            <li>
              Open your wallet and choose the {payment.network} network (TRC20 = Tron, BEP20 = BNB Chain).
            </li>
            <li>
              Send <strong>{formatUsdt(payment.usdtCents)} USDT</strong> to the address below. Use the exact
              amount and network.
            </li>
            <li>Copy the 64-character transaction hash from your wallet and submit it below.</li>
            <li>
              The academy team checks the transaction on the block explorer and confirms it. Your credential
              is issued automatically.
            </li>
          </ol>
          <div className="usdt-address">
            <span>{payment.walletAddress}</span>
            <button className="button button-outline button-small" type="button" onClick={() => void copy()}>
              {copied ? 'Copied' : 'Copy address'}
            </button>
          </div>
          {payment.status === 'submitted' ? (
            <div className="notice" role="status">
              Transaction submitted. Waiting for confirmation by the academy team. This page refreshes
              automatically.
              {payment.txHash && (
                <>
                  {' '}
                  Hash: <code>{payment.txHash}</code>
                </>
              )}
            </div>
          ) : (
            <ValidatedForm
              schema={usdtSubmitSchema}
              defaultValues={{ txHash: '' }}
              submitLabel="Submit transaction hash"
              submit={async (values) => {
                await api(`/me/usdt-payments/${payment.id}/submit`, { method: 'POST', body: values });
                toast('Transaction hash submitted. We will confirm it shortly.', 'success');
                await queryClient.invalidateQueries({ queryKey: ['usdt', 'mine'] });
              }}
            >
              {(form) => (
                <label className="field">
                  <span>Transaction hash</span>
                  <input
                    {...form.register('txHash')}
                    placeholder="64 characters, from your wallet"
                    maxLength={64}
                    autoComplete="off"
                  />
                  <FieldError id="usdt-tx-error" message={form.formState.errors.txHash?.message} />
                </label>
              )}
            </ValidatedForm>
          )}
          {payment.status === 'rejected' && (
            <div className="form-alert" role="alert">
              This payment was rejected:{' '}
              {payment.note || 'check the amount and network, then create a new request.'}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* =====================================================================================
 * Pricing
 * =================================================================================== */
export function Pricing() {
  const session = useSession();
  const navigate = useNavigate();
  const { toast, apiError } = useToast();
  const [plan, setPlan] = useState<'pro_monthly' | 'pro_annual'>('pro_monthly');
  const status = useQuery({
    queryKey: ['billing', 'status'],
    queryFn: () => api<BillingStatusDto>('/billing/status'),
  });
  const programs = useQuery({
    queryKey: ['programs', 'home'],
    queryFn: () => api<{ items: ProgramSummaryDto[] }>('/programs'),
  });
  const checkout = useMutation({
    mutationFn: (code: 'pro_monthly' | 'pro_annual') =>
      api<{ url: string }>('/checkout', { method: 'POST', body: { kind: 'pro', plan: code } }),
    onSuccess: (result) => window.location.assign(result.url),
    onError: apiError,
  });
  const saving = annualSavingPercent();
  const programCount = programs.data?.items.length ?? 10;
  const paymentsEnabled = status.data?.paymentsEnabled ?? false;
  const startPro = () => {
    if (!session.user) {
      navigate('/login?next=/pricing');
      return;
    }
    if (!paymentsEnabled) {
      toast('Card payments are not switched on yet. Please check back soon.', 'info');
      return;
    }
    checkout.mutate(plan);
  };
  return (
    <div className="page-shell">
      <PageTitle>Pricing</PageTitle>
      <PageHeading
        eyebrow="Simple, fair pricing"
        title={
          <>
            Start free. <em>Upgrade when you're ready.</em>
          </>
        }
        description="Every lesson in every program is free. Pay only for what adds value: priority review and the AI coach with Pro, mentor-led cohorts, and premium credentials."
      />
      {status.data && !status.data.paymentsEnabled && (
        <div className="notice" role="status">
          Card payments are not enabled yet. Free learning and USDT credential upgrades are available; Pro and
          cohort checkout will appear when Stripe is configured.
        </div>
      )}
      <div className="price-grid">
        <section className="price-card" aria-labelledby="plan-free">
          <Eyebrow>Free forever</Eyebrow>
          <h3 id="plan-free">Learn</h3>
          <div className="price-tag">
            $0 <small>/ always</small>
          </div>
          <ul>
            {FREE_FEATURES.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <Link className="button button-primary" to={session.user ? '/programs' : '/register'}>
            {session.user ? 'Browse programs' : 'Start learning free'} <span aria-hidden="true">→</span>
          </Link>
        </section>
        <section className="price-card featured" aria-labelledby="plan-pro">
          <span className="ribbon">Most useful</span>
          <Eyebrow>For focused learners</Eyebrow>
          <h3 id="plan-pro">Pro</h3>
          <div className="price-tag">
            {money(PRO_PLANS[plan].amountCents)} <small>/ {PRO_PLANS[plan].interval}</small>
          </div>
          <div className="emp-credential-strip" role="group" aria-label="Billing period">
            <button
              type="button"
              className={`button button-small ${plan === 'pro_monthly' ? 'button-primary' : 'button-outline'}`}
              onClick={() => setPlan('pro_monthly')}
              aria-pressed={plan === 'pro_monthly'}
            >
              Monthly
            </button>
            <button
              type="button"
              className={`button button-small ${plan === 'pro_annual' ? 'button-primary' : 'button-outline'}`}
              onClick={() => setPlan('pro_annual')}
              aria-pressed={plan === 'pro_annual'}
            >
              Annual · save {saving}%
            </button>
          </div>
          <ul>
            {PRO_FEATURES.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <button
            className="button button-primary"
            type="button"
            disabled={checkout.isPending}
            onClick={startPro}
          >
            {checkout.isPending
              ? 'Opening checkout…'
              : session.user
                ? 'Upgrade to Pro'
                : 'Sign in to upgrade'}
          </button>
          {session.user && (
            <Link className="text-link" to="/pro">
              Manage my plan <span aria-hidden="true">→</span>
            </Link>
          )}
        </section>
        <section className="price-card gold" aria-labelledby="plan-expert">
          <Eyebrow>Premium credential</Eyebrow>
          <h3 id="plan-expert">Expert certificate</h3>
          <div className="price-tag">
            {money(EXPERT_CERTIFICATE.usdCents)}{' '}
            <small>or {formatNaira(EXPERT_CERTIFICATE.ngnKobo)} in USDT</small>
          </div>
          <ul>
            <li>Upgrade your free certificate of completion to the premium Expert Certificate</li>
            <li>Signed, publicly verifiable, with a permanent serial number</li>
            <li>Pay in USDT (TRC20/BEP20) or by card</li>
          </ul>
          <Link className="button button-outline" to="/credentials#expert">
            See how it works <span aria-hidden="true">→</span>
          </Link>
        </section>
      </div>

      <div className="price-grid" style={{ marginTop: 22 }}>
        <section className="price-card" aria-labelledby="plan-cohort">
          <Eyebrow>Mentor-led</Eyebrow>
          <h3 id="plan-cohort">Cohorts</h3>
          <div className="price-tag">
            {money(14900)} <small>/ 8-week cohort</small>
          </div>
          <ul>
            <li>Small groups with a mentor, weekly live sessions</li>
            <li>Half of each cohort's seats are reserved for sponsored scholarships</li>
            <li>Includes the full program and the certificate of completion</li>
          </ul>
          <Link className="button button-outline" to="/cohorts">
            See upcoming cohorts <span aria-hidden="true">→</span>
          </Link>
        </section>
        <section className="price-card" aria-labelledby="plan-intern">
          <Eyebrow>After you finish</Eyebrow>
          <h3 id="plan-intern">Internship credential pack</h3>
          <div className="price-tag">
            {formatNaira(INTERNSHIP_CREDENTIAL_PACK.ngnKobo)} <small>in USDT</small>
          </div>
          <ul>
            <li>Signed internship completion certificate</li>
            <li>Personalised letter of recommendation from your mentor</li>
            <li>
              Applying for an internship is always free. You only pay for the credential pack after completion
            </li>
          </ul>
          <Link
            className="button button-outline"
            to={session.user ? '/internships' : '/login?next=/internships'}
          >
            Explore internships <span aria-hidden="true">→</span>
          </Link>
        </section>
        <section className="price-card" aria-labelledby="plan-employer">
          <Eyebrow>Teams and sponsors</Eyebrow>
          <h3 id="plan-employer">Employers &amp; sponsors</h3>
          <div className="price-tag">
            $0 <small>to start, then from US$29 per role</small>
          </div>
          <ul>
            <li>Post internship roles reviewed by the academy</li>
            <li>Verified candidate credentials through the public registry or API</li>
            <li>Sponsors fund stipends and scholarships; impact reporting included</li>
          </ul>
          <Link className="button button-outline" to="/for-employers">
            Partner with us <span aria-hidden="true">→</span>
          </Link>
        </section>
      </div>
      <p className="price-note" style={{ marginTop: 24 }}>
        Prices are in US dollars unless stated otherwise. Card payments are processed by Stripe; USDT payments
        are confirmed manually by the academy team. Academy-issued credentials are training records, not
        accredited qualifications. {programCount} programs and every lesson are free. See the{' '}
        <Link to="/refunds">refund policy</Link>.
      </p>
    </div>
  );
}

/* =====================================================================================
 * Credentials (tier ladder + expert upgrade)
 * =================================================================================== */

/**
 * Credential tracker: every badge and certificate a course can award, shown on the credentials page
 * with its 100% completion progress. Certificates stay locked until the learner completes every
 * lesson, quiz, test and exam; the server re-checks completion before issuing anything.
 */

/**
 * Credential gallery: every badge and certificate every course can award, shown as its real
 * artwork so students can see exactly what they will earn. Tabs filter by credential type; each
 * card opens a full-size preview with requirements, progress and a "Claim certificate" action when
 * the learner has reached 100%. Nothing is issued until every lesson, quiz, test and exam is done —
 * the server re-checks completion before issuing anything.
 */
type GalleryGroup = 'all' | 'badge' | 'level' | 'associate' | 'completion' | 'expert';

const GALLERY_GROUPS: { key: GalleryGroup; label: string; match: (track: CredentialTrackDto) => boolean }[] =
  [
    { key: 'all', label: 'All credentials', match: () => true },
    { key: 'badge', label: 'Badges', match: (track) => track.kind === 'badge' },
    { key: 'level', label: 'Beginner certificates', match: (track) => track.kind === 'level' },
    { key: 'associate', label: 'Associate certificates', match: (track) => track.kind === 'associate' },
    { key: 'completion', label: 'Certificates of completion', match: (track) => track.kind === 'completion' },
    {
      key: 'expert',
      label: 'Expert certificates',
      match: (track) => track.kind === 'expert' || track.kind === 'expert-level',
    },
  ];

type GalleryItem = { track: CredentialTrackDto; course: CourseCredentialProgressDto };

function artKindFor(track: CredentialTrackDto): CertificateArtKind {
  switch (track.kind) {
    case 'level':
      return 'level';
    case 'associate':
      return 'associate';
    case 'expert-level':
      return 'expert-level';
    case 'expert':
      return 'expert';
    case 'completion':
      return 'completion';
    default:
      return 'level';
  }
}

function credentialTitle(track: CredentialTrackDto): string {
  return track.kind === 'badge' ? track.title.replace(/\s*badge$/i, '') : track.title;
}

function statusText(track: CredentialTrackDto, enrolled: boolean): string {
  if (track.earned) return track.earnedAt ? `Earned ${date(track.earnedAt)}` : 'Earned';
  if (track.actionable) return 'Ready to claim';
  if (!enrolled) return 'Enrol to start';
  if (track.percent > 0) return `${track.percent}% complete`;
  return 'Locked · not started';
}

function TrackArtwork({
  track,
  name,
  large = false,
}: {
  track: CredentialTrackDto;
  name: string;
  large?: boolean;
}) {
  if (track.kind === 'badge') {
    return (
      <BadgeArtwork
        type={track.level === 'expert' ? 'program' : track.level === 'intermediate' ? 'level' : 'module'}
        caption="Certified badge"
        earned={track.earned}
        label={`${credentialTitle(track)} certified badge${track.earned ? ', earned' : ', not yet earned'}`}
      />
    );
  }
  return (
    <CertificateArtwork
      kind={artKindFor(track)}
      level={track.level}
      title={track.title}
      name={name}
      serial={track.earned ? track.serial : null}
      issuedAt={track.earnedAt}
      label={`${track.label} for ${track.title}${track.earned ? `, serial ${track.serial}` : ', preview, not yet issued'}`}
      className={large ? 'is-large' : ''}
    />
  );
}

function CredentialModal({
  item,
  name,
  onClose,
  onClaim,
  claimPending,
}: {
  item: GalleryItem;
  name: string;
  onClose: () => void;
  onClaim: () => void;
  claimPending: boolean;
}) {
  const { track, course } = item;
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);
  const isCert = track.kind !== 'badge';
  return (
    <div className="cred-modal-backdrop" onClick={onClose} role="presentation">
      <div
        className="cred-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cred-modal-title"
        onClick={(event) => event.stopPropagation()}
      >
        <button
          ref={closeRef}
          type="button"
          className="cred-modal-close"
          onClick={onClose}
          aria-label="Close preview"
        >
          ×
        </button>
        <div className={`cred-modal-art ${track.earned ? 'is-earned' : 'is-locked'}`}>
          <div className="cred-modal-artwrap">
            <TrackArtwork track={track} name={name} large />
            {!track.earned && (
              <span className="cred-watermark" aria-hidden="true">
                {track.actionable ? 'Ready to claim' : 'Preview · not yet issued'}
              </span>
            )}
          </div>
        </div>
        <div className="cred-modal-body">
          <Eyebrow>{track.label}</Eyebrow>
          <h2 id="cred-modal-title">{credentialTitle(track)}</h2>
          <p className="muted">
            {[
              track.title !== credentialTitle(track) ? course.program.title : null,
              track.level ? `${track.level} level` : null,
            ]
              .filter(Boolean)
              .join(' · ') ||
              (track.kind === 'completion'
                ? 'Whole-course completion credential'
                : track.kind === 'expert'
                  ? 'Premium expert credential'
                  : 'Academy credential')}
          </p>
          <div className="cred-modal-status">
            <Pill tone={track.earned ? 'lime' : track.actionable ? 'expert' : 'default'}>
              {statusText(track, course.program.enrolled)}
            </Pill>
            {track.earned && track.serial && <span className="cred-modal-serial">{track.serial}</span>}
          </div>
          <dl className="cred-req">
            <div>
              <dt>Lessons</dt>
              <dd>
                {track.lessons.completed}/{track.lessons.total}
              </dd>
            </div>
            <div>
              <dt>Quizzes &amp; tests</dt>
              <dd>
                {track.quizzes.passed}/{track.quizzes.total}
              </dd>
            </div>
            <div>
              <dt>Exams</dt>
              <dd>
                {track.exams.passed}/{track.exams.total}
              </dd>
            </div>
          </dl>
          <div className="cred-track-progress">
            <Progress value={track.percent} />
            <span className="muted">{track.percent}%</span>
          </div>
          {!track.earned && (
            <p className="muted">
              {track.kind === 'expert'
                ? 'The Expert Certificate is unlocked after the free certificate of completion is issued.'
                : track.remaining.length
                  ? `Still to do: ${track.remaining.join(' · ')}.`
                  : 'All requirements are met.'}{' '}
              Every credential is issued only at 100% completion of the course, assessments, tests, quizzes
              and exams.
            </p>
          )}
          <div className="cred-modal-actions">
            {track.actionable && isCert && track.kind !== 'expert' && (
              <button
                type="button"
                className="button button-primary"
                disabled={claimPending}
                onClick={onClaim}
              >
                Claim certificate
              </button>
            )}
            {track.earned && track.serial && (
              <>
                <Link className="button button-outline" to={`/verify/${encodeURIComponent(track.serial)}`}>
                  Open public record
                </Link>
                <a
                  className="button button-outline"
                  href={`/api/v1/verify/${encodeURIComponent(track.serial)}/pdf`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Download PDF
                </a>
              </>
            )}
            {track.kind === 'expert' && !track.earned && (
              <Link className="text-link" to="#expert" onClick={onClose}>
                See upgrade options →
              </Link>
            )}
            <Link className="text-link" to={`/programs/${course.program.slug}`} onClick={onClose}>
              {course.program.enrolled ? 'Continue course' : 'View course'}
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

function CredentialGallery() {
  const session = useSession();
  const { toast, apiError } = useToast();
  const queryClient = useQueryClient();
  const catalog = useQuery({
    queryKey: ['credential-catalog'],
    queryFn: () => api<CredentialProgressDto>('/credential-catalog'),
  });
  const [group, setGroup] = useState<GalleryGroup>('all');
  const [programSlug, setProgramSlug] = useState('all');
  const [visible, setVisible] = useState(12);
  const [openItem, setOpenItem] = useState<GalleryItem | null>(null);
  const claim = useMutation({
    mutationFn: ({ slug, kind, levelId }: { slug: string; kind: 'level' | 'program'; levelId?: string }) =>
      api<{ certificate: { serial: string } }>(`/programs/${slug}/certificates`, {
        method: 'POST',
        body: { kind, ...(levelId ? { levelId } : {}) },
      }),
    onSuccess: (data) => {
      toast(`Certificate issued. Serial ${data.certificate.serial}.`, 'success');
      void queryClient.invalidateQueries({ queryKey: ['credential-catalog'] });
      void queryClient.invalidateQueries({ queryKey: ['credential-progress'] });
      void queryClient.invalidateQueries({ queryKey: ['learning'] });
    },
    onError: apiError,
  });
  const learnerName = session.user?.name ?? 'Your name';
  const courses = useMemo(() => catalog.data?.courses ?? [], [catalog.data]);
  const items = useMemo<GalleryItem[]>(
    () =>
      courses
        .filter((course) => programSlug === 'all' || course.program.slug === programSlug)
        .flatMap((course) => course.credentials.map((track) => ({ track, course }))),
    [courses, programSlug],
  );
  const counts = useMemo(() => {
    const result = {} as Record<GalleryGroup, { total: number; earned: number }>;
    for (const entry of GALLERY_GROUPS) {
      const matching = items.filter((item) => entry.match(item.track));
      result[entry.key] = {
        total: matching.length,
        earned: matching.filter((item) => item.track.earned).length,
      };
    }
    return result;
  }, [items]);
  const active = GALLERY_GROUPS.find((entry) => entry.key === group)!;
  const filtered = items.filter((item) => active.match(item.track));
  const shown = filtered.slice(0, visible);
  const close = useCallback(() => setOpenItem(null), []);

  if (catalog.isPending)
    return (
      <section className="content-section" style={{ marginTop: 40 }}>
        <Loading />
      </section>
    );
  if (catalog.error)
    return (
      <section className="content-section" style={{ marginTop: 40 }}>
        <QueryState error={catalog.error} retry={() => void catalog.refetch()} />
      </section>
    );
  if (!courses.length) return null;

  return (
    <section className="content-section" id="gallery" style={{ marginTop: 40 }}>
      <div className="section-heading">
        <div>
          <Eyebrow>Credential gallery</Eyebrow>
          <h2>Every badge and certificate — see exactly what you can earn.</h2>
        </div>
      </div>
      <p className="muted" style={{ maxWidth: 760 }}>
        These are the real badge and certificate designs. Choose a type below to see every one; select a card
        for the full-size certificate, its requirements and your progress. Credentials are issued only at 100%
        completion of the course, assessments, tests, quizzes and exams.
      </p>
      <div className="cred-gallery-toolbar">
        <div className="cred-gallery-tabs" role="tablist" aria-label="Credential types">
          {GALLERY_GROUPS.map((entry) => (
            <button
              key={entry.key}
              type="button"
              role="tab"
              id={`cred-tab-${entry.key}`}
              aria-selected={group === entry.key}
              aria-controls="cred-gallery-panel"
              className={`cred-gallery-tab ${group === entry.key ? 'is-active' : ''}`}
              onClick={() => {
                setGroup(entry.key);
                setVisible(12);
              }}
            >
              {entry.label}
              <span className="cred-gallery-count">
                {counts[entry.key].earned
                  ? `${counts[entry.key].earned}/${counts[entry.key].total}`
                  : counts[entry.key].total}
              </span>
            </button>
          ))}
        </div>
        <label className="cred-gallery-select">
          <span className="sr-only">Filter by course</span>
          <select
            value={programSlug}
            onChange={(event) => {
              setProgramSlug(event.target.value);
              setVisible(12);
            }}
          >
            <option value="all">All courses ({courses.length})</option>
            {courses.map((course) => (
              <option key={course.program.slug} value={course.program.slug}>
                {course.program.title}
                {course.program.enrolled ? ' (enrolled)' : ''}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div
        id="cred-gallery-panel"
        role="tabpanel"
        aria-labelledby={`cred-tab-${group}`}
        className="cred-gallery"
      >
        {shown.map((item) => {
          const { track, course } = item;
          const isBadge = track.kind === 'badge';
          return (
            <button
              type="button"
              key={`${course.program.slug}-${track.key}`}
              className={`cred-card ${isBadge ? 'is-badge' : 'is-cert'} ${track.earned ? 'is-earned' : track.actionable ? 'is-ready' : 'is-locked'}`}
              onClick={() => setOpenItem(item)}
            >
              <span className="cred-card-art">
                <TrackArtwork track={track} name={learnerName} />
                {!track.earned && !isBadge && (
                  <span className="cred-card-lock" aria-hidden="true">
                    Preview
                  </span>
                )}
              </span>
              <span className="cred-card-body">
                <span className="cred-card-kind">
                  {track.label}
                  {track.level ? ` · ${track.level}` : ''}
                </span>
                <strong className="cred-card-title">{credentialTitle(track)}</strong>
                <span className="cred-card-program">{course.program.title}</span>
                <span className="cred-card-foot">
                  <Pill tone={track.earned ? 'lime' : track.actionable ? 'expert' : 'default'}>
                    {statusText(track, course.program.enrolled)}
                  </Pill>
                  {!track.earned && track.percent > 0 && (
                    <span className="cred-card-pct">{track.percent}%</span>
                  )}
                </span>
                <span className="sr-only">Open full-size preview</span>
              </span>
            </button>
          );
        })}
      </div>
      {!filtered.length && <p className="muted">No {active.label.toLowerCase()} in this course.</p>}
      {filtered.length > visible && (
        <div style={{ marginTop: 18 }}>
          <button
            type="button"
            className="button button-outline"
            onClick={() => setVisible((count) => count + 12)}
          >
            Show more ({filtered.length - visible} remaining)
          </button>
        </div>
      )}
      {openItem && (
        <CredentialModal
          item={openItem}
          name={learnerName}
          onClose={close}
          claimPending={claim.isPending}
          onClaim={() => {
            const { track, course } = openItem;
            const levelId =
              track.key.startsWith('cert:') && track.key !== 'cert:program' ? track.key.slice(5) : undefined;
            claim.mutate(
              {
                slug: course.program.slug,
                kind: levelId ? 'level' : 'program',
                ...(levelId ? { levelId } : {}),
              },
              { onSuccess: close },
            );
          }}
        />
      )}
    </section>
  );
}

export function Credentials() {
  const session = useSession();
  const learning = useQuery({
    queryKey: ['learning'],
    queryFn: () => api<LearningDto>('/me/learning'),
    enabled: Boolean(session.user),
  });
  const usdt = useQuery({
    queryKey: ['usdt', 'config'],
    queryFn: () => api<import('@shared/api').UsdtConfigDto>('/payments/usdt/config'),
  });
  const expertOptions = (learning.data?.courses ?? [])
    .filter((course) => course.certificate && !course.expertCertificate)
    .map((course) => ({
      kind: 'expert_certificate' as const,
      title: `${course.program.title}: Expert Certificate`,
      amountNgnKobo: EXPERT_CERTIFICATE.ngnKobo,
      usdtCents: usdt.data ? usdtCentsFor(EXPERT_CERTIFICATE.ngnKobo, usdt.data.rate) : 0,
      programSlug: course.program.slug,
    }));
  const internCerts = (learning.data?.certificates ?? []).filter(
    (cert) => cert.kind === 'internship' && !cert.letterAvailable,
  );
  const allCerts = learning.data?.certificates ?? [];
  const badges = (learning.data?.badges ?? []).filter((badge) => badge.earnedAt);
  return (
    <div className="page-shell">
      <PageTitle>Credentials</PageTitle>
      <PageHeading
        eyebrow="Earn, verify, share"
        title={
          <>
            Your progress, <em>recognised.</em>
          </>
        }
        description="Badges, certificates of completion, associate certificates and the premium Expert Certificate. Every credential is signed and publicly verifiable by serial number."
        action={
          <Link className="button button-outline" to="/verify">
            Verify a credential <span aria-hidden="true">↗</span>
          </Link>
        }
      />
      <CredentialTiers />
      <section className="content-section" style={{ marginTop: 48 }}>
        <Eyebrow>What a credential looks like</Eyebrow>
        <h2>Signed, portable, verifiable.</h2>
        <div className="cohort-hero" style={{ marginTop: 22 }}>
          <CertificatePreview
            kind="program"
            title="Python Programming"
            name={session.user?.name ?? 'Your name'}
            serial="ISA-P-2026-7KQ3M8VZ1A"
          />
          <div>
            <Markdown
              content={
                'Each certificate carries a permanent serial number, a public verification page and a downloadable PDF. It is issued in an Open Badges 3.0-shaped JSON-LD format with an Ed25519 signature, so employers can confirm it is genuine without calling us.\n\n**How to earn each tier:** complete the lessons and assessments, then request the credential from your program page. The Expert Certificate is unlocked after the free certificate of completion is issued.'
              }
            />
            <p className="small-note">
              Academy credentials are training records. They are not accredited qualifications and do not
              replace a university degree or a professional licence. Validity is two years; renewal is
              reviewed by the academy.
            </p>
          </div>
        </div>
      </section>
      <section className="content-section" id="expert" style={{ marginTop: 40 }}>
        <div className="credential-panel" style={{ padding: 40 }}>
          <div>
            <Eyebrow>Premium · Expert certificate</Eyebrow>
            <h2>
              Show you can do it, <em>at expert level.</em>
            </h2>
            <p className="page-description">
              Once you earn the free certificate of completion, upgrade it to the Expert Certificate:{' '}
              {EXPERT_CERTIFICATE.blurb} {money(EXPERT_CERTIFICATE.usdCents)} by card or{' '}
              {formatNaira(EXPERT_CERTIFICATE.ngnKobo)} in USDT.
            </p>
            {!session.user ? (
              <Link className="button button-primary" to="/login?next=/credentials">
                Sign in to see your upgrade options <span aria-hidden="true">→</span>
              </Link>
            ) : learning.isPending ? (
              <Loading rows={2} />
            ) : expertOptions.length ? (
              <div className="offer-list">
                {expertOptions.map((option) => (
                  <UsdtPayPanel key={option.programSlug} option={option} programSlug={option.programSlug} />
                ))}
              </div>
            ) : allCerts.some((cert) => cert.kind === 'expert') ? (
              <EmptyState title="You already hold Expert Certificates." icon="✦">
                <p>Download them from your learning dashboard.</p>
              </EmptyState>
            ) : (
              <EmptyState title="Earn the free certificate of completion first." icon="◎">
                <p>
                  Finish a program's lessons and exams, then come back here to upgrade to the Expert
                  Certificate.
                </p>
                <Link className="button button-primary" to="/programs">
                  Continue learning
                </Link>
              </EmptyState>
            )}
          </div>
        </div>
      </section>
      {session.user && (
        <section className="content-section" style={{ marginTop: 40 }}>
          <div className="section-heading">
            <div>
              <Eyebrow>Internships</Eyebrow>
              <h2>Unlock your internship credential pack.</h2>
            </div>
          </div>
          {internCerts.length ? (
            <div className="offer-list">
              {internCerts.map((cert) => (
                <UsdtPayPanel
                  key={cert.serial}
                  option={{
                    kind: 'internship_pack',
                    title: cert.title,
                    amountNgnKobo: INTERNSHIP_CREDENTIAL_PACK.ngnKobo,
                    usdtCents: usdt.data
                      ? usdtCentsFor(INTERNSHIP_CREDENTIAL_PACK.ngnKobo, usdt.data.rate)
                      : 0,
                  }}
                  serial={cert.serial}
                />
              ))}
            </div>
          ) : (
            <p className="muted">
              When you complete an internship, your certificate and a mentor's letter of recommendation become
              available here. The pack is {formatNaira(INTERNSHIP_CREDENTIAL_PACK.ngnKobo)} in USDT.{' '}
              <Link to="/internships">Find a role →</Link>
            </p>
          )}
        </section>
      )}
      <CredentialGallery />
      {session.user && (
        <section className="content-section" style={{ marginTop: 40 }}>
          <div className="section-heading">
            <div>
              <Eyebrow>My credentials</Eyebrow>
              <h2>Everything you've earned.</h2>
            </div>
            <Link className="text-link" to="/dashboard">
              Open dashboard <span aria-hidden="true">→</span>
            </Link>
          </div>
          {learning.isPending ? (
            <Loading />
          ) : learning.error ? (
            <QueryState error={learning.error} retry={() => void learning.refetch()} />
          ) : (
            <>
              {badges.length > 0 && (
                <p className="muted">
                  You hold <strong>{badges.length}</strong> badge{badges.length === 1 ? '' : 's'}:{' '}
                  {badges
                    .slice(0, 6)
                    .map((badge) => badge.name)
                    .join(', ')}
                  {badges.length > 6 ? '…' : ''}
                </p>
              )}
              {allCerts.length ? (
                <div className="table-wrap" style={{ marginTop: 16 }}>
                  <table>
                    <caption className="sr-only">Your certificates</caption>
                    <thead>
                      <tr>
                        <th scope="col">Credential</th>
                        <th scope="col">Type</th>
                        <th scope="col">Issued</th>
                        <th scope="col">Verify</th>
                      </tr>
                    </thead>
                    <tbody>
                      {allCerts.map((cert) => (
                        <tr key={cert.serial}>
                          <td>{cert.title}</td>
                          <td>
                            <Pill tone={cert.kind === 'expert' ? 'expert' : 'default'}>
                              {CERTIFICATE_KIND_LABELS[cert.kind]}
                            </Pill>
                          </td>
                          <td>{date(cert.issuedAt)}</td>
                          <td>
                            <Link to={`/verify/${encodeURIComponent(cert.serial)}`}>Open</Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <EmptyState title="Your first credential is waiting." icon="☆">
                  <p>Start a program and complete your first assessment.</p>
                  <Link className="button button-primary" to="/programs">
                    Browse programs
                  </Link>
                </EmptyState>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}

/* =====================================================================================
 * Pro: billing and plan
 * =================================================================================== */
export function ProPage() {
  const { apiError } = useToast();
  const entitlements = useQuery({
    queryKey: ['me', 'entitlements'],
    queryFn: () => api<EntitlementsDto>('/me/entitlements'),
  });
  const billing = useQuery({
    queryKey: ['me', 'billing'],
    queryFn: () => api<import('@shared/api').BillingOverviewDto>('/me/billing'),
  });
  const status = useQuery({
    queryKey: ['billing', 'status'],
    queryFn: () => api<BillingStatusDto>('/billing/status'),
  });
  const portal = useMutation({
    mutationFn: () =>
      api<{ url: string }>('/me/billing/portal', { method: 'POST', body: { returnPath: '/pro' } }),
    onSuccess: (result) => window.location.assign(result.url),
    onError: apiError,
  });
  if (entitlements.isPending || billing.isPending)
    return (
      <div className="page-shell">
        <Loading />
      </div>
    );
  if (entitlements.error)
    return (
      <div className="page-shell">
        <QueryState error={entitlements.error} retry={() => void entitlements.refetch()} />
      </div>
    );
  const data = entitlements.data!;
  const overview = billing.data;
  return (
    <div className="page-shell">
      <PageTitle>Billing &amp; plan</PageTitle>
      <PageHeading
        eyebrow="Membership"
        title={
          <>
            {data.pro ? 'You are on ' : 'Your plan: '}
            <em>{data.pro ? 'Pro.' : 'Free.'}</em>
          </>
        }
        description="Manage your membership, see your coach quota and download receipts."
      />
      <div className="plan-card" style={{ marginBottom: 22 }}>
        <div className="plan-card-head">
          <div>
            <Eyebrow>Current plan</Eyebrow>
            <h2 style={{ margin: '6px 0' }}>{data.pro ? 'Pro' : 'Free'}</h2>
            <p className="muted">
              {data.pro
                ? `Capstone review target: ${data.capstoneReviewDays} business days · ${data.coachMessagesPerDay} coach messages a day`
                : `Standard capstone review (${data.capstoneReviewDays} business days) · ${data.coachMessagesPerDay} coach messages a day`}
              {data.currentPeriodEnd && <> · Renews {date(data.currentPeriodEnd)}</>}
              {data.cancelAtPeriodEnd && <> · Cancels at the end of the period</>}
            </p>
            <p className="muted" style={{ marginTop: 6 }}>
              AI coach used today: {data.coachMessagesUsedToday} of {data.coachMessagesPerDay}
              {status.data?.coachEnabled === false && ' · The AI coach is not switched on yet'}
            </p>
          </div>
          <div className="heading-action">
            {data.pro ? (
              <button
                className="button button-outline"
                type="button"
                disabled={portal.isPending || !status.data?.portalAvailable}
                onClick={() => portal.mutate()}
              >
                {portal.isPending ? 'Opening…' : 'Manage subscription'}
              </button>
            ) : (
              <Link className="button button-primary" to="/pricing">
                Compare plans <span aria-hidden="true">→</span>
              </Link>
            )}
          </div>
        </div>
        {!status.data?.paymentsEnabled && (
          <div className="notice" style={{ marginTop: 14 }} role="status">
            Card payments are not enabled yet. Billing management will appear after Stripe is configured.
          </div>
        )}
      </div>
      <section className="settings-panel">
        <h3>Billing history</h3>
        {overview && overview.orders.length ? (
          <div className="billing-list">
            {overview.orders.map((order) => (
              <div className="billing-row" key={order.id}>
                <div>
                  <h3>{order.description}</h3>
                  <p>
                    {date(order.createdAt)} · {order.kind === 'cohort' ? 'Cohort' : 'Program'} ·{' '}
                    <Pill>{order.status}</Pill>
                  </p>
                </div>
                <div>
                  <strong>{money(order.amountCents, order.currency)}</strong>
                  {order.refundedCents > 0 && (
                    <small className="muted"> · {money(order.refundedCents, order.currency)} refunded</small>
                  )}
                  {order.receiptUrl && (
                    <>
                      {' '}
                      ·{' '}
                      <a href={order.receiptUrl} target="_blank" rel="noopener noreferrer">
                        Receipt ↗
                      </a>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">
            No payments yet. Free programs, quizzes and credentials do not require a card.
          </p>
        )}
      </section>
      {overview?.subscription && (
        <p className="small-note" style={{ marginTop: 16 }}>
          Pro started {date(overview.subscription.createdAt)}. Cancelling keeps Pro until the end of the
          billing period.
        </p>
      )}
      <p className="small-note">
        Need a refund? See the <Link to="/refunds">refund policy</Link>. Questions? Contact{' '}
        <a href="mailto:internships@intelligencesystems.in">internships@intelligencesystems.in</a>.
      </p>
    </div>
  );
}

/* =====================================================================================
 * Cohorts
 * =================================================================================== */
export function Cohorts() {
  const session = useSession();
  const list = useQuery({ queryKey: ['cohorts'], queryFn: () => api<{ items: CohortDto[] }>('/cohorts') });
  const mine = useQuery({
    queryKey: ['me', 'cohorts'],
    queryFn: () => api<MyCohortDto[]>('/me/cohorts'),
    enabled: Boolean(session.user),
  });
  if (list.isPending)
    return (
      <div className="page-shell">
        <Loading />
      </div>
    );
  if (list.error)
    return (
      <div className="page-shell">
        <QueryState error={list.error} retry={() => void list.refetch()} />
      </div>
    );
  return (
    <div className="page-shell">
      <PageTitle>Cohorts</PageTitle>
      <PageHeading
        eyebrow="Learn together"
        title={
          <>
            Mentor-led <em>cohorts.</em>
          </>
        }
        description="Small groups, weekly live sessions and a mentor who reviews your work. Half of every cohort's seats are reserved for sponsored scholarships."
      />
      {session.user && mine.data && mine.data.length > 0 && (
        <section className="settings-panel" style={{ marginBottom: 26 }}>
          <h3>My cohorts</h3>
          {mine.data.map((entry) => (
            <p key={entry.cohort.id}>
              <Link to={`/cohorts/${entry.cohort.slug}`}>{entry.cohort.title}</Link> ·{' '}
              <Pill tone="lime">
                {entry.enrollment.source === 'purchase' ? 'Paid seat' : 'Scholarship / grant'}
              </Pill>{' '}
              · Starts {date(entry.cohort.startDate)}
            </p>
          ))}
        </section>
      )}
      {!list.data?.items.length ? (
        <EmptyState title="The next cohorts are being planned." icon="◎">
          <p>Follow your self-paced program now; new mentor-led cohorts will appear here.</p>
          <Link className="button button-primary" to="/programs">
            Continue learning
          </Link>
        </EmptyState>
      ) : (
        <div className="cohort-grid">
          {list.data.items.map((cohort) => (
            <article className="cohort-card" key={cohort.id}>
              <div className="cohort-cover">
                <img src="/images/cohort.webp" alt="" loading="lazy" />
                <Pill tone={cohort.status === 'enrolling' ? 'lime' : 'default'}>
                  {cohort.status === 'enrolling'
                    ? 'Enrolling'
                    : cohort.status === 'running'
                      ? 'In progress'
                      : 'Completed'}
                </Pill>
              </div>
              <div className="cohort-body">
                <p className="card-meta">{cohort.program.title}</p>
                <h2 style={{ fontSize: 22 }}>{cohort.title}</h2>
                <p className="muted" style={{ fontSize: 13.5 }}>
                  {cohort.mentorName ? `Mentor: ${cohort.mentorName}` : 'Mentor announced soon'}
                </p>
                <div className="cohort-meta">
                  <span>
                    {date(cohort.startDate)} – {date(cohort.endDate)}
                  </span>
                  <span>
                    {cohort.seats - cohort.seatsTaken} of {cohort.seats} seats left
                  </span>
                </div>
                <div className="cohort-seats" aria-hidden="true">
                  <span style={{ width: `${Math.min(100, (cohort.seatsTaken / cohort.seats) * 100)}%` }} />
                </div>
                <Link className="button button-primary" to={`/cohorts/${cohort.slug}`}>
                  View cohort <span aria-hidden="true">→</span>
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

export function CohortDetail() {
  const { slug = '' } = useParams();
  const session = useSession();
  const navigate = useNavigate();
  const { apiError } = useToast();
  const cohort = useQuery({
    queryKey: ['cohort', slug],
    queryFn: () => api<CohortDto>(`/cohorts/${encodeURIComponent(slug)}`),
  });
  const checkout = useMutation({
    mutationFn: () =>
      api<{ url: string }>(`/cohorts/${encodeURIComponent(slug)}/checkout`, { method: 'POST', body: {} }),
    onSuccess: (result) => window.location.assign(result.url),
    onError: apiError,
  });
  if (cohort.isPending)
    return (
      <div className="page-shell">
        <Loading />
      </div>
    );
  if (cohort.error)
    return (
      <div className="page-shell">
        <QueryState error={cohort.error} retry={() => void cohort.refetch()} />
      </div>
    );
  const data = cohort.data!;
  const seatsLeft = data.seats - data.seatsTaken;
  const enrolled = data.myEnrollment === 'active' || data.myEnrollment === 'completed';
  const start = () => {
    if (!session.user) return navigate(`/login?next=${encodeURIComponent(`/cohorts/${slug}`)}`);
    if (data.priceCents === 0) return;
    checkout.mutate();
  };
  return (
    <div className="page-shell">
      <PageTitle>{data.title}</PageTitle>
      <div className="breadcrumbs">
        <Link to="/cohorts">Cohorts</Link>
        <span aria-hidden="true">/</span>
        <span>{data.program.title}</span>
      </div>
      <section className="cohort-hero">
        <div>
          <Eyebrow>{data.program.title}</Eyebrow>
          <h1>{data.title}</h1>
          <p className="hero-lede">
            {data.mentorName ? `Mentored by ${data.mentorName}. ` : ''}
            {data.seats} learners, weekly live sessions and feedback on every project.
          </p>
          <div className="cohort-meta" style={{ margin: '18px 0' }}>
            <span>
              {date(data.startDate)} – {date(data.endDate)}
            </span>
            <span>
              {seatsLeft} of {data.seats} seats left
            </span>
            <span>{data.scholarshipSeatsLeft} scholarship seats available</span>
          </div>
          <Markdown content={data.descriptionMd} />
        </div>
        <aside className="cohort-side-card">
          <span className="price-tag">
            {data.priceCents === 0 ? 'Scholarship' : money(data.priceCents, data.currency)}
          </span>
          <p className="muted">
            {data.priceCents === 0
              ? 'This cohort is fully sponsored. Request a seat from the academy team.'
              : 'Includes the full self-paced program, live sessions, mentor review and the certificate of completion.'}
          </p>
          {enrolled ? (
            <div className="notice" role="status">
              You have a seat in this cohort.
            </div>
          ) : seatsLeft <= 0 ? (
            <p className="muted">This cohort is full. Scholarships are released when seats open.</p>
          ) : (
            <button
              className="button button-primary"
              type="button"
              disabled={checkout.isPending || data.priceCents === 0}
              onClick={start}
            >
              {checkout.isPending
                ? 'Opening checkout…'
                : session.user
                  ? data.priceCents === 0
                    ? 'Contact the team'
                    : 'Reserve my seat'
                  : 'Sign in to reserve'}
            </button>
          )}
          <p className="small-note">
            Spots are confirmed when payment is completed. Cancel up to 7 days before the start date for a
            refund; see the <Link to="/refunds">refund policy</Link>.
          </p>
          {data.priceCents === 0 && (
            <a className="text-link" href="mailto:internships@intelligencesystems.in">
              Apply for a scholarship <span aria-hidden="true">→</span>
            </a>
          )}
        </aside>
      </section>
    </div>
  );
}

/* =====================================================================================
 * Refund policy
 * =================================================================================== */
export function RefundPage() {
  const sections: [string, string][] = [
    [
      'Program purchases',
      'If you paid for a program and have not opened a lesson, request a full refund within 14 days of payment from your billing page or by email. Once a lesson has been completed, refunds are at the academy team\u2019s discretion.',
    ],
    [
      'Pro subscription',
      'You can cancel Pro at any time from Billing. Pro stays active until the end of the paid period. We do not provide pro-rated refunds for partial months, but you can request one within 7 days of a charge if you did not use the AI coach or priority review.',
    ],
    [
      'Mentor-led cohorts',
      'Cancel up to 7 days before the cohort start date for a full refund. After that, we offer credit towards a future cohort. Scholarship seats cannot be sold or transferred.',
    ],
    [
      'Expert certificates',
      'The Expert Certificate is issued immediately when payment is confirmed. Once it is issued it is non-refundable. If it is revoked because of an assessment error, the academy will refund the payment.',
    ],
    [
      'Internship credential pack',
      'The certificate and letter of recommendation are issued when the payment is confirmed. Because the pack is personalised and issued immediately, it is non-refundable after confirmation. If you send USDT and the transaction is not confirmed within 7 days, contact us with the transaction hash.',
    ],
    [
      'USDT payments',
      'USDT payments are confirmed manually after the academy team verifies the transaction hash and amount on the block explorer. Send the exact amount and the correct network (TRC20 or BEP20). Transactions sent on the wrong network or to the wrong amount may not be recoverable; contact us with the hash and we will investigate.',
    ],
    [
      'How to request a refund',
      'Email internships@intelligencesystems.in from the address on your account with the order reference. Approved refunds go back to the original payment method. Card refunds are processed by Stripe; USDT refunds are sent to the wallet address you provide.',
    ],
  ];
  return (
    <div className="page-shell narrow-shell">
      <PageTitle>Refund policy</PageTitle>
      <PageHeading
        eyebrow="Academy information"
        title="Refund policy"
        description="Fair, clear rules for paid programs, memberships and premium credentials."
      />
      <div className="legal-layout">
        <aside>
          <span aria-hidden="true">✦</span>
          <p>Effective 16 December 2026</p>
          <Link to="/pricing">See prices →</Link>
          <Link to="/terms">Terms of Service →</Link>
        </aside>
        <article className="legal-content">
          {sections.map(([title, text]) => (
            <section key={title}>
              <h2>{title}</h2>
              <p>{text}</p>
            </section>
          ))}
          <p>
            Questions? Contact{' '}
            <a href="mailto:internships@intelligencesystems.in">internships@intelligencesystems.in</a>.
          </p>
        </article>
      </div>
    </div>
  );
}
