import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  coachMessageSchema,
  mfaDisableSchema,
  mfaSetupSchema,
  mfaVerifySchema,
  type BillingOverviewDto,
  type BillingStatusDto,
  type CoachReplyDto,
  type EntitlementsDto,
  type MfaSetupDto,
  type MfaStatusDto,
  type UsdtPaymentDto,
} from '@shared/api';
import { api, ApiError } from '../api/client';
import { useSession, useToast } from '../contexts';
import { date } from '../lib/format';
import {
  ConfirmDialog,
  EmptyState,
  Eyebrow,
  FieldError,
  Loading,
  Markdown,
  Pill,
  QueryState,
  ValidatedForm,
} from '../components/ui';

interface Offer {
  id: string;
  status: string;
  offerCents: number | null;
  stipendCents: number;
  stipendCurrency: string;
  role: { title: string; slug: string };
  organizationName: string | null;
  notes: string;
  offerSentAt: string | null;
}

/* ============================================================== PlanCard */
export function PlanCard() {
  const entitlements = useQuery({
    queryKey: ['me', 'entitlements'],
    queryFn: () => api<EntitlementsDto>('/me/entitlements'),
  });
  const status = useQuery({
    queryKey: ['billing', 'status'],
    queryFn: () => api<BillingStatusDto>('/billing/status'),
  });
  if (entitlements.isPending || !entitlements.data) return null;
  const data = entitlements.data;
  return (
    <div className={`plan-card ${data.pro ? 'pro' : ''}`} style={{ marginBottom: 18 }}>
      <div className="plan-card-head">
        <div>
          <Eyebrow>Membership</Eyebrow>
          <h2 style={{ margin: '4px 0' }}>{data.pro ? 'Pro' : 'Free'}</h2>
          <p className="muted" style={{ fontSize: 13.5 }}>
            {data.coachMessagesUsedToday}/{data.coachMessagesPerDay} AI coach messages used today · capstone
            review {data.capstoneReviewDays} business days
            {data.currentPeriodEnd && (
              <>
                {' '}
                · {data.cancelAtPeriodEnd ? 'ends' : 'renews'} {date(data.currentPeriodEnd)}
              </>
            )}
          </p>
        </div>
        <Link
          className={data.pro ? 'button button-outline button-small' : 'button button-primary button-small'}
          to="/pro"
        >
          {data.pro ? 'Manage plan' : status.data?.paymentsEnabled ? 'Upgrade to Pro' : 'See Pro'}{' '}
          <span aria-hidden="true">→</span>
        </Link>
      </div>
    </div>
  );
}

/* ============================================================== Billing */
export function BillingPanel() {
  const { apiError } = useToast();
  const status = useQuery({
    queryKey: ['billing', 'status'],
    queryFn: () => api<BillingStatusDto>('/billing/status'),
  });
  const overview = useQuery({
    queryKey: ['me', 'billing'],
    queryFn: () => api<BillingOverviewDto>('/me/billing'),
  });
  const portal = useMutation({
    mutationFn: () =>
      api<{ url: string }>('/me/billing/portal', {
        method: 'POST',
        body: { returnPath: '/dashboard?tab=billing' },
      }),
    onSuccess: (result) => window.location.assign(result.url),
    onError: apiError,
  });
  return (
    <>
      <div className="dashboard-heading">
        <div>
          <Eyebrow>Billing</Eyebrow>
          <h2>Your plan and payments.</h2>
        </div>
        <Link className="text-link" to="/pricing">
          Compare plans →
        </Link>
      </div>
      <PlanCard />
      {status.data && !status.data.paymentsEnabled && (
        <div className="notice" role="status">
          Card payments are not enabled yet. Free learning and USDT upgrades remain available.
        </div>
      )}
      <section className="settings-panel">
        <div className="settings-title">
          <div>
            <h3>Payment history</h3>
            <p className="muted">Paid programs, cohorts and subscriptions.</p>
          </div>
          {overview.data?.subscription && (
            <button
              className="button button-outline button-small"
              type="button"
              disabled={portal.isPending || !status.data?.portalAvailable}
              onClick={() => portal.mutate()}
            >
              {portal.isPending ? 'Opening…' : 'Manage subscription'}
            </button>
          )}
        </div>
        {overview.isPending ? (
          <Loading rows={2} />
        ) : overview.error ? (
          <QueryState error={overview.error} retry={() => void overview.refetch()} />
        ) : !overview.data?.orders.length ? (
          <p className="muted">
            No card payments yet. Refund questions? See the <Link to="/refunds">refund policy</Link>.
          </p>
        ) : (
          <div className="billing-list">
            {overview.data.orders.map((order) => (
              <div className="billing-row" key={order.id}>
                <div>
                  <h3>{order.description}</h3>
                  <p>
                    {date(order.createdAt)} · <Pill>{order.status}</Pill>
                  </p>
                </div>
                <div>
                  <strong>
                    {(order.amountCents / 100).toLocaleString('en-US', {
                      style: 'currency',
                      currency: order.currency,
                    })}
                  </strong>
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
        )}
      </section>
    </>
  );
}

/* ============================================================== Offers */
export function OffersPanel() {
  const queryClient = useQueryClient();
  const { toast, apiError } = useToast();
  const [confirm, setConfirm] = useState<Offer | null>(null);
  const offers = useQuery({
    queryKey: ['me', 'offers'],
    queryFn: () => api<{ items: Offer[] }>('/me/internship-offers').then((result) => result.items),
  });
  const respond = useMutation({
    mutationFn: ({ id, accept }: { id: string; accept: boolean }) =>
      api<{ status: string }>(`/me/internship-offers/${id}/respond`, { method: 'POST', body: { accept } }),
    onSuccess: async (_data, variables) => {
      toast(
        variables.accept
          ? 'Offer accepted. The academy will contact you with next steps.'
          : 'Offer declined.',
        'success',
      );
      setConfirm(null);
      await queryClient.invalidateQueries({ queryKey: ['me', 'offers'] });
    },
    onError: (error) => {
      setConfirm(null);
      apiError(error);
    },
  });
  return (
    <>
      <div className="dashboard-heading">
        <div>
          <Eyebrow>Internships</Eyebrow>
          <h2>Offers and placements.</h2>
        </div>
        <Link className="text-link" to="/internships">
          Find a role →
        </Link>
      </div>
      {offers.isPending ? (
        <Loading rows={2} />
      ) : offers.error ? (
        <QueryState error={offers.error} retry={() => void offers.refetch()} />
      ) : !offers.data?.length ? (
        <EmptyState title="No offers yet." icon="◇">
          <p>
            Apply for an internship and, once you are offered a role, it will appear here for you to accept.
          </p>
          <Link className="button button-primary" to="/internships">
            Browse internships
          </Link>
        </EmptyState>
      ) : (
        <div className="offer-list">
          {offers.data.map((offer) => (
            <article className="offer-row" key={offer.id}>
              <div>
                <Pill tone={offer.status === 'offered' ? 'orange' : 'lime'}>
                  {offer.status === 'offered' ? 'Awaiting your response' : offer.status}
                </Pill>
                <h3 style={{ margin: '6px 0 2px' }}>{offer.role.title}</h3>
                <p className="muted" style={{ fontSize: 13.5 }}>
                  {offer.organizationName ?? 'Academy placement'}
                  {offer.offerSentAt && <> · offered {date(offer.offerSentAt)}</>}
                </p>
                {offer.notes && <p style={{ fontSize: 13.5 }}>{offer.notes}</p>}
                <p style={{ fontSize: 13.5 }}>
                  Stipend:{' '}
                  {(offer.stipendCents / 100).toLocaleString('en-US', {
                    style: 'currency',
                    currency: offer.stipendCurrency,
                  })}
                  {offer.offerCents !== null &&
                    ` · Your offer: ${(offer.offerCents / 100).toLocaleString('en-US', { style: 'currency', currency: offer.stipendCurrency })}`}
                </p>
              </div>
              {offer.status === 'offered' && (
                <div className="heading-action">
                  <button
                    className="button button-primary button-small"
                    type="button"
                    onClick={() => setConfirm(offer)}
                    disabled={respond.isPending}
                  >
                    Accept
                  </button>
                  <button
                    className="button button-outline button-small"
                    type="button"
                    onClick={() => respond.mutate({ id: offer.id, accept: false })}
                    disabled={respond.isPending}
                  >
                    Decline
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        title="Accept this internship offer?"
        label="Accept offer"
        pending={respond.isPending}
        onConfirm={() => confirm && respond.mutate({ id: confirm.id, accept: true })}
      >
        <p>
          You are accepting <strong>{confirm?.role.title}</strong> with{' '}
          {confirm?.organizationName ?? 'the academy'}. Accepting shares your profile and credentials with the
          organisation. You can withdraw later by contacting the academy team.
        </p>
      </ConfirmDialog>
    </>
  );
}

/* ============================================================== USDT history */
export function UsdtPanel() {
  const query = useQuery({
    queryKey: ['usdt', 'mine'],
    queryFn: () => api<UsdtPaymentDto[]>('/me/usdt-payments'),
    refetchInterval: (q) =>
      (q.state.data ?? []).some((item) => item.status === 'submitted') ? 20_000 : false,
  });
  return (
    <>
      <div className="dashboard-heading">
        <div>
          <Eyebrow>USDT payments</Eyebrow>
          <h2>Credential payments.</h2>
        </div>
        <Link className="text-link" to="/credentials">
          Upgrade a credential →
        </Link>
      </div>
      {query.isPending ? (
        <Loading rows={2} />
      ) : query.error ? (
        <QueryState error={query.error} retry={() => void query.refetch()} />
      ) : !query.data?.length ? (
        <EmptyState title="No USDT payments yet." icon="◇">
          <p>
            Expert certificates and the internship credential pack can be paid for in USDT. Payment requests
            you create appear here with the amount, wallet and transaction hash.
          </p>
        </EmptyState>
      ) : (
        <div className="table-wrap">
          <table>
            <caption className="sr-only">Your USDT payments</caption>
            <thead>
              <tr>
                <th scope="col">Item</th>
                <th scope="col">Amount</th>
                <th scope="col">Status</th>
                <th scope="col">Created</th>
              </tr>
            </thead>
            <tbody>
              {query.data.map((payment) => (
                <tr key={payment.id}>
                  <td>
                    {payment.title}
                    {payment.note && (
                      <small className="muted" style={{ display: 'block' }}>
                        {payment.note}
                      </small>
                    )}
                  </td>
                  <td>
                    {(payment.usdtCents / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })} USDT
                    <small className="muted" style={{ display: 'block' }}>
                      {payment.network}
                    </small>
                  </td>
                  <td>
                    <Pill
                      tone={
                        payment.status === 'confirmed'
                          ? 'lime'
                          : payment.status === 'rejected'
                            ? 'orange'
                            : 'default'
                      }
                    >
                      {payment.status}
                    </Pill>
                  </td>
                  <td>{date(payment.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/* ============================================================== MFA */
function RecoveryCodes({ codes }: { codes: string[] }) {
  return (
    <div className="recovery-codes" role="group" aria-label="Recovery codes">
      <p className="notice" role="status">
        Save these recovery codes somewhere safe. They are shown only once. Each code can be used one time.
      </p>
      <ul>
        {codes.map((code) => (
          <li key={code}>
            <code>{code}</code>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SecurityMfa() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: ['me', 'mfa'], queryFn: () => api<MfaStatusDto>('/me/mfa/status') });
  const [setup, setSetup] = useState<MfaSetupDto | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [disableOpen, setDisableOpen] = useState(false);
  const [regenOpen, setRegenOpen] = useState(false);
  const done = () => queryClient.invalidateQueries({ queryKey: ['me', 'mfa'] });
  if (status.isPending) return <Loading rows={2} />;
  if (status.error) return <QueryState error={status.error} retry={() => void status.refetch()} />;
  const data = status.data!;
  return (
    <section className="settings-panel">
      <div className="settings-title">
        <div>
          <h3>Two-factor authentication</h3>
          <p className="muted">
            Add a second step with an authenticator app (Google Authenticator, Authy, 1Password and similar).
          </p>
        </div>
        <Pill tone={data.enabled ? 'lime' : data.requiredForStaff ? 'orange' : 'default'}>
          {data.enabled ? 'Enabled' : data.requiredForStaff ? 'Required for staff' : 'Off'}
        </Pill>
      </div>
      {data.enabled ? (
        <>
          {codes && <RecoveryCodes codes={codes} />}
          <p className="muted">
            Enabled {date(data.enabledAt)} · {data.recoveryCodesLeft} recovery codes left.
          </p>
          <div className="heading-action">
            <button
              className="button button-outline button-small"
              type="button"
              onClick={() => setRegenOpen(true)}
            >
              New recovery codes
            </button>
            <button
              className="button button-outline button-small"
              type="button"
              onClick={() => setDisableOpen(true)}
            >
              Turn off 2FA
            </button>
          </div>
        </>
      ) : codes ? (
        <>
          <RecoveryCodes codes={codes} />
          <button
            className="button button-primary"
            type="button"
            onClick={() => {
              setCodes(null);
              void done();
            }}
          >
            Done
          </button>
        </>
      ) : !setup ? (
        <ValidatedForm
          schema={mfaSetupSchema}
          defaultValues={{ password: '' }}
          submitLabel="Start setup"
          submit={async (values) => {
            const result = await api<MfaSetupDto>('/me/mfa/setup', { method: 'POST', body: values });
            setSetup(result);
          }}
        >
          {(form) => (
            <label className="field">
              <span>Confirm your password</span>
              <input type="password" {...form.register('password')} autoComplete="current-password" />
              <FieldError id="mfa-password-error" message={form.formState.errors.password?.message} />
            </label>
          )}
        </ValidatedForm>
      ) : (
        <>
          <p>
            Add a new account in your authenticator app with this key, then enter the 6-digit code it shows.
          </p>
          <div className="mfa-secret">
            <code>{setup.secret}</code>
          </div>
          <ValidatedForm
            schema={mfaVerifySchema}
            defaultValues={{ code: '' }}
            submitLabel="Enable 2FA"
            submit={async (values) => {
              const result = await api<{ enabled: true; recoveryCodes: string[] }>('/me/mfa/verify', {
                method: 'POST',
                body: values,
              });
              setSetup(null);
              setCodes(result.recoveryCodes);
              toast('Two-factor authentication is on.', 'success');
              await done();
            }}
          >
            {(form) => (
              <label className="field">
                <span>6-digit code</span>
                <input
                  {...form.register('code')}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                />
                <FieldError id="mfa-code-error" message={form.formState.errors.code?.message} />
              </label>
            )}
          </ValidatedForm>
        </>
      )}
      <ConfirmDialog
        open={disableOpen}
        onClose={() => setDisableOpen(false)}
        title="Turn off two-factor authentication?"
        label="Turn off 2FA"
        pending={false}
        hideConfirm
        onConfirm={() => {
          setDisableOpen(false);
          setCodes(null);
        }}
      >
        <ValidatedForm
          schema={mfaDisableSchema}
          defaultValues={{ password: '', code: '' }}
          submitLabel="Confirm and turn off"
          submit={async (values) => {
            await api('/me/mfa/disable', { method: 'POST', body: values });
            toast('Two-factor authentication is off.', 'success');
            setDisableOpen(false);
            await done();
          }}
        >
          {(form) => (
            <>
              <label className="field">
                <span>Password</span>
                <input type="password" {...form.register('password')} autoComplete="current-password" />
                <FieldError id="mfa-off-pass-error" message={form.formState.errors.password?.message} />
              </label>
              <label className="field">
                <span>Authenticator code</span>
                <input {...form.register('code')} inputMode="numeric" autoComplete="one-time-code" />
                <FieldError id="mfa-off-code-error" message={form.formState.errors.code?.message} />
              </label>
            </>
          )}
        </ValidatedForm>
      </ConfirmDialog>
      <ConfirmDialog
        open={regenOpen}
        onClose={() => setRegenOpen(false)}
        title="Generate new recovery codes?"
        label="Generate codes"
        pending={false}
        hideConfirm
        onConfirm={() => setRegenOpen(false)}
      >
        <ValidatedForm
          schema={mfaDisableSchema}
          defaultValues={{ password: '', code: '' }}
          submitLabel="Generate new codes"
          submit={async (values) => {
            const result = await api<{ recoveryCodes: string[] }>('/me/mfa/recovery-codes', {
              method: 'POST',
              body: values,
            });
            setRegenOpen(false);
            setCodes(result.recoveryCodes);
            await done();
          }}
        >
          {(form) => (
            <>
              <label className="field">
                <span>Password</span>
                <input type="password" {...form.register('password')} autoComplete="current-password" />
                <FieldError id="mfa-regen-pass-error" message={form.formState.errors.password?.message} />
              </label>
              <label className="field">
                <span>Authenticator code</span>
                <input {...form.register('code')} inputMode="numeric" autoComplete="one-time-code" />
                <FieldError id="mfa-regen-code-error" message={form.formState.errors.code?.message} />
              </label>
            </>
          )}
        </ValidatedForm>
      </ConfirmDialog>
    </section>
  );
}

/* ============================================================== Coach */
interface ChatMessage {
  role: 'user' | 'coach';
  text: string;
}

export function CoachWidget({ programSlug, lessonSlug }: { programSlug?: string; lessonSlug?: string }) {
  const session = useSession();
  const status = useQuery({
    queryKey: ['billing', 'status'],
    queryFn: () => api<BillingStatusDto>('/billing/status'),
    enabled: Boolean(session.user),
  });
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const ask = useMutation({
    mutationFn: (message: string) =>
      api<CoachReplyDto>('/coach/messages', {
        method: 'POST',
        body: coachMessageSchema.parse({ message, programSlug, lessonSlug }),
      }),
    onSuccess: (reply) => {
      setMessages((current) => [...current, { role: 'coach', text: reply.reply }]);
      setRemaining(reply.remainingToday);
      setError(null);
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : 'The coach is unavailable right now.');
    },
  });
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages, open]);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [open]);
  if (!session.user || !status.data?.coachEnabled) return null;
  const send = () => {
    const message = text.trim();
    if (message.length < 2 || ask.isPending) return;
    setMessages((current) => [...current, { role: 'user', text: message }]);
    setText('');
    ask.mutate(message);
  };
  return (
    <>
      <button
        className="coach-launch"
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label="Ask the AI learning coach"
      >
        <span aria-hidden="true">✦</span> Ask the coach
      </button>
      {open && (
        <div className="coach-panel" role="dialog" aria-label="AI learning coach" aria-modal="false">
          <div className="coach-panel-head">
            <strong>AI learning coach</strong>
            <button
              type="button"
              className="button button-outline button-small"
              onClick={() => setOpen(false)}
              aria-label="Close coach"
            >
              Close
            </button>
          </div>
          <div className="coach-thread" ref={listRef} aria-live="polite">
            {!messages.length && (
              <div className="coach-msg coach">
                <Markdown content="Hi! I can explain a concept, suggest practice or help you plan a project for this lesson. What are you working on? I can't see your answers or make decisions about your credentials." />
              </div>
            )}
            {messages.map((message, index) => (
              <div key={index} className={`coach-msg ${message.role}`}>
                {message.role === 'coach' ? <Markdown content={message.text} /> : <p>{message.text}</p>}
              </div>
            ))}
            {ask.isPending && <p className="muted">Thinking…</p>}
            {error && (
              <p className="form-alert" role="alert">
                {error}
              </p>
            )}
          </div>
          {remaining !== null && <small className="muted">{remaining} messages left today</small>}
          <form
            className="coach-form"
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
          >
            <label className="sr-only" htmlFor="coach-input">
              Message
            </label>
            <textarea
              id="coach-input"
              value={text}
              onChange={(event) => setText(event.target.value)}
              maxLength={1500}
              rows={2}
              placeholder="Ask about this lesson…"
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  send();
                }
              }}
            />
            <button
              className="button button-primary button-small"
              type="submit"
              disabled={ask.isPending || text.trim().length < 2}
            >
              Send
            </button>
          </form>
        </div>
      )}
    </>
  );
}
