import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  applySchema,
  checkoutSchema,
  type InternshipRoleDto,
  type IssuerDto,
  type ProgramDetailDto,
  type ProgramSummaryDto,
  type LearningDto,
  type VerificationDto,
} from '@shared/api';
import { CERTIFICATE_KIND_LABELS, PROGRAM_CATEGORIES, LEVEL_LABELS, type LevelKey } from '@shared/constants';
import { CertificatePreview, CredentialTiers } from './Monetization';
import { api } from '../api/client';
import { useSession, useToast } from '../contexts';
import { cover, credentialTierMeta, price, date, tierOf, titleCase } from '../lib/format';
import { formatNaira } from '@shared/selar';
import {
  CoverImage,
  EmptyState,
  Eyebrow,
  FeedbackForm,
  FieldError,
  Icon,
  Loading,
  Markdown,
  PageHeading,
  PageTitle,
  Pill,
  QueryState,
  ValidatedForm,
} from '../components/ui';

export function ProgramCard({ program, index = 0 }: { program: ProgramSummaryDto; index?: number }) {
  const image = cover(program);
  const tier = tierOf(program);
  return (
    <article
      className={`program-card cred-${program.credentialTier}`}
      style={{ '--accent': program.accent } as React.CSSProperties}
    >
      {/* Decorative duplicate of the title link below: hidden from assistive technology to avoid a repeated link. */}
      <Link className="program-cover" to={`/programs/${program.slug}`} aria-hidden="true" tabIndex={-1}>
        <CoverImage key={image?.src} src={image?.src} icon={program.icon} />
        <span className="program-number">0{index + 1}</span>
        <span className="cover-arrow" aria-hidden="true">
          ↗
        </span>
        <span className="cred-ribbon">
          <span className="cred-ribbon-icon" aria-hidden="true">
            {tier.icon}
          </span>
          {tier.label}
        </span>
      </Link>
      <div className="program-card-body">
        <div className="card-meta">
          <span>{program.category}</span>
          <span>{program.totals.lessons} lessons</span>
        </div>
        <h3>
          <Link to={`/programs/${program.slug}`}>{program.title}</Link>
        </h3>
        <p>{program.tagline || program.summary}</p>
        <div className="program-levels">
          {program.levels.map((level) => (
            <Pill key={level.id} tone={level.level}>
              {LEVEL_LABELS[level.level]}
            </Pill>
          ))}
        </div>
        <div className="program-footer">
          <span className="cred-cta">
            {program.estimatedHours ? `${program.estimatedHours} h · ` : ''}
            {program.selar ? 'Full course · unlock on Selar' : tier.cta}
          </span>
          <strong>{program.selar ? formatNaira(program.selar.priceKobo) : price(program)}</strong>
        </div>
      </div>
    </article>
  );
}
export function Home() {
  const session = useSession();
  const programs = useQuery({
    queryKey: ['programs', 'home'],
    queryFn: () => api<{ items: ProgramSummaryDto[] }>('/programs'),
  });
  const internships = useQuery({
    queryKey: ['internships'],
    queryFn: () => api<{ items: InternshipRoleDto[] }>('/internships'),
  });
  const items = programs.data?.items ?? [];
  const lessonCount = items.reduce((sum, program) => sum + program.totals.lessons, 0);
  const [faq, setFaq] = useState<number | null>(0);
  return (
    <>
      <PageTitle>Build useful intelligence.</PageTitle>
      <section className="hero">
        <div className="hero-copy">
          <Eyebrow>
            <span className="live-dot" /> Your next tech skill starts here
          </Eyebrow>
          <h1>
            Build <em>useful intelligence.</em>
            <br />
            One module at a time.
          </h1>
          <p className="hero-lede">
            Learn in-demand tech skills step by step — start free. From your first line of Python to a
            portfolio-ready AI project, find a welcoming path that meets you where you are.
          </p>
          <div className="hero-actions">
            <Link className="button button-primary" to={session.user ? '/dashboard' : '/register'}>
              Start learning free <Icon name="arrow" size={18} />
            </Link>
            <Link className="text-link" to="/programs">
              Browse all programs <span>→</span>
            </Link>
          </div>
          <div className="hero-proof">
            <div>
              <strong>{programs.isPending ? '—' : String(items.length).padStart(2, '0')}</strong>
              <span>career programs</span>
            </div>
            <div>
              <strong>{programs.isPending ? '—' : String(lessonCount).padStart(2, '0')}</strong>
              <span>practical lessons</span>
            </div>
            <div>
              <strong>3</strong>
              <span>levels to explore</span>
            </div>
          </div>
          <p className="hero-small">
            Explore lesson previews where available. No experience or card needed to get started.
          </p>
        </div>
        <div className="hero-visual">
          <img
            src="/images/hero-students-globe.webp"
            alt="A global learning community connected around an illuminated globe"
            fetchPriority="high"
          />
          <div className="visual-shade" />
          <div className="floating-card card-learning">
            <span className="float-icon">◎</span>
            <div>
              <small>YOUR LEARNING SYSTEM</small>
              <strong>Learn → Build → Verify</strong>
            </div>
          </div>
          <div className="floating-card card-credential">
            <span className="float-icon">✓</span>
            <div>
              <small>ACHIEVEMENT, CONNECTED</small>
              <strong>Skills you can prove</strong>
            </div>
          </div>
          <div className="visual-orbit orbit-a" />
          <div className="visual-orbit orbit-b" />
          <div className="visual-signal signal-ai">
            <span>AI</span>
            <small>systems</small>
          </div>
          <div className="visual-signal signal-data">
            <span>DATA</span>
            <small>decisions</small>
          </div>
          <span className="hero-available">
            <i aria-hidden="true" /> Learning for the builders of tomorrow
          </span>
        </div>
      </section>
      <section className="trust-strip" aria-label="Learning you can start with confidence">
        <span>
          <Icon name="compass" /> {programs.isPending ? '10' : items.length} career paths
        </span>
        <span>
          <Icon name="book" /> {programs.isPending ? '280' : lessonCount} practical lessons
        </span>
        <span>
          <Icon name="award" /> Free, academy-issued certificates
        </span>
        <span>
          <Icon name="clock" /> Learn at your own pace
        </span>
        <span>
          <Icon name="check" /> No card needed for free learning
        </span>
      </section>
      <section className="how-it-works section-shell">
        <div className="section-heading">
          <div>
            <Eyebrow>A clear way forward</Eyebrow>
            <h2>
              A simple path to <em>your next skill.</em>
            </h2>
          </div>
          <p className="muted">You don't need to have it all figured out. Begin with one step.</p>
        </div>
        <ol className="learning-steps">
          <li>
            <span className="step-icon">
              <Icon name="compass" size={25} />
            </span>
            <span className="step-number">01</span>
            <h3>Pick a path</h3>
            <p>Choose a subject that interests you. Explore the beginner lessons before you enrol.</p>
          </li>
          <li>
            <span className="step-icon">
              <Icon name="route" size={25} />
            </span>
            <span className="step-number">02</span>
            <h3>Learn step by step</h3>
            <p>Work through clear explanations, hands-on labs and useful practice at your own pace.</p>
          </li>
          <li>
            <span className="step-icon">
              <Icon name="award" size={25} />
            </span>
            <span className="step-number">03</span>
            <h3>Build your next chapter</h3>
            <p>Earn academy certificates, grow your badge collection and apply for internships.</p>
          </li>
        </ol>
      </section>
      <section className="home-programs section-shell">
        <div className="section-heading">
          <div>
            <Eyebrow>Start somewhere inspiring</Eyebrow>
            <h2>
              Find a path that <em>fits you.</em>
            </h2>
          </div>
          <Link className="text-link" to="/programs">
            View all programs <span>↗</span>
          </Link>
        </div>
        {programs.isPending ? (
          <Loading />
        ) : programs.error ? (
          <QueryState error={programs.error} retry={() => void programs.refetch()} />
        ) : !items.length ? (
          <EmptyState
            title="The first learning paths are being prepared."
            action={
              <Link className="button button-outline" to="/programs">
                Visit the catalog
              </Link>
            }
          >
            New systems are on the horizon. Explore again soon.
          </EmptyState>
        ) : (
          <div className="program-grid">
            {items.slice(0, 3).map((program, index) => (
              <ProgramCard key={program.id} program={program} index={index} />
            ))}
          </div>
        )}
      </section>
      <section className="ladder-section">
        <div className="section-shell ladder-inner">
          <div className="ladder-intro">
            <Eyebrow>A path, not a playlist</Eyebrow>
            <h2>
              Start where you are.
              <br />
              <em>Build as you grow.</em>
            </h2>
            <p>
              No experience? No problem. Start with the foundations, then grow into deeper projects. You can
              revisit any lesson as your confidence builds.
            </p>
            <Link to="/programs" className="text-link">
              Find your starting point <span>→</span>
            </Link>
          </div>
          <ol className="level-ladder">
            {(
              [
                [
                  'beginner',
                  '01',
                  'New to the subject',
                  'Beginner gives you a friendly foundation. Learn the basics, try simple examples and build your first useful thing.',
                ],
                [
                  'intermediate',
                  '02',
                  'Ready to go further',
                  'Intermediate connects the pieces. Turn your new skills into working projects with real-world constraints.',
                ],
                [
                  'expert',
                  '03',
                  'Ready to solve a challenge',
                  'Expert brings everything together. Design, evaluate and deliver a portfolio-ready solution.',
                ],
              ] as const
            ).map(([key, number, title, text]) => (
              <li key={key} className={key}>
                <span className="level-number">{number}</span>
                <div>
                  <small>{title}</small>
                  <h3>{LEVEL_LABELS[key]}</h3>
                  <p>{text}</p>
                </div>
                <span className="level-track" aria-hidden="true" />
              </li>
            ))}
          </ol>
        </div>
      </section>
      <section className="credential-section section-shell">
        <div className="credential-panel">
          <div>
            <Eyebrow>Built to be verifiable</Eyebrow>
            <h2>
              A skill worth learning.
              <br />
              <em>A credential worth sharing.</em>
            </h2>
            <p>
              Complete the curriculum, demonstrate your knowledge and unlock a credential with a permanent
              serial number, a public verification page and a downloadable PDF. Certificates are
              academy-issued, not accredited qualifications.
            </p>
            <Link className="button button-primary" to="/policies">
              How credentials work <span>↗</span>
            </Link>
          </div>
          <div className="credential-preview">
            <CertificatePreview
              kind="expert"
              title="Artificial Intelligence"
              name="Your name"
              serial="ISA-E-2026-EXAMPLE01"
            />
            <div className="credential-chip chip-top">
              <span aria-hidden="true">✓</span> Signed credentials
            </div>
            <div className="credential-chip chip-bottom">
              <span aria-hidden="true">↗</span> Verify any serial
            </div>
          </div>
        </div>
        <div className="credential-points">
          <div>
            <span aria-hidden="true">◎</span>
            <h3>Learn with clear outcomes</h3>
            <p>Objectives, practical labs and assessments guide every step.</p>
          </div>
          <div>
            <span aria-hidden="true">⌗</span>
            <h3>Verify, don't assume</h3>
            <p>
              <Link to="/verify">Check a credential</Link> by its serial number—no account needed.
            </p>
          </div>
          <div>
            <span aria-hidden="true">↗</span>
            <h3>Take your proof with you</h3>
            <p>Download your certificate, share its verification link and inspect issuer details.</p>
          </div>
        </div>
      </section>

      <section className="section-shell tiers-section">
        <div className="section-heading">
          <div>
            <Eyebrow>Four ways to be recognised</Eyebrow>
            <h2>
              Your progress, <em>credentialled.</em>
            </h2>
            <p className="page-description">
              Badges for milestones, certificates of completion for programs, associate certificates for level
              exams and the premium Expert Certificate for standout learners.
            </p>
          </div>
          <Link className="text-link" to="/credentials">
            Explore credentials <span aria-hidden="true">→</span>
          </Link>
        </div>
        <CredentialTiers />
      </section>
      <section className="internship-banner section-shell">
        <div>
          <Eyebrow>Step two: apply the work</Eyebrow>
          <h2>
            Ready to turn learning
            <br />
            into <em>real experience?</em>
          </h2>
          <p>
            Explore internship roles for builders. Bring your ideas, your curiosity and a little evidence of
            what you can do.
          </p>
          <Link className="button button-outline" to="/internships">
            View internship board <span>↗</span>
          </Link>
        </div>
        <div className="internship-visual" aria-hidden="true">
          <div className="internship-rings">
            <span>
              BUILD
              <br />→ SHIP
            </span>
          </div>
          <span className="internship-label label-a">
            TEAMWORK<small>shared systems</small>
          </span>
          <span className="internship-label label-b">
            CURIOSITY<small>new possibilities</small>
          </span>
          <span className="internship-label label-c">
            PORTFOLIO<small>real outcomes</small>
          </span>
          <p>
            {internships.data?.items.length ?? '—'}
            <small>OPEN ROLES ON THE BOARD</small>
          </p>
        </div>
      </section>
      <section className="faq-section section-shell">
        <div>
          <Eyebrow>Questions are welcome</Eyebrow>
          <h2>
            Good to know <em>before you begin.</em>
          </h2>
          <p>
            No silly questions. Just a few honest answers to help you take your first step with confidence.
          </p>
          <a className="text-link" href="mailto:internships@intelligencesystems.in">
            Still curious? Talk to us <span>↗</span>
          </a>
        </div>
        <div className="faq-list">
          {[
            [
              'Is learning really free?',
              'The curriculum is free to explore now, with free lesson previews and free-program enrolment. Creating an account and learning in a free program does not require a card.',
            ],
            [
              'What does a certificate mean?',
              'Certificates recognise academy learning outcomes and can be verified publicly. They are academy-issued, not externally accredited degrees or industry licences. Eligibility requirements are shown on the program page.',
            ],
            [
              'How much time will it take?',
              'Learn at your own pace. Program hours are guides, not deadlines; practice and assessments may add time. You can start with a short lesson and come back whenever suits you.',
            ],
            [
              'Do I need to finish everything?',
              'No. Start where you are and progress through the levels at your pace. Choose a beginner path to build foundations first, or review the prerequisites for a more advanced subject.',
            ],
          ].map(([question, answer], index) => (
            <div className={`faq-item ${faq === index ? 'open' : ''}`} key={question}>
              <button
                type="button"
                aria-expanded={faq === index}
                aria-controls={`faq-answer-${index}`}
                onClick={() => setFaq(faq === index ? null : index)}
              >
                <span>{question}</span>
                <span aria-hidden="true">{faq === index ? '−' : '+'}</span>
              </button>
              {faq === index && <p id={`faq-answer-${index}`}>{answer}</p>}
            </div>
          ))}
        </div>
      </section>
      <section className="home-final section-shell">
        <div>
          <span className="final-star" aria-hidden="true">
            ✦
          </span>
          <h2>
            Your next chapter
            <br />
            starts <em>here.</em>
          </h2>
          <p>One small step. A world of possibilities. Your learning journey is ready when you are.</p>
          <Link className="button button-primary" to={session.user ? '/programs' : '/register'}>
            Start learning free <Icon name="arrow" size={18} />
          </Link>
        </div>
      </section>
    </>
  );
}
export function Catalog() {
  const [params, setParams] = useSearchParams();
  const category = params.get('category') ?? '';
  const q = params.get('q') ?? '';
  const level = params.get('level') ?? '';
  const tier = params.get('tier') ?? '';
  const query = useQuery({
    queryKey: ['programs', { category, q, level }],
    queryFn: () =>
      api<{ items: ProgramSummaryDto[] }>(
        `/programs?${new URLSearchParams({ ...(category && { category }), ...(q && { q }), ...(level && { level }) })}`,
      ),
  });
  const change = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next);
  };
  return (
    <div className="page-shell">
      <PageHeading
        eyebrow="The curriculum"
        title={
          <>
            Find your <em>next tech skill.</em>
          </>
        }
        description="Explore practical paths in AI, data, coding and more. Learn a new skill one step at a time — at your own pace."
      />
      <div className="catalog-helper">
        <Icon name="compass" />
        <p>
          <strong>Not sure where to start?</strong> Begin with any Beginner level. You can explore lesson
          previews before enrolling.
        </p>
      </div>
      <div className="catalog-toolbar">
        <label className="search-field">
          <span className="sr-only">Search learning programs</span>
          <span aria-hidden="true">⌕</span>
          <input
            type="search"
            placeholder="Search programs, skills or ideas"
            value={q}
            onChange={(event) => change('q', event.target.value)}
          />
        </label>
        <label className="select-field">
          <span>Category</span>
          <select value={category} onChange={(event) => change('category', event.target.value)}>
            <option value="">All categories</option>
            {PROGRAM_CATEGORIES.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
        <label className="select-field">
          <span>Level</span>
          <select value={level} onChange={(event) => change('level', event.target.value)}>
            <option value="">All levels</option>
            {Object.entries(LEVEL_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="catalog-summary">
        <p>
          <strong>{query.data?.items.length ?? '—'}</strong> learning paths available
        </p>
        {(category || q || level || tier) && (
          <button type="button" className="text-button" onClick={() => setParams({})}>
            Clear filters ×
          </button>
        )}
      </div>
      <div className="cred-filter" role="group" aria-label="Filter by credential">
        <button
          type="button"
          className={`cred-chip cred-chip-all ${tier ? '' : 'is-active'}`}
          aria-pressed={!tier}
          onClick={() => change('tier', '')}
        >
          All credentials
        </button>
        {Object.entries(credentialTierMeta).map(([key, meta]) => (
          <button
            type="button"
            key={key}
            className={`cred-chip cred-chip-${key} ${tier === key ? 'is-active' : ''}`}
            aria-pressed={tier === key}
            onClick={() => change('tier', key)}
          >
            <span className="cred-chip-icon" aria-hidden="true">
              {meta.icon}
            </span>
            {meta.label}
          </button>
        ))}
      </div>
      {tier && credentialTierMeta[tier as keyof typeof credentialTierMeta] && (
        <p className="cred-filter-note">
          {credentialTierMeta[tier as keyof typeof credentialTierMeta].blurb}
        </p>
      )}
      {query.isPending ? (
        <Loading />
      ) : query.error ? (
        <QueryState error={query.error} retry={() => void query.refetch()} />
      ) : !query.data?.items.length ? (
        <EmptyState
          title="No matching programs — yet."
          action={
            <button className="button button-outline" type="button" onClick={() => setParams({})}>
              Clear filters
            </button>
          }
        >
          Try a broader search, such as Python, AI or web development, or browse all levels to discover your
          next skill.
        </EmptyState>
      ) : (
        <div className="program-grid">
          {query.data.items
            .filter((program) => !tier || program.credentialTier === tier)
            .map((program, index) => (
              <ProgramCard key={program.id} program={program} index={index} />
            ))}
        </div>
      )}
      <div className="catalog-bottom-note">
        <span aria-hidden="true">✦</span>
        <p>
          A path for wherever you are today. Start with the foundations, explore a practical lab, and grow at
          a pace that works for you. Certificates are academy-issued, not accredited qualifications.
        </p>
        <Link to="/verify" className="text-link">
          Explore credentials ↗
        </Link>
      </div>
    </div>
  );
}
export function ProgramDetail() {
  const { slug = '' } = useParams();
  const [params] = useSearchParams();
  const queryClient = useQueryClient();
  const { toast, apiError } = useToast();
  const session = useSession();
  const query = useQuery({
    queryKey: ['program', slug],
    queryFn: () => api<ProgramDetailDto>(`/programs/${encodeURIComponent(slug)}`),
  });
  const enroll = useMutation({
    mutationFn: () => api('/programs/' + encodeURIComponent(slug) + '/enroll', { method: 'POST' }),
    onSuccess: async () => {
      toast('You are enrolled. Your learning path starts here.', 'success');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['program', slug] }),
        queryClient.invalidateQueries({ queryKey: ['learning'] }),
      ]);
    },
    onError: apiError,
  });
  const checkout = useMutation({
    mutationFn: () =>
      api<{ url: string }>('/checkout', {
        method: 'POST',
        body: checkoutSchema.parse({ programSlug: slug }),
      }),
    onSuccess: (result) => {
      window.location.assign(result.url);
    },
    onError: apiError,
  });
  const [openLevel, setOpenLevel] = useState<LevelKey | null>('beginner');
  if (query.isPending)
    return (
      <div className="page-shell">
        <Loading label="Loading the learning path…" rows={6} />
      </div>
    );
  if (query.error)
    return (
      <div className="page-shell">
        <QueryState error={query.error} retry={() => void query.refetch()} />
      </div>
    );
  const program = query.data;
  if (!program) return null;
  const allLessons = program.levels.flatMap((level) =>
    level.modules.flatMap((module) =>
      module.lessons.map((lesson) => ({ slug: lesson.slug, id: lesson.id, isPreview: lesson.isPreview })),
    ),
  );
  const first = allLessons[0];
  const firstPreview = allLessons.find((lesson) => lesson.isPreview);
  const outcomes = [
    ...new Set([
      ...program.levels.flatMap((level) => level.outcomes.map((outcome) => outcome.text)),
      ...program.levels.flatMap((level) =>
        level.modules.flatMap((module) => module.objectives.map((objective) => objective.text)),
      ),
    ]),
  ].slice(0, 6);
  const enrolled = program.enrollment && program.enrollment.status !== 'revoked';
  const canEnroll = !program.enrollment || program.enrollment.status === 'revoked';
  const destination = first ? `/programs/${slug}/lessons/${first.slug}` : null;
  const startEnrollment = () => {
    if (!session.user?.emailVerified) {
      toast('Verify your email address in your dashboard first.', 'info');
      return;
    }
    if (program.priceCents > 0) checkout.mutate();
    else enroll.mutate();
  };
  const selar = program.selar;
  const selarCta = selar ? (
    <div className="selar-card-actions">
      {selar.selarUrl ? (
        <a className="button button-primary" href={selar.selarUrl} target="_blank" rel="noopener noreferrer">
          Buy on Selar · {formatNaira(selar.priceKobo)} <span aria-hidden="true">↗</span>
        </a>
      ) : null}
      <Link className="button button-outline" to={`/unlock?product=${encodeURIComponent(selar.productSlug)}`}>
        Already bought? Unlock access
      </Link>
    </div>
  ) : null;
  const cta =
    enrolled && destination ? (
      <Link className="button button-primary" to={destination}>
        Continue learning <span>↗</span>
      </Link>
    ) : !session.user ? (
      <Link className="button button-primary" to={`/login?next=${encodeURIComponent(location.pathname)}`}>
        Sign in to start <span>→</span>
      </Link>
    ) : selarCta ? (
      selarCta
    ) : (
      <button
        type="button"
        className="button button-primary"
        disabled={enroll.isPending || checkout.isPending || (!program.priceCents ? false : !canEnroll)}
        onClick={startEnrollment}
      >
        {enroll.isPending || checkout.isPending
          ? 'Opening your path…'
          : canEnroll
            ? program.priceCents
              ? `Purchase access · ${price(program)}`
              : 'Start learning'
            : 'Resume your path'}{' '}
        <span aria-hidden="true">→</span>
      </button>
    );
  return (
    <div className="page-shell">
      <div className="breadcrumbs">
        <Link to={selar ? '/store' : '/programs'}>{selar ? 'Academy store' : 'Curriculum'}</Link>
        <span aria-hidden="true">/</span>
        <span>{program.category}</span>
      </div>
      <section className="program-detail-hero" style={{ '--accent': program.accent } as React.CSSProperties}>
        <div className="program-detail-copy">
          <div className="card-meta">
            <span>{program.category}</span>
            <span className={`cred-pill cred-${program.credentialTier}`}>
              <span aria-hidden="true">{tierOf(program).icon}</span> {tierOf(program).label}
            </span>
            {selar ? (
              <Pill tone="cyan">On Selar · {formatNaira(selar.priceKobo)}</Pill>
            ) : (
              <Pill tone="lime">{program.priceCents === 0 ? 'Free' : 'Paid access'}</Pill>
            )}
            {program.status !== 'published' && <Pill tone="orange">{titleCase(program.status)}</Pill>}
          </div>
          <h1>{program.title}</h1>
          <p className={`cred-note cred-note-${program.credentialTier}`}>
            <strong>{tierOf(program).cta}.</strong> {tierOf(program).blurb}
          </p>
          <p className="hero-lede">{program.tagline || program.summary}</p>
          <div className="program-levels program-header-levels">
            {program.levels.map((level) => (
              <Pill key={level.id} tone={level.level}>
                {LEVEL_LABELS[level.level]}
              </Pill>
            ))}
          </div>
          <div className="detail-stats">
            <span>
              <strong>{program.levels.length}</strong> levels
            </span>
            <span>
              <strong>{program.totals.modules}</strong> modules
            </span>
            <span>
              <strong>{program.totals.lessons}</strong> lessons
            </span>
            {program.estimatedHours && (
              <span>
                <strong>{program.estimatedHours}</strong> learning hours
              </span>
            )}
          </div>
          <div className="enrol-actions hero-cta-actions">
            {cta}
            {!session.user && (
              <Link className="text-link" to="/register">
                Create free account <span>→</span>
              </Link>
            )}
            {session.user && canEnroll && program.priceCents === 0 && !selar && (
              <button
                type="button"
                className="button button-outline button-small"
                disabled={enroll.isPending}
                onClick={startEnrollment}
              >
                {enroll.isPending ? 'Opening your path…' : 'Enrol for free'}
              </button>
            )}
          </div>
          {firstPreview && (
            <Link
              className="text-link lesson-preview-link"
              to={`/programs/${slug}/lessons/${firstPreview.slug}`}
            >
              <Icon name="play" size={18} /> Preview a lesson <span>→</span>
            </Link>
          )}
          <p className="hero-small">
            {enrolled
              ? 'Welcome back. Your progress is saved and your next lesson is waiting.'
              : selar
                ? 'This program is sold through Selar. Buy it on Selar, then unlock it here with the e-mail you used.'
                : 'Start where you are. Explore available previews or sign in to begin. No card needed for free learning.'}
          </p>
          <p className="credential-note">
            {selar ? formatNaira(selar.priceKobo) : program.priceCents === 0 ? 'Free' : price(program)} ·
            Academy-issued certificate
          </p>
          {enrolled && session.user && <ProgramExpertCta slug={slug} />}
          {firstPreview && !session.user && (
            <p className="small-note">
              Prefer to look first? You can also{' '}
              <Link to={`/login?next=${encodeURIComponent(location.pathname)}`}>sign in</Link> to an existing
              account.
            </p>
          )}
          {params.get('checkout') === 'success' && (
            <div className="notice" role="status">
              Payment returned. Your enrolment may take a moment to appear after confirmation.
            </div>
          )}
          {params.get('checkout') === 'cancelled' && (
            <div className="notice" role="status">
              Checkout cancelled. Your learning path is still waiting.
            </div>
          )}
        </div>
        <div className="program-detail-art">
          <CoverImage
            key={cover(program)?.src}
            src={cover(program)?.src}
            alt={`${program.title} learning path illustration`}
            icon={program.icon}
            fallbackText="A new skill. A clear next step."
          />
          <div>
            <small>LEARN AT YOUR OWN PACE</small>
            <strong>Learn. Practice. Grow.</strong>
          </div>
        </div>
      </section>
      <div className="program-detail-grid">
        <div>
          <section className="content-section">
            <Eyebrow>What you'll learn</Eyebrow>
            <h2>
              Build skills that <em>move with you.</em>
            </h2>
            <Markdown content={program.descriptionMd} />
            <div className="standard-list">
              {program.standards.map((standard) => (
                <span key={standard.name}>{standard.name}</span>
              ))}
            </div>
            {!!program.prerequisites.length && (
              <div className="prerequisites">
                <h3>Who it's for</h3>
                <p>Useful background to bring to this path:</p>
                <ul>
                  {program.prerequisites.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
            {!program.prerequisites.length && (
              <div className="prerequisites">
                <h3>Who it's for</h3>
                <p>
                  No formal prerequisites listed. This path is open to curious learners ready to start with
                  the foundations.
                </p>
              </div>
            )}
          </section>
          <section className="content-section program-outcomes">
            <Eyebrow>Your learning outcomes</Eyebrow>
            <h2>Here's what you can work towards.</h2>
            {outcomes.length ? (
              <ul className="learning-outcome-list">
                {outcomes.map((outcome) => (
                  <li key={outcome}>
                    <span aria-hidden="true">✓</span>
                    {outcome}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">
                Each module introduces clear objectives and practical steps to help you make progress.
              </p>
            )}
            <p className="small-note">
              Certificate eligibility is checked against lesson completion and any required assessments.
              Credentials are academy-issued, not accredited qualifications.
            </p>
          </section>
          <section className="content-section curriculum-section">
            <div className="section-heading">
              <h2>The curriculum</h2>
              <span className="muted">{allLessons.length} lessons</span>
            </div>
            {program.levels.map((level) => (
              <div className={`curriculum-level ${openLevel === level.level ? 'open' : ''}`} key={level.id}>
                <button
                  type="button"
                  className="level-toggle"
                  aria-expanded={openLevel === level.level}
                  onClick={() => setOpenLevel(openLevel === level.level ? null : level.level)}
                >
                  <span className={`level-dot ${level.level}`} aria-hidden="true">
                    {program.levels.findIndex((item) => item.id === level.id) + 1}
                  </span>
                  <div>
                    <small>{LEVEL_LABELS[level.level]}</small>
                    <h3>{level.title}</h3>
                    <p>{level.summary}</p>
                  </div>
                  <span className="level-meta">
                    {level.modules.length} modules
                    <span aria-hidden="true">{openLevel === level.level ? '−' : '+'}</span>
                  </span>
                </button>
                {openLevel === level.level && (
                  <div className="module-list">
                    {!!level.outcomes.length && (
                      <ul className="outcomes">
                        {level.outcomes.map((outcome) => (
                          <li key={outcome.text}>{outcome.text}</li>
                        ))}
                      </ul>
                    )}
                    {level.modules.map((module, index) => (
                      <div className="public-module" key={module.id}>
                        <div className="module-heading">
                          <span className="module-number">{String(index + 1).padStart(2, '0')}</span>
                          <div>
                            <h4>{module.title}</h4>
                            <p>{module.summary}</p>
                          </div>
                          <small>{module.lessons.length} lessons</small>
                        </div>
                        {module.lessons.map((lesson) => (
                          <Link key={lesson.id} to={`/programs/${slug}/lessons/${lesson.slug}`}>
                            <span className="lesson-kind-icon" aria-hidden="true">
                              {lesson.kind === 'project' ? '↗' : lesson.kind === 'assessment' ? '◎' : '›'}
                            </span>
                            <span>
                              <strong>{lesson.title}</strong>
                              <small>
                                {lesson.durationMin} min · {titleCase(lesson.kind)}{' '}
                                {lesson.isPreview ? ' · Free preview' : ''}
                              </small>
                            </span>
                            <span className="lesson-access">
                              {lesson.isPreview || enrolled ? 'Open lesson' : 'Enrol to open'}{' '}
                              <span aria-hidden="true">→</span>
                            </span>
                          </Link>
                        ))}
                        {module.lessons.length === 0 && (
                          <p className="muted small-note">Lessons are being prepared for this module.</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </section>
        </div>
        <aside className="detail-sidebar">
          <div className="side-card">
            <Eyebrow>Your starting point</Eyebrow>
            <h3>
              One step at a time.
              <br />A skill you can use.
            </h3>
            <ul className="check-list">
              <li>Three connected learning levels</li>
              <li>Practical labs and portfolio work</li>
              <li>Saved progress and learning dashboard</li>
              <li>Publicly verifiable credentials</li>
            </ul>
            {cta}
            <Link to="/policies" className="text-link">
              Credential requirements <span>→</span>
            </Link>
          </div>
          <div className="side-card side-card-compact">
            <span className="side-icon" aria-hidden="true">
              ⌁
            </span>
            <h3>
              Made for the way
              <br />
              you learn.
            </h3>
            <p>Self-paced learning with objectives, guided practice and assessments you can understand.</p>
            <Link className="text-link" to="/accessibility">
              Our accessibility commitment <span>→</span>
            </Link>
          </div>
        </aside>
      </div>
      {enrolled && (
        <section className="feedback-section">
          <div>
            <Eyebrow>Help shape the next system</Eyebrow>
            <h2>
              How is your <em>learning going?</em>
            </h2>
            <p>Your feedback helps us refine the curriculum and make each module more useful.</p>
          </div>
          <FeedbackForm slug={slug} />
        </section>
      )}
    </div>
  );
}

function ProgramExpertCta({ slug }: { slug: string }) {
  const learning = useQuery({ queryKey: ['learning'], queryFn: () => api<LearningDto>('/me/learning') });
  const course = learning.data?.courses.find((entry) => entry.program.slug === slug);
  if (!course) return null;
  if (course.expertCertificate) {
    return (
      <p className="small-note">
        <Pill tone="expert">Expert certificate earned</Pill>{' '}
        <Link to="/dashboard?tab=credentials">Download it from your dashboard →</Link>
      </p>
    );
  }
  if (course.certificate) {
    return (
      <p className="small-note">
        You have the certificate of completion.{' '}
        <Link to="/credentials#expert">Upgrade to the Expert Certificate →</Link>
      </p>
    );
  }
  return (
    <p className="small-note">
      Earn the certificate of completion to unlock the Expert Certificate.{' '}
      <Link to="/credentials">Learn about credentials →</Link>
    </p>
  );
}

export function Internships() {
  const query = useQuery({
    queryKey: ['internships'],
    queryFn: () => api<{ items: InternshipRoleDto[] }>('/internships'),
  });
  const [selected, setSelected] = useState<InternshipRoleDto | null>(null);
  return (
    <div className="page-shell">
      <PageHeading
        eyebrow="Step two: apply the work"
        title={
          <>
            Internships for <em>builders.</em>
          </>
        }
        description="Take your ideas into practice. Explore open roles and share a short introduction, relevant experience and your portfolio."
        action={
          <a href="mailto:internships@intelligencesystems.in" className="button button-outline">
            Ask the team ↗
          </a>
        }
      />
      <div className="internship-intro-panel">
        <div>
          <Eyebrow>Learning meets doing</Eyebrow>
          <h2>
            Bring curiosity.
            <br />
            <em>Build something useful.</em>
          </h2>
          <p>
            Our internship board connects the academy with opportunities to apply what you are learning.
            Portfolio work and a thoughtful approach matter more than a perfect CV.
          </p>
        </div>
        <div className="internship-steps">
          <span>
            <b>01</b> Explore the role
          </span>
          <span>
            <b>02</b> Share your work
          </span>
          <span>
            <b>03</b> Tell us your story
          </span>
        </div>
      </div>
      {query.isPending ? (
        <Loading />
      ) : query.error ? (
        <QueryState error={query.error} retry={() => void query.refetch()} />
      ) : !query.data?.items.length ? (
        <EmptyState
          title="New opportunities are taking shape."
          action={
            <Link className="button button-outline" to="/programs">
              Build your portfolio
            </Link>
          }
        >
          There are no open roles on the board right now. Follow your learning path and check back soon.
        </EmptyState>
      ) : (
        <div className="internship-grid">
          {query.data.items.map((role) => (
            <article className="intern-card" key={role.id}>
              <div className="intern-head">
                <span className="intern-icon" aria-hidden="true">
                  ↗
                </span>
                <Pill tone="lime">Open role</Pill>
              </div>
              <Eyebrow>{role.team || role.program?.title || 'Intelligence Systems'}</Eyebrow>
              <h2>{role.title}</h2>
              <div className="intern-tags">
                <span>{titleCase(role.workType)}</span>
                {role.location && <span>{role.location}</span>}
                {role.duration && <span>{role.duration}</span>}
              </div>
              <Markdown content={role.descriptionMd} />
              <div className="intern-footer">
                <span>
                  {role.stipend ? (
                    <>
                      Stipend: <strong>{role.stipend}</strong>
                    </>
                  ) : (
                    'Details shared during review'
                  )}
                </span>
                <button
                  className="button button-outline"
                  type="button"
                  aria-expanded={selected?.id === role.id}
                  onClick={() => setSelected(selected?.id === role.id ? null : role)}
                >
                  {selected?.id === role.id ? 'Close details' : 'View role & apply'}{' '}
                  <span aria-hidden="true">↗</span>
                </button>
              </div>
              {selected?.id === role.id && (
                <div className="intern-expanded">
                  <h3>What we're looking for</h3>
                  <Markdown
                    content={
                      role.requirementsMd ||
                      'A curious builder with relevant skills, a thoughtful approach and a portfolio of practical work.'
                    }
                  />
                  <ApplicationForm role={role} />
                </div>
              )}
            </article>
          ))}
        </div>
      )}
      <div className="application-note">
        <span aria-hidden="true">⌁</span>
        <p>
          Applications are confidential and used only for recruitment. The team receives a notification when
          you apply. Need a different format or accommodation?{' '}
          <a href="mailto:internships@intelligencesystems.in">Contact us.</a>
        </p>
      </div>
    </div>
  );
}
function ApplicationForm({ role }: { role: InternshipRoleDto }) {
  const { toast } = useToast();
  const [submitted, setSubmitted] = useState(false);
  if (submitted)
    return (
      <div className="application-success" role="status">
        <span aria-hidden="true">✓</span>
        <h3>Your application is in the queue.</h3>
        <p>
          Thank you. The team will review your introduction and portfolio. We'll contact you at the email you
          shared.
        </p>
      </div>
    );
  return (
    <ValidatedForm
      schema={applySchema}
      defaultValues={{
        name: '',
        email: '',
        phone: '',
        portfolioUrl: '',
        linkedinUrl: '',
        message: '',
        website: '',
      }}
      submitLabel="Submit application"
      submit={async (values) => {
        await api(`/internships/${encodeURIComponent(role.slug)}/apply`, { method: 'POST', body: values });
        setSubmitted(true);
        toast('Application submitted. The team has been notified.', 'success');
      }}
    >
      {(form) => (
        <>
          <div className="form-heading">
            <h3>Apply for {role.title}</h3>
            <p>Tell us a little about you and what you would like to build.</p>
          </div>
          <div className="form-grid">
            <label className="field">
              <span>Full name</span>
              <input
                {...form.register('name')}
                autoComplete="name"
                maxLength={120}
                aria-invalid={!!form.formState.errors.name}
                aria-describedby="apply-name-error"
              />
              <FieldError id="apply-name-error" message={form.formState.errors.name?.message} />
            </label>
            <label className="field">
              <span>Email address</span>
              <input
                {...form.register('email')}
                type="email"
                autoComplete="email"
                aria-invalid={!!form.formState.errors.email}
                aria-describedby="apply-email-error"
              />
              <FieldError id="apply-email-error" message={form.formState.errors.email?.message} />
            </label>
            <label className="field">
              <span>
                Phone <small>(optional)</small>
              </span>
              <input {...form.register('phone')} type="tel" autoComplete="tel" />
              <FieldError id="apply-phone-error" message={form.formState.errors.phone?.message} />
            </label>
            <label className="field">
              <span>
                Portfolio or resume <small>(optional)</small>
              </span>
              <input {...form.register('portfolioUrl')} type="url" placeholder="https://example.com" />
              <FieldError id="apply-portfolio-error" message={form.formState.errors.portfolioUrl?.message} />
            </label>
            <label className="field span-two">
              <span>
                LinkedIn profile <small>(optional)</small>
              </span>
              <input
                {...form.register('linkedinUrl')}
                type="url"
                placeholder="https://linkedin.com/in/yourname"
              />
              <FieldError id="apply-linkedin-error" message={form.formState.errors.linkedinUrl?.message} />
            </label>
            <label className="field span-two">
              <span>Why are you interested?</span>
              <textarea
                {...form.register('message')}
                rows={5}
                maxLength={1200}
                placeholder="Share a short introduction and relevant experience."
                aria-invalid={!!form.formState.errors.message}
                aria-describedby="apply-message-error"
              />
              <FieldError id="apply-message-error" message={form.formState.errors.message?.message} />
            </label>
            <label className="honeypot" aria-hidden="true" tabIndex={-1}>
              Website
              <input {...form.register('website')} tabIndex={-1} autoComplete="off" />
            </label>
          </div>
          <label className="check-field">
            <input
              type="checkbox"
              {...form.register('acceptTerms')}
              aria-invalid={!!form.formState.errors.acceptTerms}
              aria-describedby="apply-terms-error"
            />
            <span>
              I agree to the <Link to="/terms">recruitment terms</Link> and understand how my information will
              be used.
            </span>
          </label>
          <FieldError id="apply-terms-error" message={form.formState.errors.acceptTerms?.message} />
        </>
      )}
    </ValidatedForm>
  );
}
export function Verify() {
  const { serial: routeSerial } = useParams();
  const [params, setParams] = useSearchParams();
  const serial = routeSerial ?? params.get('serial') ?? '';
  const query = useQuery({
    queryKey: ['verify', serial],
    queryFn: () => api<VerificationDto>(`/verify/${encodeURIComponent(serial)}`),
    enabled: !!serial,
  });
  const issuer = useQuery({
    queryKey: ['issuer'],
    queryFn: () => api<IssuerDto>('/credentials/issuer'),
    enabled: !!query.data?.valid,
  });
  const [search, setSearch] = useState('');
  return (
    <div className="page-shell narrow-shell">
      <PageHeading
        eyebrow="Credential registry"
        title={
          <>
            Verify <em>what matters.</em>
          </>
        }
        description="Enter a credential serial to confirm its status, recipient and issue date. Verification does not require an account."
      />
      <form
        className="verify-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (search.trim()) setParams({ serial: search.trim() });
        }}
      >
        <label className="field">
          <span>Credential serial</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="For example, ISA-P-2026-…"
            aria-describedby="verify-help"
          />
        </label>
        <button type="submit" className="button button-primary">
          Verify credential <span aria-hidden="true">↗</span>
        </button>
      </form>
      <p id="verify-help" className="small-note">
        You'll find your serial on your certificate or in your learning dashboard. Serial verification is
        case-sensitive.
      </p>
      {serial && (
        <section className="verification-result" aria-live="polite" aria-busy={query.isPending}>
          {query.isPending ? (
            <Loading label="Checking the credential registry…" />
          ) : query.error ? (
            <QueryState error={query.error} retry={() => void query.refetch()} />
          ) : (
            query.data && (
              <div className={`verify-card status-${query.data.status}`}>
                <div className="verify-status">
                  <span className="verify-status-icon" aria-hidden="true">
                    {query.data.valid ? '✓' : '!'}
                  </span>
                  <div>
                    <Eyebrow>{query.data.valid ? 'Verified credential' : 'Registry result'}</Eyebrow>
                    <h2>
                      {query.data.status === 'valid'
                        ? 'This credential is valid.'
                        : query.data.status === 'not_found'
                          ? 'No credential found.'
                          : query.data.status === 'expired'
                            ? 'This credential has expired.'
                            : 'This credential has been revoked.'}
                    </h2>
                    <p>
                      {query.data.valid
                        ? 'The academy registry confirms this credential is currently active.'
                        : 'The registry could not confirm an active credential for this serial.'}
                    </p>
                  </div>
                </div>
                {query.data.status !== 'not_found' && (
                  <dl className="verification-details">
                    <div>
                      <dt>Recipient</dt>
                      <dd>{query.data.recipientName ?? '—'}</dd>
                    </div>
                    <div>
                      <dt>Credential</dt>
                      <dd>{query.data.title ?? '—'}</dd>
                    </div>
                    <div>
                      <dt>Type</dt>
                      <dd>{query.data.kind ? CERTIFICATE_KIND_LABELS[query.data.kind] : '—'}</dd>
                    </div>
                    <div>
                      <dt>Issued</dt>
                      <dd>{date(query.data.issuedAt)}</dd>
                    </div>
                    <div>
                      <dt>Valid until</dt>
                      <dd>{date(query.data.expiresAt)}</dd>
                    </div>
                    {query.data.revokedAt && (
                      <div>
                        <dt>Revoked</dt>
                        <dd>{date(query.data.revokedAt)}</dd>
                      </div>
                    )}
                    <div className="span-two">
                      <dt>Credential serial</dt>
                      <dd className="serial">{query.data.serial}</dd>
                    </div>
                  </dl>
                )}
                {query.data.valid && (
                  <div className="verify-actions">
                    <a
                      className="button button-primary"
                      href={`/api/v1/verify/${encodeURIComponent(query.data.serial)}/pdf`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Download PDF certificate <span aria-hidden="true">↓</span>
                    </a>
                    <a
                      className="button button-outline"
                      href={`/api/v1/verify/${encodeURIComponent(query.data.serial)}/vc`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Inspect signed credential ↗
                    </a>
                  </div>
                )}
                <div className="issuer-info">
                  <h3>Credential issuer</h3>
                  <p>{query.data.issuer}</p>
                  {issuer.data && (
                    <details>
                      <summary>Issuer signing key</summary>
                      <dl>
                        <div>
                          <dt>Algorithm</dt>
                          <dd>{issuer.data.publicJwk.alg}</dd>
                        </div>
                        <div>
                          <dt>Key ID</dt>
                          <dd className="serial">{issuer.data.publicJwk.kid}</dd>
                        </div>
                      </dl>
                    </details>
                  )}
                </div>
              </div>
            )
          )}
          <div className="verify-explainer">
            <div>
              <span aria-hidden="true">◎</span>
              <h3>One serial. One public record.</h3>
              <p>
                Each issued certificate has its own verification link. It can be renewed or revoked if needed,
                and the registry status is the source of truth.
              </p>
            </div>
            <div>
              <span aria-hidden="true">⌗</span>
              <h3>Built on open credential ideas</h3>
              <p>
                Our certificates are Open Badges-shaped JSON-LD credentials signed with Ed25519. They are
                academy credentials—not accredited qualifications.
              </p>
              <Link className="text-link" to="/policies">
                Read the credential policy <span>→</span>
              </Link>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
export function StaticPage({ page }: { page: 'terms' | 'privacy' | 'accessibility' | 'policies' }) {
  const content = {
    terms: {
      eyebrow: 'Academy information',
      title: 'Terms of Service',
      description: 'A few ground rules for a useful learning community.',
      sections: [
        [
          'Use the academy thoughtfully',
          'Use your own account, keep credentials secure and respect the learning materials and community. Do not interfere with the service or submit fraudulent work.',
        ],
        [
          'Learning and assessments',
          'Complete work honestly. Outcomes, assessment criteria and attempt limits are described in the curriculum. We may revoke credentials for material misconduct or a demonstrated assessment error.',
        ],
        [
          'Recruitment applications',
          'Sharing an application does not create an employment offer or guarantee an internship. Information submitted to the board is used for recruitment review.',
        ],
        [
          'Payments, memberships and refunds',
          'Free programs do not need a card. Paid programs, mentor-led cohorts, Pro membership, the Expert Certificate and the internship credential pack are sold at the prices shown on the pricing page, in US dollars or, for USDT payments, in Nigerian naira at the rate quoted at checkout. USDT payments are confirmed by the academy team after checking the transaction on the block explorer. Refunds follow the refund policy.',
        ],
        [
          'Expert certificates and internships',
          'The Expert Certificate is unlocked after the free certificate of completion. Internship certificates and letters of recommendation are issued after the internship is completed and the credential pack has been paid for. These are academy training records and are not accredited qualifications or employment guarantees.',
        ],
        [
          'Changes and questions',
          'We may update policies as the academy develops. Questions can be sent to internships@intelligencesystems.in. See the refund policy and pricing page for current terms.',
        ],
      ],
    },
    privacy: {
      eyebrow: 'Your information',
      title: 'Privacy Policy',
      description: 'Clear information about the data that makes your learning work.',
      sections: [
        [
          'What we store',
          'Account details, learning progress, assessment results, consent records, credential records and information you choose to submit. Passwords are stored as secure hashes, not plaintext.',
        ],
        [
          'Why we use it',
          'To provide lessons, maintain learning records, issue credentials, respond to applications and operate the academy securely. Marketing messages require opt-in.',
        ],
        [
          'Your choices',
          'Your dashboard lets you update your profile, export your data and request account deletion. Public profile and handle settings are optional.',
        ],
        [
          'Retention and deletion',
          'Some non-personal records are retained for service integrity, including credential revocation identifiers. Delete your account from the dashboard or contact the academy team for assistance.',
        ],
        [
          'Payments and USDT',
          'Card payments are processed by Stripe, which receives your payment details; we never see your full card number. USDT payments record only the public wallet address shown at checkout and the transaction hash you submit. We do not collect or store wallet private keys or seed phrases, and we will never ask for them.',
        ],
      ],
    },
    accessibility: {
      eyebrow: 'A clear path for everyone',
      title: 'Accessibility',
      description: 'WCAG 2.2 Level AA is our design target, not a claim of formal certification.',
      sections: [
        [
          'Designed for keyboard and screen reader use',
          'Our interface includes skip navigation, visible focus, semantic headings, labelled controls and live feedback for forms and notifications.',
        ],
        [
          'Readable, responsive learning',
          'We use clear language, high-contrast dark colours, generous spacing and layouts that adapt to mobile and desktop. Animations respect reduced-motion preferences.',
        ],
        [
          'Help when you need it',
          'If a lesson, video, document or form creates a barrier, contact internships@intelligencesystems.in. We will work with you on a usable alternative.',
        ],
        [
          'Continuous improvement',
          'Accessibility is part of development and review. The academy is not ISO-certified or accredited and does not imply that formal conformity audits are complete.',
        ],
      ],
    },
    policies: {
      eyebrow: 'Learning with integrity',
      title: 'Learning & Credential Policies',
      description: 'What earning a certificate means—and what it does not.',
      sections: [
        [
          'Earn the outcome',
          'Enrol in a program, complete its lessons and meet any required assessments. Certificates require lesson completion; level and program exams are required when they exist in the curriculum.',
        ],
        [
          'Understand the credential',
          'A level or professional certificate recognises an academy learning outcome. It is valid for two years from issue. The academy uses ISO/IEC 17024-aligned practices, but is not an accredited certification body.',
        ],
        [
          'Verification and renewal',
          'Verify the current status using its public serial. Revoked credentials show as revoked. Renewal requires the academy team to review eligibility and may require re-assessment.',
        ],
        [
          'Credential tiers',
          'Badges mark milestones. Certificates of completion are issued when a program is completed. Associate certificates are issued for completed level exams, and the Expert Certificate is the premium upgrade for holders of a certificate of completion. Internship certificates and letters of recommendation are issued after the internship and payment of the credential pack.',
        ],
        [
          'Open and portable',
          'Credentials are Open Badges 3.0-shaped JSON-LD documents with Ed25519 signatures and public issuer information. Sharing a verification link does not expose private account data.',
        ],
      ],
    },
  }[page];
  return (
    <div className="page-shell narrow-shell">
      <PageHeading eyebrow={content.eyebrow} title={<>{content.title}</>} description={content.description} />
      <div className="legal-layout">
        <aside>
          <span aria-hidden="true">✦</span>
          <p>Effective 16 December 2026</p>
          <Link to="/programs">Explore the curriculum →</Link>
          <Link to="/refunds">Refund policy →</Link>
          <Link to="/accessibility">Accessibility commitment →</Link>
        </aside>
        <article className="legal-content">
          {content.sections.map(([title, text]) => (
            <section key={title}>
              <h2>{title}</h2>
              <p>{text}</p>
            </section>
          ))}
          <div className="notice">
            Intelligence Systems Academy is not ISO-certified or an accredited university. Framework alignment
            is a development and design practice, not an accreditation claim.
          </div>
          <p>
            Questions? Contact{' '}
            <a href="mailto:internships@intelligencesystems.in">internships@intelligencesystems.in</a>.
          </p>
        </article>
      </div>
    </div>
  );
}
export function NotFound() {
  return (
    <div className="page-shell">
      <PageTitle>Page not found</PageTitle>
      <EmptyState
        icon="⌁"
        title="404 · A little off the path."
        action={
          <Link to="/" className="button button-primary">
            Return home ↗
          </Link>
        }
      >
        <p>This page does not exist—or has moved. Your next useful idea is still a click away.</p>
      </EmptyState>
    </div>
  );
}
