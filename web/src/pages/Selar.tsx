import '../selar.css';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  selarUnlockSchema,
  type SelarProductDetailDto,
  type SelarProductDto,
  type SelarUnlockResultDto,
} from '@shared/api';
import { LEVEL_LABELS } from '@shared/constants';
import { formatNaira } from '@shared/selar';
import { api, ApiError } from '../api/client';
import { useSession } from '../contexts';
import {
  EmptyState,
  Icon,
  Loading,
  Markdown,
  PageHeading,
  PageTitle,
  Pill,
  QueryState,
} from '../components/ui';

function Totals({ product }: { product: SelarProductDto }) {
  if (product.kind === 'download') return null;
  return (
    <div className="detail-stats">
      <span>
        <strong>{product.totals.levels}</strong> levels
      </span>
      <span>
        <strong>{product.totals.modules}</strong> modules
      </span>
      <span>
        <strong>{product.totals.lessons}</strong> lessons
      </span>
      {product.estimatedHours && (
        <span>
          <strong>{product.estimatedHours}</strong> learning hours
        </span>
      )}
    </div>
  );
}

function BuyButton({ product, large = false }: { product: SelarProductDto; large?: boolean }) {
  if (!product.selarUrl) return <span className="selar-soon">Checkout opens soon</span>;
  return (
    <a
      className={`button button-primary${large ? '' : ' button-small'}`}
      href={product.selarUrl}
      target="_blank"
      rel="noopener noreferrer"
    >
      Buy on Selar · {formatNaira(product.priceKobo)} <span aria-hidden="true">↗</span>
    </a>
  );
}

function SelarProductCard({ product }: { product: SelarProductDto }) {
  return (
    <article
      className="selar-card"
      style={{ '--accent': product.program?.accent ?? '#62e7ff' } as React.CSSProperties}
    >
      <div className="selar-card-top">
        <span className="selar-icon" aria-hidden="true">
          {product.program?.icon ?? 'PDF'}
        </span>
        <div className="selar-card-tags">
          <Pill tone="cyan">{product.kind === 'course' ? 'Course' : 'Digital guide'}</Pill>
          {product.unlocked && <Pill tone="lime">Unlocked</Pill>}
        </div>
      </div>
      <h3>
        <Link to={`/store/${product.slug}`}>{product.title}</Link>
      </h3>
      <p>{product.tagline}</p>
      <Totals product={product} />
      <div className="selar-card-foot">
        <strong className="selar-price">{formatNaira(product.priceKobo)}</strong>
        <div className="selar-card-actions">
          {product.unlocked ? (
            <Link className="button button-primary button-small" to={`/unlock?product=${product.slug}`}>
              Open access <span aria-hidden="true">→</span>
            </Link>
          ) : (
            <BuyButton product={product} />
          )}
          <Link className="text-link" to={`/store/${product.slug}`}>
            Details <span aria-hidden="true">→</span>
          </Link>
        </div>
      </div>
    </article>
  );
}

export function Store() {
  const store = useQuery({
    queryKey: ['selar-store'],
    queryFn: () => api<{ items: SelarProductDto[] }>('/selar/store'),
  });
  return (
    <div className="page-shell selar-page">
      <PageTitle>Academy store</PageTitle>
      <PageHeading
        eyebrow="Academy store"
        title={
          <>
            Learn, build and innovate with <em>premium courses.</em>
          </>
        }
        description="Our paid courses and practical guides are sold securely through Selar. Buy once, then unlock your course here with the e-mail you used or your access code."
      />
      <ol className="selar-steps" aria-label="How Selar access works">
        <li>
          <span aria-hidden="true">1</span>
          <strong>Choose a course</strong>
          <p>Pick a program and pay securely on Selar by card, bank transfer or USSD.</p>
        </li>
        <li>
          <span aria-hidden="true">2</span>
          <strong>Create your academy account</strong>
          <p>Register with the same e-mail address you used on Selar.</p>
        </li>
        <li>
          <span aria-hidden="true">3</span>
          <strong>Unlock and learn</strong>
          <p>
            Enter your e-mail or access code on the <Link to="/unlock">unlock page</Link>. Lessons, quizzes,
            projects and your certificate are then yours.
          </p>
        </li>
      </ol>
      {store.isPending ? (
        <Loading label="Loading the store…" rows={4} />
      ) : store.error ? (
        <QueryState error={store.error} retry={() => void store.refetch()} />
      ) : store.data!.items.length ? (
        <div className="selar-grid">
          {store.data!.items.map((product) => (
            <SelarProductCard key={product.id} product={product} />
          ))}
        </div>
      ) : (
        <EmptyState title="The store is opening soon">
          <p>New courses will appear here. In the meantime, explore the free curriculum.</p>
          <Link className="button button-outline" to="/programs">
            Browse the free curriculum
          </Link>
        </EmptyState>
      )}
    </div>
  );
}

export function SelarProductPage() {
  const { slug = '' } = useParams();
  const session = useSession();
  const product = useQuery({
    queryKey: ['selar-product', slug],
    queryFn: () => api<SelarProductDetailDto>(`/selar/products/${encodeURIComponent(slug)}`),
  });
  if (product.isPending)
    return (
      <div className="page-shell">
        <Loading rows={6} />
      </div>
    );
  if (product.error)
    return (
      <div className="page-shell">
        <QueryState error={product.error} retry={() => void product.refetch()} />
      </div>
    );
  const data = product.data!;
  const program = data.programDetail;
  return (
    <div className="page-shell selar-page">
      <PageTitle>{data.title}</PageTitle>
      <div className="breadcrumbs">
        <Link to="/store">Academy store</Link>
        <span aria-hidden="true">/</span>
        <span>{data.kind === 'course' ? 'Course' : 'Digital guide'}</span>
      </div>
      <section
        className="program-detail-hero selar-hero"
        style={{ '--accent': data.program?.accent ?? '#62e7ff' } as React.CSSProperties}
      >
        <div className="program-detail-copy">
          <div className="card-meta">
            {data.program?.category && <span>{data.program.category}</span>}
            <Pill tone="cyan">{data.kind === 'course' ? 'Course' : 'Digital guide'}</Pill>
            {data.unlocked && <Pill tone="lime">Unlocked</Pill>}
          </div>
          <h1>{data.title}</h1>
          <p className="hero-lede">{data.tagline}</p>
          <Totals product={data} />
          <div className="enrol-actions hero-cta-actions">
            {data.unlocked ? (
              <>
                {data.downloadUrl && (
                  <a
                    className="button button-primary"
                    href={data.downloadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Download guide <span aria-hidden="true">↓</span>
                  </a>
                )}
                {data.kind === 'course' && (
                  <Link className="button button-primary" to={`/unlock?product=${data.slug}`}>
                    Open access <span aria-hidden="true">→</span>
                  </Link>
                )}
              </>
            ) : (
              <>
                <BuyButton product={data} large />
                <Link className="button button-outline" to={`/unlock?product=${data.slug}`}>
                  Already bought? Unlock access
                </Link>
              </>
            )}
          </div>
          <p className="hero-small">
            {session.user
              ? 'After paying on Selar, unlock with the e-mail you used or the access code the academy sent you.'
              : `After paying on Selar, create an account with the e-mail you used and unlock your ${data.kind === 'course' ? 'course' : 'download'}.`}
          </p>
        </div>
      </section>
      <div className="selar-body">
        <div>
          <h2>About this {data.kind === 'course' ? 'course' : 'guide'}</h2>
          <Markdown content={data.descriptionMd} />
        </div>
        {program && (
          <aside className="selar-curriculum" aria-label="Course curriculum">
            <h2>Curriculum</h2>
            {program.levels.map((level) => (
              <details key={level.id} open={level.level === 'beginner'}>
                <summary>
                  <Pill tone={level.level}>{LEVEL_LABELS[level.level]}</Pill>
                  <span>{level.title}</span>
                </summary>
                <ul>
                  {level.modules.map((module) => (
                    <li key={module.id}>
                      <strong>{module.title}</strong>
                      <small>
                        {module.lessons.length} lesson{module.lessons.length === 1 ? '' : 's'} ·{' '}
                        {Math.round(module.estimatedMinutes / 60)} h
                      </small>
                    </li>
                  ))}
                </ul>
              </details>
            ))}
            {!data.unlocked && (
              <p className="small-note">
                <Icon name="lock" size={16} /> Lessons unlock after your Selar purchase is verified.
              </p>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}

export function Unlock() {
  const [params] = useSearchParams();
  const session = useSession();
  const queryClient = useQueryClient();
  const initial = params.get('product') ?? '';
  const [productSlug, setProductSlug] = useState(initial);
  const [method, setMethod] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState(session.user?.email ?? '');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SelarUnlockResultDto | null>(null);

  const store = useQuery({
    queryKey: ['selar-store'],
    queryFn: () => api<{ items: SelarProductDto[] }>('/selar/store'),
  });
  const mine = useQuery({
    queryKey: ['me-selar'],
    queryFn: () => api<{ items: SelarProductDto[] }>('/me/selar'),
    enabled: Boolean(session.user),
  });
  const slug = productSlug || store.data?.items[0]?.slug || '';
  const product = store.data?.items.find((item) => item.slug === slug) ?? null;

  const unlock = useMutation({
    mutationFn: () => {
      const body = selarUnlockSchema.parse({
        productSlug: slug,
        ...(method === 'email' ? { email } : { code }),
      });
      return api<SelarUnlockResultDto>('/selar/unlock', { method: 'POST', body });
    },
    onSuccess: async (data) => {
      setError(null);
      setResult(data);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['selar-store'] }),
        queryClient.invalidateQueries({ queryKey: ['me-selar'] }),
        queryClient.invalidateQueries({ queryKey: ['learning'] }),
        data.product.program &&
          queryClient.invalidateQueries({ queryKey: ['program', data.product.program.slug] }),
      ]);
    },
    onError: (failure) => {
      setResult(null);
      setError(
        failure instanceof ApiError && failure.fields
          ? (Object.values(failure.fields)[0] ?? failure.message)
          : failure instanceof Error
            ? failure.message
            : 'Could not unlock. Please try again.',
      );
    },
  });

  const next = `/unlock${slug ? `?product=${encodeURIComponent(slug)}` : ''}`;

  return (
    <div className="page-shell selar-page">
      <PageTitle>Unlock a Selar purchase</PageTitle>
      <PageHeading
        eyebrow="Selar access"
        title={
          <>
            Unlock what you <em>bought on Selar.</em>
          </>
        }
        description="Use the e-mail address from your Selar receipt, or the access code the academy sent you. Access is granted to your academy account only."
      />
      {!session.user ? (
        <div className="notice selar-signin" role="status">
          <p>
            <strong>Sign in or create an account first.</strong> Use the same e-mail address you used on Selar
            so we can match your purchase.
          </p>
          <div className="selar-card-actions">
            <Link className="button button-primary" to={`/login?next=${encodeURIComponent(next)}`}>
              Sign in
            </Link>
            <Link className="button button-outline" to={`/register?next=${encodeURIComponent(next)}`}>
              Create an account
            </Link>
          </div>
        </div>
      ) : store.isPending ? (
        <Loading />
      ) : store.error ? (
        <QueryState error={store.error} retry={() => void store.refetch()} />
      ) : !store.data!.items.length ? (
        <EmptyState title="Nothing to unlock yet">
          <p>The store has no active products right now.</p>
        </EmptyState>
      ) : result ? (
        <section className="selar-success" aria-live="polite">
          <h2>{result.alreadyUnlocked ? 'Already unlocked' : 'You are in!'}</h2>
          <p>
            <strong>{result.product.title}</strong> is now linked to your account
            {result.product.kind === 'course' ? ' and your enrolment is active.' : '.'}
          </p>
          <div className="selar-card-actions">
            {result.continueUrl && (
              <Link className="button button-primary" to={result.continueUrl}>
                Start learning <span aria-hidden="true">→</span>
              </Link>
            )}
            {result.downloadUrl && (
              <a
                className="button button-primary"
                href={result.downloadUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Download your guide <span aria-hidden="true">↓</span>
              </a>
            )}
            <Link
              className="button button-outline"
              to={result.product.program ? `/programs/${result.product.program.slug}` : '/store'}
            >
              {result.product.program ? 'View the course' : 'Back to the store'}
            </Link>
          </div>
          <button
            type="button"
            className="text-link selar-reset"
            onClick={() => {
              setResult(null);
              setCode('');
            }}
          >
            Unlock another purchase
          </button>
        </section>
      ) : (
        <form
          className="selar-form"
          onSubmit={(event) => {
            event.preventDefault();
            unlock.mutate();
          }}
        >
          <label className="select-field">
            <span>Product</span>
            <select value={slug} onChange={(event) => setProductSlug(event.target.value)}>
              {store.data!.items.map((item) => (
                <option key={item.id} value={item.slug}>
                  {item.title}
                  {item.unlocked ? ' (unlocked)' : ''}
                </option>
              ))}
            </select>
          </label>
          <fieldset className="selar-method">
            <legend>Unlock with</legend>
            <label>
              <input
                type="radio"
                name="method"
                checked={method === 'email'}
                onChange={() => setMethod('email')}
              />{' '}
              The e-mail I used on Selar
            </label>
            <label>
              <input
                type="radio"
                name="method"
                checked={method === 'code'}
                onChange={() => setMethod('code')}
              />{' '}
              An access code
            </label>
          </fieldset>
          {method === 'email' ? (
            <label className="selar-field">
              <span>E-mail address</span>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
              />
              <small>It must match the e-mail on your academy account ({session.user.email}).</small>
            </label>
          ) : (
            <label className="selar-field">
              <span>Access code</span>
              <input
                required
                autoComplete="off"
                spellCheck={false}
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="XXXX-XXXX-XXXX"
                className="selar-code-input"
              />
            </label>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button className="button button-primary" type="submit" disabled={!product || unlock.isPending}>
            {unlock.isPending ? 'Checking your purchase…' : 'Unlock access'}
          </button>
          {product && !product.selarUrl && (
            <p className="small-note">This product is not open for purchase yet.</p>
          )}
        </form>
      )}
      {session.user && mine.data && mine.data.items.length > 0 && !result && (
        <section className="selar-mine" aria-label="Your Selar purchases">
          <h2>Your purchases</h2>
          <ul>
            {mine.data.items.map((item) => (
              <li key={item.id}>
                <Link to={`/store/${item.slug}`}>{item.title}</Link>
                {item.program && (
                  <Link className="text-link" to={`/programs/${item.program.slug}`}>
                    Open course <span aria-hidden="true">→</span>
                  </Link>
                )}
                {item.downloadUrl && (
                  <a className="text-link" href={item.downloadUrl} target="_blank" rel="noopener noreferrer">
                    Download guide <span aria-hidden="true">↓</span>
                  </a>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
