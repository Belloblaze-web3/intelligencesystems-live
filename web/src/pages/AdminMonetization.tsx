import '../admin-monetization.css';
import { useDeferredValue, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {
  adminOrganizationCreateSchema,
  cohortEnrollSchema,
  cohortUpsertSchema,
  invoiceCreateSchema,
  organizationStatusSchema,
  placementCompleteSchema,
  placementCreateSchema,
  refundOrderSchema,
  usdtReviewSchema,
  type AdminCohortDto,
  type AdminOrderDto,
  type AdminOrganizationDto,
  type AdminRefundDto,
  type AdminUsdtPaymentDto,
  type B2bInvoiceDto,
  type FunnelDto,
  type PageDto,
  type PlacementDto,
  type ProgramSummaryDto,
  type RevenueDto,
  type StripeEventDto,
  type UsdtPaymentDto,
} from '@shared/api';
import { COHORT_DEFAULT_PRICE_CENTS, COHORT_SCHOLARSHIP_SHARE } from '@shared/pricing';
import { emailSchema } from '@shared/validation';
import { api } from '../api/client';
import { useToast } from '../contexts';
import { date, money, relative, titleCase } from '../lib/format';
import {
  ConfirmDialog,
  EmptyState,
  Eyebrow,
  FieldError,
  Loading,
  Markdown,
  PageHeading,
  Pagination,
  Pill,
  QueryState,
  ValidatedForm,
} from '../components/ui';

/* Local copies follow the existing AdminTables interaction and query conventions. */
function usePaged<T>(key: string, path: string, query: Record<string, string | number>) {
  const search = new URLSearchParams(
    Object.entries(query)
      .filter(([, value]) => value !== '')
      .map(([key, value]) => [key, String(value)]),
  );
  return useQuery({
    queryKey: ['admin', key, Object.fromEntries(search)],
    queryFn: () => api<PageDto<T> | T[]>(`${path}?${search}`),
    placeholderData: (previous) => previous,
  });
}

function pageOf<T>(
  data: PageDto<T> | T[] | undefined,
  page: number,
  pageSize: number,
  predicate?: (item: T) => boolean,
): PageDto<T> | undefined {
  if (!data) return undefined;
  if (!Array.isArray(data)) return data;
  const items = predicate ? data.filter(predicate) : data;
  return {
    items: items.slice((page - 1) * pageSize, page * pageSize),
    total: items.length,
    page,
    pageSize,
  };
}

type TabOption = { value: string; label: string };
function Tabs({
  id,
  label,
  options,
  value,
  onChange,
}: {
  id: string;
  label: string;
  options: readonly TabOption[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="editor-tabs mon-tabs" role="tablist" aria-label={label}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value || 'all'}
            id={`${id}-tab-${option.value || 'all'}`}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={`${id}-panel-${value || 'all'}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => {
              let next: number | undefined;
              const index = options.findIndex((item) => item.value === value);
              if (event.key === 'ArrowRight') next = (index + 1) % options.length;
              if (event.key === 'ArrowLeft') next = (index - 1 + options.length) % options.length;
              if (event.key === 'Home') next = 0;
              if (event.key === 'End') next = options.length - 1;
              if (next === undefined) return;
              event.preventDefault();
              const target = options[next];
              onChange(target.value);
              document.getElementById(`${id}-tab-${target.value || 'all'}`)?.focus();
            }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function RecordTable<T>({
  data,
  columns,
  label,
  children,
  onPage,
}: {
  data: PageDto<T>;
  columns: string[];
  label: string;
  children: ReactNode;
  onPage: (page: number) => void;
}) {
  return (
    <>
      {data.total === 0 ? (
        <EmptyState title="No records in this view.">
          <p>Try another filter or return later when new activity arrives.</p>
        </EmptyState>
      ) : (
        <div className="table-wrap">
          <table>
            <caption className="sr-only">{label}</caption>
            <thead>
              <tr>
                {columns.map((column) => (
                  <th key={column} scope="col">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>{children}</tbody>
          </table>
        </div>
      )}
      <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={onPage} />
    </>
  );
}

function statusTone(status: string) {
  if (['approved', 'paid', 'completed', 'confirmed', 'enrolling', 'running', 'active'].includes(status)) {
    return 'lime';
  }
  if (['pending', 'failed', 'rejected', 'suspended', 'cancelled', 'terminated', 'expired'].includes(status)) {
    return 'orange';
  }
  if (['submitted', 'refunded', 'open'].includes(status)) return 'cyan';
  return 'default';
}

function DialogBody({ children }: { children: ReactNode }) {
  return <div className="mon-dialog">{children}</div>;
}

/* ------------------------------------------------------------------ billing */
export function AdminBilling() {
  const [tab, setTab] = useState('revenue');
  const revenue = useQuery({
    queryKey: ['admin', 'revenue'],
    queryFn: () => api<RevenueDto>('/admin/revenue'),
  });
  const tabs = [
    { value: 'revenue', label: 'Revenue' },
    { value: 'orders', label: 'Orders & refunds' },
    { value: 'stripe', label: 'Stripe webhooks' },
    { value: 'funnel', label: 'Funnel' },
  ];
  return (
    <>
      <PageHeading
        eyebrow="Billing & growth"
        title={
          <>
            Revenue, <span className="mon-heading-accent">clearly accounted for.</span>
          </>
        }
        description="Understand income, review payment records and keep the learning growth funnel visible."
      />
      <div className="mon-page">
        <Tabs id="mon-billing" label="Billing views" options={tabs} value={tab} onChange={setTab} />
        {revenue.data && !revenue.data.paymentsEnabled && (
          <div className="notice mon-warning mon-billing-warning" role="status">
            Stripe is not configured. Learners can still use free programs; USDT payments are reviewed
            manually.
          </div>
        )}
        {tab === 'revenue' && (
          <div
            id="mon-billing-panel-revenue"
            role="tabpanel"
            aria-labelledby="mon-billing-tab-revenue"
            tabIndex={0}
          >
            <BillingRevenue />
          </div>
        )}
        {tab === 'orders' && (
          <div
            id="mon-billing-panel-orders"
            role="tabpanel"
            aria-labelledby="mon-billing-tab-orders"
            tabIndex={0}
          >
            <BillingOrders />
          </div>
        )}
        {tab === 'stripe' && (
          <div
            id="mon-billing-panel-stripe"
            role="tabpanel"
            aria-labelledby="mon-billing-tab-stripe"
            tabIndex={0}
          >
            <StripeEvents />
          </div>
        )}
        {tab === 'funnel' && (
          <div
            id="mon-billing-panel-funnel"
            role="tabpanel"
            aria-labelledby="mon-billing-tab-funnel"
            tabIndex={0}
          >
            <LearningFunnel />
          </div>
        )}
      </div>
    </>
  );
}

function BillingRevenue() {
  const query = useQuery({
    queryKey: ['admin', 'revenue'],
    queryFn: () => api<RevenueDto>('/admin/revenue'),
  });
  if (query.isPending) return <Loading />;
  if (query.error) return <QueryState error={query.error} retry={() => void query.refetch()} />;
  const revenue = query.data;
  if (!revenue) return null;
  const stats = [
    {
      label: 'Gross revenue',
      value: money(revenue.grossCents, revenue.currency),
      note: 'Program and cohort orders',
    },
    { label: 'Refunded', value: money(revenue.refundedCents, revenue.currency), note: 'Completed refunds' },
    { label: 'Tax', value: money(revenue.taxCents, revenue.currency), note: 'Tax recorded on orders' },
    {
      label: 'Net revenue',
      value: money(revenue.netCents, revenue.currency),
      note: 'Gross less refunds and tax',
    },
    { label: 'Paid orders', value: revenue.paidOrders.toLocaleString(), note: 'Paid and refunded checkouts' },
    { label: 'Active Pro', value: revenue.activePro.toLocaleString(), note: 'Current Pro subscriptions' },
    {
      label: 'Pro MRR',
      value: money(revenue.proMrrCents, revenue.currency),
      note: 'Normalized monthly recurring revenue',
    },
    {
      label: 'Employer invoiced',
      value: money(revenue.employerInvoicedCents, revenue.currency),
      note: 'Open and paid B2B invoices',
    },
    {
      label: 'Employer paid',
      value: money(revenue.employerPaidCents, revenue.currency),
      note: 'Paid B2B invoices',
    },
    {
      label: 'Stipends committed',
      value: money(revenue.stipendsCommittedCents, revenue.currency),
      note: 'Open sponsored internship roles',
    },
    {
      label: 'Scholarship seats',
      value: revenue.scholarshipSeats.toLocaleString(),
      note: 'Enrolling and running cohorts',
    },
  ];
  const maximum = Math.max(0, ...revenue.revenueByDay.map((day) => day.cents));
  return (
    <div className="mon-stack">
      <div className="admin-stats-grid mon-stats">
        {stats.map((stat) => (
          <div className="admin-stat-card mon-stat-card" key={stat.label}>
            <div className="admin-stat-top">
              <span>{stat.label}</span>
            </div>
            <strong>{stat.value}</strong>
            <small>{stat.note}</small>
            <span className="stat-glow" aria-hidden="true" />
          </div>
        ))}
      </div>
      <section className="admin-panel mon-section">
        <div className="mon-section-head">
          <div>
            <Eyebrow>Last 30 days</Eyebrow>
            <h2>Revenue over time</h2>
          </div>
          <small>Daily gross order totals</small>
        </div>
        {!revenue.revenueByDay.length ? (
          <EmptyState title="No daily revenue to display yet." />
        ) : (
          <div className="mon-chart-scroll">
            <div className="mon-chart" role="group" aria-label="Daily gross revenue for the last 30 days">
              {revenue.revenueByDay.map((day) => {
                const label = `${day.date}: ${money(day.cents, revenue.currency)}`;
                const height = maximum > 0 ? Math.max(0, Math.min(100, (day.cents / maximum) * 100)) : 0;
                return (
                  <div className="mon-bar-item" key={day.date} role="img" aria-label={label} title={label}>
                    <span className="mon-bar-value" aria-hidden="true">
                      {money(day.cents, revenue.currency)}
                    </span>
                    <div className="mon-bar-track" aria-hidden="true">
                      <span className="mon-bar-fill" style={{ height: `${height}%` }} />
                    </div>
                    <span className="mon-bar-label" aria-hidden="true">
                      {day.date.slice(5)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>
      <div className="mon-split">
        <section className="admin-panel mon-section">
          <div className="mon-section-head">
            <h2>Revenue by kind</h2>
          </div>
          {!revenue.revenueByKind.length ? (
            <EmptyState title="No revenue breakdown yet." />
          ) : (
            <div className="table-wrap">
              <table>
                <caption className="sr-only">Gross revenue by order kind</caption>
                <thead>
                  <tr>
                    <th scope="col">Kind</th>
                    <th scope="col">Gross</th>
                  </tr>
                </thead>
                <tbody>
                  {revenue.revenueByKind.map((kind) => (
                    <tr key={kind.kind}>
                      <td>{titleCase(kind.kind)}</td>
                      <td>{money(kind.cents, revenue.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <section className="admin-panel mon-section">
          <div className="mon-section-head">
            <h2>Recent orders</h2>
            <small>Latest records returned</small>
          </div>
          {!revenue.recentOrders.length ? (
            <EmptyState title="No recent orders yet." />
          ) : (
            <div className="table-wrap">
              <table>
                <caption className="sr-only">Recent billing orders</caption>
                <thead>
                  <tr>
                    <th scope="col">Learner</th>
                    <th scope="col">Order</th>
                    <th scope="col">Amount</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {revenue.recentOrders.map((order) => (
                    <tr key={order.id}>
                      <td>
                        <strong>{order.user?.name ?? 'Unavailable'}</strong>
                        <small>{order.user?.email}</small>
                      </td>
                      <td>{order.description}</td>
                      <td>{money(order.amountCents, order.currency)}</td>
                      <td>
                        <Pill tone={statusTone(order.status)}>{titleCase(order.status)}</Pill>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function BillingOrders() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [kind, setKind] = useState('');
  const [q, setQ] = useState('');
  const search = useDeferredValue(q);
  const [refund, setRefund] = useState<AdminOrderDto | null>(null);
  const query = usePaged<AdminOrderDto>('orders', '/admin/orders', {
    page,
    pageSize: 20,
    status,
    kind,
    q: search,
  });
  return (
    <div className="mon-stack">
      <div className="admin-panel mon-section">
        <div className="mon-section-head">
          <h2>Orders</h2>
          <small>Review receipts and refunds</small>
        </div>
        <div className="admin-table-toolbar mon-toolbar">
          <label className="field mon-search-field">
            <span>Search orders</span>
            <input
              type="search"
              value={q}
              onChange={(event) => {
                setQ(event.target.value);
                setPage(1);
              }}
              placeholder="Learner, email or order"
            />
          </label>
          <div>
            <label className="field mon-compact-field">
              <span>Status</span>
              <select
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">All statuses</option>
                {['pending', 'paid', 'failed', 'refunded', 'cancelled'].map((value) => (
                  <option key={value} value={value}>
                    {titleCase(value)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field mon-compact-field">
              <span>Kind</span>
              <select
                value={kind}
                onChange={(event) => {
                  setKind(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">All kinds</option>
                <option value="program">Programs</option>
                <option value="cohort">Cohorts</option>
              </select>
            </label>
          </div>
        </div>
        {query.isPending ? (
          <Loading />
        ) : query.error ? (
          <QueryState error={query.error} retry={() => void query.refetch()} />
        ) : (
          query.data && (
            <RecordTable
              data={pageOf(query.data, page, 20)!}
              onPage={setPage}
              columns={['Learner / order', 'Description', 'Amount', 'Status', 'Created', 'Receipt', 'Refund']}
              label="Billing orders"
            >
              {pageOf(query.data, page, 20)!.items.map((order) => (
                <tr key={order.id}>
                  <td>
                    <strong>{order.user?.name ?? 'User unavailable'}</strong>
                    <small>{order.user?.email ?? order.id.slice(0, 8)}</small>
                    <small>{titleCase(order.kind)} order</small>
                  </td>
                  <td>{order.description}</td>
                  <td>
                    {money(order.amountCents, order.currency)}
                    {order.refundedCents > 0 && (
                      <small>Refunded: {money(order.refundedCents, order.currency)}</small>
                    )}
                    {order.taxCents > 0 && <small>Tax: {money(order.taxCents, order.currency)}</small>}
                  </td>
                  <td>
                    <Pill tone={statusTone(order.status)}>{titleCase(order.status)}</Pill>
                  </td>
                  <td>
                    {date(order.createdAt, true)}
                    <small>{relative(order.createdAt)}</small>
                  </td>
                  <td>
                    {order.receiptUrl ? (
                      <a href={order.receiptUrl} target="_blank" rel="noopener noreferrer">
                        Receipt
                      </a>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>
                    {order.refundable && (
                      <button
                        type="button"
                        className="button button-outline button-small"
                        aria-label={`Refund order ${order.description}`}
                        onClick={() => setRefund(order)}
                      >
                        Refund
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </RecordTable>
          )
        )}
      </div>
      <BillingRefunds />
      <ConfirmDialog
        open={!!refund}
        title="Refund this order?"
        hideConfirm
        label="Close"
        onClose={() => setRefund(null)}
        onConfirm={() => undefined}
      >
        {refund && <RefundOrderForm key={refund.id} order={refund} onSaved={() => setRefund(null)} />}
      </ConfirmDialog>
    </div>
  );
}

function BillingRefunds() {
  const query = useQuery({
    queryKey: ['admin', 'refunds'],
    queryFn: () => api<AdminRefundDto[]>('/admin/refunds'),
  });
  return (
    <section className="admin-panel mon-section">
      <div className="mon-section-head">
        <h2>Refund history</h2>
        <small>Latest 200 refund records</small>
      </div>
      {query.isPending ? (
        <Loading rows={2} />
      ) : query.error ? (
        <QueryState error={query.error} retry={() => void query.refetch()} />
      ) : !query.data?.length ? (
        <EmptyState title="No refunds recorded." />
      ) : (
        <div className="table-wrap">
          <table>
            <caption className="sr-only">Refund history</caption>
            <thead>
              <tr>
                <th scope="col">Learner</th>
                <th scope="col">Order</th>
                <th scope="col">Amount</th>
                <th scope="col">Status</th>
                <th scope="col">Reason</th>
                <th scope="col">Created</th>
                <th scope="col">Processed</th>
              </tr>
            </thead>
            <tbody>
              {query.data.map((refund) => (
                <tr key={refund.id}>
                  <td>
                    <strong>{refund.user?.name ?? 'Unavailable'}</strong>
                    <small>{refund.user?.email}</small>
                  </td>
                  <td className="mon-code">{refund.orderId.slice(0, 8)}</td>
                  <td>{money(refund.amountCents)}</td>
                  <td>
                    <Pill tone={statusTone(refund.status)}>{titleCase(refund.status)}</Pill>
                  </td>
                  <td className="mon-reason">{refund.reason}</td>
                  <td>{date(refund.createdAt, true)}</td>
                  <td>{date(refund.processedAt, true)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function RefundOrderForm({ order, onSaved }: { order: AdminOrderDto; onSaved: () => void }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const remaining = order.amountCents - order.refundedCents;
  const schema = z.object({
    amountCents: z
      .number()
      .int('Use at most two decimal places.')
      .min(1, 'Enter a positive amount.')
      .max(remaining, 'The refund cannot exceed the remaining amount.')
      .optional(),
    reason: refundOrderSchema.shape.reason,
  });
  const mutation = useMutation({
    mutationFn: (values: z.output<typeof schema>) =>
      api<{ ok: boolean; refundedCents: number }>(`/admin/orders/${order.id}/refund`, {
        method: 'POST',
        body: values,
      }),
    onSuccess: async () => {
      toast('Refund processed', 'success');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'orders'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'refunds'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'revenue'] }),
      ]);
      onSaved();
    },
  });
  return (
    <DialogBody>
      <h3>{order.description}</h3>
      <p>
        Paid: {money(order.amountCents, order.currency)} · Already refunded:{' '}
        {money(order.refundedCents, order.currency)}
      </p>
      <p>
        Remaining refundable: <strong>{money(remaining, order.currency)}</strong>
      </p>
      <ValidatedForm
        schema={schema}
        defaultValues={{ amountCents: undefined, reason: '' }}
        submitLabel="Process refund"
        submit={async (values) => {
          await mutation.mutateAsync(values);
        }}
      >
        {(form) => (
          <div className="form-grid">
            <label className="field span-two">
              <span>Amount ({order.currency}, optional)</span>
              <input
                type="number"
                inputMode="decimal"
                min="0.01"
                max={(remaining / 100).toFixed(2)}
                step="0.01"
                placeholder={`${(remaining / 100).toFixed(2)} — full refund`}
                {...form.register('amountCents', {
                  setValueAs: (value: string) => (value === '' ? undefined : Math.round(Number(value) * 100)),
                })}
              />
              <FieldError id="mon-refund-amount-error" message={form.formState.errors.amountCents?.message} />
              <small>Leave blank for a full refund of the remaining balance.</small>
            </label>
            <label className="field span-two">
              <span>Refund reason</span>
              <textarea rows={3} minLength={3} maxLength={300} {...form.register('reason')} />
              <FieldError id="mon-refund-reason-error" message={form.formState.errors.reason?.message} />
            </label>
          </div>
        )}
      </ValidatedForm>
    </DialogBody>
  );
}

interface ReconcileSummary {
  checked: number;
  updated: number;
  mismatches?: { orderId: string; status: string; expected: string }[];
}

function StripeEvents() {
  const { toast, apiError } = useToast();
  const queryClient = useQueryClient();
  const [summary, setSummary] = useState<ReconcileSummary | null>(null);
  const revenue = useQuery({
    queryKey: ['admin', 'revenue'],
    queryFn: () => api<RevenueDto>('/admin/revenue'),
  });
  const query = useQuery({
    queryKey: ['admin', 'stripe-events'],
    queryFn: () => api<StripeEventDto[]>('/admin/stripe/events'),
  });
  const reconcile = useMutation({
    mutationFn: () => api<ReconcileSummary>('/admin/stripe/reconcile', { method: 'POST' }),
    onSuccess: async (result) => {
      setSummary(result);
      toast(`Reconciliation checked ${result.checked} orders, ${result.updated} updated`, 'success');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'stripe-events'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'orders'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'revenue'] }),
      ]);
    },
    onError: apiError,
  });
  return (
    <div className="mon-stack">
      <div className="admin-table-toolbar mon-toolbar">
        <p>Webhook delivery and processing audit log. Latest 50 events.</p>
        <button
          type="button"
          className="button button-primary button-small"
          disabled={!revenue.data?.paymentsEnabled || reconcile.isPending}
          onClick={() => reconcile.mutate()}
        >
          {reconcile.isPending ? 'Checking…' : 'Reconcile last 30 days'}
        </button>
      </div>
      {revenue.error && <QueryState error={revenue.error} retry={() => void revenue.refetch()} />}
      {!revenue.data?.paymentsEnabled && !revenue.isPending && (
        <p className="mon-note">Stripe must be configured before reconciliation is available.</p>
      )}
      {summary && (
        <section className="admin-panel mon-section">
          <div className="mon-section-head">
            <h2>Last reconciliation</h2>
            <Pill tone="cyan">Read-only check</Pill>
          </div>
          <p>
            Checked {summary.checked} orders · {summary.updated} updated · {summary.mismatches?.length ?? 0}{' '}
            mismatches returned.
          </p>
          <p className="mon-note">
            This check does not change orders. Use the reconciliation job to apply corrections.
          </p>
          {!!summary.mismatches?.length && (
            <div className="table-wrap mon-gap-top">
              <table>
                <caption className="sr-only">
                  Orders whose Stripe status differs from the local record
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Order ID</th>
                    <th scope="col">Current status</th>
                    <th scope="col">Expected status</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.mismatches.map((item) => (
                    <tr key={item.orderId}>
                      <td className="mon-code">{item.orderId.slice(0, 8)}</td>
                      <td>{titleCase(item.status)}</td>
                      <td>{titleCase(item.expected)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
      <section className="admin-panel mon-section">
        <div className="mon-section-head">
          <h2>Stripe webhook events</h2>
          <small>Newest first</small>
        </div>
        {query.isPending ? (
          <Loading />
        ) : query.error ? (
          <QueryState error={query.error} retry={() => void query.refetch()} />
        ) : !query.data?.length ? (
          <EmptyState title="No Stripe webhook events recorded." />
        ) : (
          <div className="table-wrap">
            <table>
              <caption className="sr-only">Stripe webhook event log</caption>
              <thead>
                <tr>
                  <th scope="col">Event</th>
                  <th scope="col">Type</th>
                  <th scope="col">Processed</th>
                  <th scope="col">Created</th>
                  <th scope="col">Error</th>
                </tr>
              </thead>
              <tbody>
                {query.data.map((event) => (
                  <tr key={event.id}>
                    <td className="mon-code" title={event.id}>
                      {event.id.slice(0, 16)}
                    </td>
                    <td>{event.type}</td>
                    <td>
                      {event.processedAt ? (
                        date(event.processedAt, true)
                      ) : (
                        <Pill tone="orange">Not processed</Pill>
                      )}
                    </td>
                    <td>{date(event.createdAt, true)}</td>
                    <td>
                      {event.error ? (
                        <details className="mon-error-details">
                          <summary>Review error</summary>
                          <p>{event.error}</p>
                        </details>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function LearningFunnel() {
  const [days, setDays] = useState(30);
  const query = useQuery({
    queryKey: ['admin', 'funnel', days],
    queryFn: () => api<FunnelDto>(`/admin/analytics/funnel?days=${days}`),
  });
  const firstStep = Math.max(1, query.data?.funnel[0]?.users ?? 0);
  return (
    <div className="mon-stack">
      <div className="admin-table-toolbar mon-toolbar">
        <p>Aggregate learning events only. This view contains no personal data.</p>
        <label className="field mon-compact-field">
          <span>Time window</span>
          <select value={days} onChange={(event) => setDays(Number(event.target.value))}>
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
          </select>
        </label>
      </div>
      {query.isPending ? (
        <Loading />
      ) : query.error ? (
        <QueryState error={query.error} retry={() => void query.refetch()} />
      ) : (
        query.data && (
          <>
            <section className="admin-panel mon-section">
              <div className="mon-section-head">
                <h2>Learning funnel</h2>
                <Pill tone="cyan">{query.data.signups.toLocaleString()} signups</Pill>
              </div>
              {!query.data.funnel.length ? (
                <EmptyState title="No funnel steps returned for this window." />
              ) : (
                <div className="mon-funnel" role="group" aria-label="Learning funnel users by step">
                  {query.data.funnel.map((step) => {
                    const width = Math.max(0, Math.min(100, (step.users / firstStep) * 100));
                    return (
                      <div className="mon-funnel-row" key={step.step}>
                        <span className="mon-funnel-label">{titleCase(step.step)}</span>
                        <div
                          className="mon-funnel-track"
                          role="img"
                          aria-label={`${titleCase(step.step)}: ${step.users.toLocaleString()} users`}
                        >
                          <span
                            className="mon-funnel-fill"
                            style={{ width: `${width}%` }}
                            aria-hidden="true"
                          />
                        </div>
                        <strong>{step.users.toLocaleString()}</strong>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
            <section className="admin-panel mon-section">
              <div className="mon-section-head">
                <h2>Events</h2>
                <small>{query.data.days}-day window</small>
              </div>
              {!query.data.events.length ? (
                <EmptyState title="No events recorded for this window." />
              ) : (
                <div className="table-wrap">
                  <table>
                    <caption className="sr-only">Recorded learning event counts</caption>
                    <thead>
                      <tr>
                        <th scope="col">Event</th>
                        <th scope="col">Count</th>
                      </tr>
                    </thead>
                    <tbody>
                      {query.data.events.map((event) => (
                        <tr key={event.name}>
                          <td>{titleCase(event.name)}</td>
                          <td>{event.count.toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ partners */
export function AdminPartners() {
  const [tab, setTab] = useState('organizations');
  const [createSponsor, setCreateSponsor] = useState(false);
  const [invoiceTarget, setInvoiceTarget] = useState<string | undefined>(undefined);
  const tabs = [
    { value: 'organizations', label: 'Organisations' },
    { value: 'placements', label: 'Placements' },
    { value: 'invoices', label: 'Invoices' },
  ];
  return (
    <>
      <PageHeading
        eyebrow="Partner operations"
        title={
          <>
            Partners, <span className="mon-heading-accent">placements & payments.</span>
          </>
        }
        description="Approve organisations, confirm internship placements and keep partner invoices in order."
        action={
          <button type="button" className="button button-primary" onClick={() => setCreateSponsor(true)}>
            Create sponsor <span aria-hidden="true">+</span>
          </button>
        }
      />
      <div className="mon-page">
        <Tabs id="mon-partners" label="Partner views" options={tabs} value={tab} onChange={setTab} />
        {tab === 'organizations' && (
          <div
            id="mon-partners-panel-organizations"
            role="tabpanel"
            aria-labelledby="mon-partners-tab-organizations"
            tabIndex={0}
          >
            <PartnerOrganizations onCreateInvoice={(organization) => setInvoiceTarget(organization.id)} />
          </div>
        )}
        {tab === 'placements' && (
          <div
            id="mon-partners-panel-placements"
            role="tabpanel"
            aria-labelledby="mon-partners-tab-placements"
            tabIndex={0}
          >
            <PartnerPlacements />
          </div>
        )}
        {tab === 'invoices' && (
          <div
            id="mon-partners-panel-invoices"
            role="tabpanel"
            aria-labelledby="mon-partners-tab-invoices"
            tabIndex={0}
          >
            <PartnerInvoices onCreateInvoice={() => setInvoiceTarget('')} />
          </div>
        )}
        {createSponsor && <CreateSponsorDialog onClose={() => setCreateSponsor(false)} />}
        {invoiceTarget !== undefined && (
          <CreateInvoiceDialog organizationId={invoiceTarget} onClose={() => setInvoiceTarget(undefined)} />
        )}
      </div>
    </>
  );
}

function PartnerOrganizations({
  onCreateInvoice,
}: {
  onCreateInvoice: (organization: AdminOrganizationDto) => void;
}) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [manage, setManage] = useState<AdminOrganizationDto | null>(null);
  const search = useDeferredValue(q);
  const { toast, apiError } = useToast();
  const queryClient = useQueryClient();
  const query = usePaged<AdminOrganizationDto>('organizations', '/admin/organizations', {
    page,
    pageSize: 20,
    status,
    q: search,
  });
  const updateStatus = useMutation({
    mutationFn: ({ id, status: nextStatus }: { id: string; status: 'approved' | 'suspended' | 'pending' }) =>
      api<{ ok: boolean; status: string }>(`/admin/organizations/${id}`, {
        method: 'PATCH',
        body: { status: nextStatus },
      }),
    onSuccess: async () => {
      toast('Organisation status updated.', 'success');
      await queryClient.invalidateQueries({ queryKey: ['admin', 'organizations'] });
    },
    onError: apiError,
  });
  const tabs = [
    { value: '', label: 'All' },
    { value: 'pending', label: 'Pending' },
    { value: 'approved', label: 'Approved' },
    { value: 'suspended', label: 'Suspended' },
  ];
  const data = pageOf(query.data, page, 20);
  return (
    <div className="mon-stack">
      <Tabs
        id="mon-organizations"
        label="Organisation approval status"
        options={tabs}
        value={status}
        onChange={(value) => {
          setStatus(value);
          setPage(1);
        }}
      />
      <section className="admin-panel mon-section">
        <div className="admin-table-toolbar mon-toolbar">
          <label className="field mon-search-field">
            <span>Search organisations</span>
            <input
              type="search"
              value={q}
              onChange={(event) => {
                setQ(event.target.value);
                setPage(1);
              }}
              placeholder="Name or contact email"
            />
          </label>
        </div>
        {query.isPending ? (
          <Loading />
        ) : query.error ? (
          <QueryState error={query.error} retry={() => void query.refetch()} />
        ) : (
          data && (
            <RecordTable
              data={data}
              onPage={setPage}
              label="Partner organisations"
              columns={['Organisation', 'Kind / plan', 'Activity', 'Status', 'Created', 'Actions']}
            >
              {data.items.map((organization) => (
                <tr key={organization.id}>
                  <td>
                    <strong>{organization.name}</strong>
                    <small>{organization.contactEmail}</small>
                    <small>
                      {organization.country ?? 'Country not provided'} · /{organization.slug}
                    </small>
                    {organization.notes && (
                      <details>
                        <summary>Review notes</summary>
                        <p>{organization.notes}</p>
                      </details>
                    )}
                  </td>
                  <td>
                    {titleCase(organization.kind)}
                    <small>{titleCase(organization.plan)} plan</small>
                  </td>
                  <td>
                    {organization.openRoles} open roles
                    <small>{organization.openApplications} open applications</small>
                  </td>
                  <td>
                    <Pill tone={statusTone(organization.status)}>{titleCase(organization.status)}</Pill>
                  </td>
                  <td>{date(organization.createdAt)}</td>
                  <td>
                    <div className="mon-actions">
                      <button
                        type="button"
                        className="button button-outline button-small"
                        aria-label={`${organization.status === 'pending' ? 'Approve' : organization.status === 'approved' ? 'Suspend' : 'Reopen'} ${organization.name}`}
                        disabled={updateStatus.isPending}
                        onClick={() =>
                          updateStatus.mutate({
                            id: organization.id,
                            status:
                              organization.status === 'pending'
                                ? 'approved'
                                : organization.status === 'approved'
                                  ? 'suspended'
                                  : 'pending',
                          })
                        }
                      >
                        {organization.status === 'pending'
                          ? 'Approve'
                          : organization.status === 'approved'
                            ? 'Suspend'
                            : 'Reopen'}
                      </button>
                      <button
                        type="button"
                        className="button button-outline button-small"
                        onClick={() => setManage(organization)}
                      >
                        Manage
                      </button>
                      <button
                        type="button"
                        className="button button-outline button-small"
                        aria-label={`Create invoice for ${organization.name}`}
                        onClick={() => onCreateInvoice(organization)}
                      >
                        Invoice
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </RecordTable>
          )
        )}
      </section>
      {manage && (
        <ManageOrganizationDialog key={manage.id} organization={manage} onClose={() => setManage(null)} />
      )}
    </div>
  );
}

const createSponsorSchema = adminOrganizationCreateSchema.extend({
  ownerEmail: z.preprocess((value) => (value === '' ? undefined : value), emailSchema.optional()),
});

function CreateSponsorDialog({ onClose }: { onClose: () => void }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const create = useMutation({
    mutationFn: (values: z.output<typeof createSponsorSchema>) =>
      api<{ id: string; slug: string }>('/admin/organizations', { method: 'POST', body: values }),
    onSuccess: async () => {
      toast('Sponsor organisation created.', 'success');
      await queryClient.invalidateQueries({ queryKey: ['admin', 'organizations'] });
      onClose();
    },
  });
  return (
    <ConfirmDialog
      open
      title="Create sponsor organisation"
      hideConfirm
      label="Close"
      onClose={onClose}
      onConfirm={() => undefined}
    >
      <DialogBody>
        <ValidatedForm
          schema={createSponsorSchema}
          defaultValues={{
            name: '',
            kind: 'sponsor',
            contactEmail: '',
            website: '',
            descriptionMd: '',
            ownerEmail: undefined,
            notes: '',
          }}
          submitLabel="Create sponsor"
          submit={async (values) => {
            await create.mutateAsync(values);
          }}
        >
          {(form) => (
            <div className="form-grid">
              <label className="field span-two">
                <span>Organisation name</span>
                <input {...form.register('name')} maxLength={120} />
                <FieldError id="mon-sponsor-name-error" message={form.formState.errors.name?.message} />
              </label>
              <label className="field">
                <span>Organisation kind</span>
                <select {...form.register('kind')}>
                  <option value="sponsor">Sponsor</option>
                  <option value="employer">Employer</option>
                  <option value="corporate">Corporate</option>
                </select>
              </label>
              <label className="field">
                <span>Contact email</span>
                <input type="email" {...form.register('contactEmail')} autoComplete="email" />
                <FieldError
                  id="mon-sponsor-email-error"
                  message={form.formState.errors.contactEmail?.message}
                />
              </label>
              <label className="field">
                <span>Website (optional)</span>
                <input type="url" {...form.register('website')} placeholder="https://example.org" />
                <FieldError id="mon-sponsor-website-error" message={form.formState.errors.website?.message} />
              </label>
              <label className="field">
                <span>Owner email (optional)</span>
                <input type="email" {...form.register('ownerEmail')} autoComplete="email" />
                <FieldError
                  id="mon-sponsor-owner-error"
                  message={form.formState.errors.ownerEmail?.message}
                />
                <small>The account is added as the organisation owner.</small>
              </label>
              <label className="field span-two">
                <span>Description (Markdown)</span>
                <textarea rows={3} maxLength={4000} {...form.register('descriptionMd')} />
              </label>
              <label className="field span-two">
                <span>Internal notes</span>
                <textarea rows={3} maxLength={2000} {...form.register('notes')} />
              </label>
            </div>
          )}
        </ValidatedForm>
      </DialogBody>
    </ConfirmDialog>
  );
}

function ManageOrganizationDialog({
  organization,
  onClose,
}: {
  organization: AdminOrganizationDto;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const update = useMutation({
    mutationFn: (values: z.output<typeof organizationStatusSchema>) =>
      api<{ ok: boolean; status: string }>(`/admin/organizations/${organization.id}`, {
        method: 'PATCH',
        body: values,
      }),
    onSuccess: async () => {
      toast('Organisation settings saved.', 'success');
      await queryClient.invalidateQueries({ queryKey: ['admin', 'organizations'] });
      onClose();
    },
  });
  return (
    <ConfirmDialog
      open
      title={`Manage ${organization.name}`}
      hideConfirm
      label="Close"
      onClose={onClose}
      onConfirm={() => undefined}
    >
      <DialogBody>
        <ValidatedForm
          schema={organizationStatusSchema}
          defaultValues={{ status: organization.status, plan: organization.plan, notes: organization.notes }}
          submitLabel="Save organisation"
          submit={async (values) => {
            await update.mutateAsync(values);
          }}
        >
          {(form) => (
            <div className="form-grid">
              <label className="field">
                <span>Approval status</span>
                <select {...form.register('status')}>
                  <option value="pending">Pending</option>
                  <option value="approved">Approved</option>
                  <option value="suspended">Suspended</option>
                </select>
              </label>
              <label className="field">
                <span>Partner plan</span>
                <select {...form.register('plan')}>
                  <option value="free">Free</option>
                  <option value="posting">Posting</option>
                  <option value="talent">Talent</option>
                  <option value="corporate">Corporate</option>
                </select>
              </label>
              <label className="field span-two">
                <span>Review notes</span>
                <textarea rows={4} maxLength={2000} {...form.register('notes')} />
              </label>
            </div>
          )}
        </ValidatedForm>
        <p className="mon-note">
          Suspending an organisation closes its currently open roles. Historical placements and invoices are
          preserved.
        </p>
      </DialogBody>
    </ConfirmDialog>
  );
}

const optionalDate = (schema: z.ZodOptional<z.ZodString>) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema);
const placementFormSchema = placementCreateSchema
  .extend({
    startsOn: optionalDate(placementCreateSchema.shape.startsOn),
    endsOn: optionalDate(placementCreateSchema.shape.endsOn),
  })
  .superRefine((values, context) => {
    if (values.startsOn && values.endsOn && values.endsOn <= values.startsOn) {
      context.addIssue({
        code: 'custom',
        path: ['endsOn'],
        message: 'The end date must be after the start date.',
      });
    }
  });
const placementCompletionFormSchema = placementCompleteSchema.extend({
  endsOn: optionalDate(placementCompleteSchema.shape.endsOn),
});

function PartnerPlacements() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [complete, setComplete] = useState<PlacementDto | null>(null);
  const [terminate, setTerminate] = useState<PlacementDto | null>(null);
  const { toast, apiError } = useToast();
  const queryClient = useQueryClient();
  const query = usePaged<PlacementDto>('placements', '/admin/placements', { page, pageSize: 20, status });
  const terminateMutation = useMutation({
    mutationFn: (id: string) => api<{ ok: boolean }>(`/admin/placements/${id}/terminate`, { method: 'POST' }),
    onSuccess: async () => {
      toast('Placement terminated.', 'success');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'placements'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'organizations'] }),
      ]);
      setTerminate(null);
    },
    onError: apiError,
  });
  const data = pageOf(query.data, page, 20, (placement) => !status || placement.status === status);
  const tabs = [
    { value: '', label: 'All' },
    { value: 'active', label: 'Active' },
    { value: 'completed', label: 'Completed' },
    { value: 'terminated', label: 'Terminated' },
  ];
  return (
    <div className="mon-stack">
      <div className="admin-table-toolbar mon-toolbar">
        <p>Internship placements. Create a placement from an accepted application.</p>
        <button
          type="button"
          className="button button-primary button-small"
          onClick={() => setCreateOpen(true)}
        >
          Create placement
        </button>
      </div>
      <Tabs
        id="mon-placements"
        label="Placement status"
        options={tabs}
        value={status}
        onChange={(value) => {
          setStatus(value);
          setPage(1);
        }}
      />
      <section className="admin-panel mon-section">
        <div className="mon-section-head">
          <h2>Placements</h2>
          <small>Review progress and completion credentials</small>
        </div>
        {query.isPending ? (
          <Loading />
        ) : query.error ? (
          <QueryState error={query.error} retry={() => void query.refetch()} />
        ) : (
          data && (
            <RecordTable
              data={data}
              onPage={setPage}
              label="Internship placements"
              columns={[
                'Candidate / role',
                'Organisation',
                'Dates',
                'Hours / mentor',
                'Placement fee',
                'Status',
                'Credential',
                'Actions',
              ]}
            >
              {data.items.map((placement) => (
                <tr key={placement.id}>
                  <td>
                    <strong>{placement.candidate?.name ?? 'Candidate unavailable'}</strong>
                    <small>{placement.candidate?.email}</small>
                    <small>{placement.role.title}</small>
                    <small className="mon-code">Application {placement.applicationId.slice(0, 8)}</small>
                  </td>
                  <td className="mon-code">{placement.organizationId?.slice(0, 8) ?? 'Academy'}</td>
                  <td>
                    {date(placement.startsOn)}
                    <small>to {date(placement.endsOn)}</small>
                  </td>
                  <td>
                    {placement.hours ? `${placement.hours} hours` : 'Hours not recorded'}
                    <small>{placement.mentorName || 'Mentor not assigned'}</small>
                  </td>
                  <td>
                    {money(placement.feeCents)}
                    <small>{placement.feePaid ? 'Paid' : 'Not paid'}</small>
                  </td>
                  <td>
                    <Pill tone={statusTone(placement.status)}>{titleCase(placement.status)}</Pill>
                    <small>
                      {placement.completedAt ? date(placement.completedAt) : date(placement.createdAt)}
                    </small>
                  </td>
                  <td className="mon-code">{placement.certificateSerial ?? 'Not issued'}</td>
                  <td>
                    {placement.status === 'active' && (
                      <div className="mon-actions">
                        <button
                          type="button"
                          className="button button-outline button-small"
                          aria-label={`Complete placement for ${placement.candidate?.name ?? 'candidate'}`}
                          onClick={() => setComplete(placement)}
                        >
                          Complete
                        </button>
                        <button
                          type="button"
                          className="button text-button danger-text"
                          onClick={() => setTerminate(placement)}
                        >
                          Terminate
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </RecordTable>
          )
        )}
        {Array.isArray(query.data) && (
          <p className="mon-note">
            The current endpoint returns up to 200 placements. Filters and pagination are applied to the
            returned records.
          </p>
        )}
      </section>
      {createOpen && <CreatePlacementDialog onClose={() => setCreateOpen(false)} />}
      {complete && (
        <CompletePlacementDialog key={complete.id} placement={complete} onClose={() => setComplete(null)} />
      )}
      <ConfirmDialog
        open={!!terminate}
        title="Terminate this placement?"
        danger
        pending={terminateMutation.isPending}
        label="Terminate placement"
        onClose={() => setTerminate(null)}
        onConfirm={() => {
          if (terminate) terminateMutation.mutate(terminate.id);
        }}
      >
        <DialogBody>
          <p>
            {terminate?.candidate?.name ?? 'This candidate'} · {terminate?.role.title}
          </p>
          <p>
            The placement will be marked terminated. Existing records and credentials will not be deleted.
          </p>
        </DialogBody>
      </ConfirmDialog>
    </div>
  );
}

function CreatePlacementDialog({ onClose }: { onClose: () => void }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const create = useMutation({
    mutationFn: (values: z.output<typeof placementFormSchema>) =>
      api<{ id: string; feeCents: number }>('/admin/placements', { method: 'POST', body: values }),
    onSuccess: async (placement) => {
      toast(`Placement created. Fee: ${money(placement.feeCents)}.`, 'success');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'placements'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'organizations'] }),
      ]);
      onClose();
    },
  });
  return (
    <ConfirmDialog
      open
      title="Create internship placement"
      hideConfirm
      label="Close"
      onClose={onClose}
      onConfirm={() => undefined}
    >
      <DialogBody>
        <p>Create the placement from an accepted application. Find the application ID in Applications.</p>
        <ValidatedForm
          schema={placementFormSchema}
          defaultValues={{ applicationId: '', startsOn: '', endsOn: '', mentorName: '', feeCents: undefined }}
          submitLabel="Create placement"
          submit={async (values) => {
            await create.mutateAsync(values);
          }}
        >
          {(form) => (
            <div className="form-grid">
              <label className="field span-two">
                <span>Application ID (UUID)</span>
                <input
                  {...form.register('applicationId')}
                  placeholder="Paste the accepted application UUID"
                />
                <FieldError
                  id="mon-placement-application-error"
                  message={form.formState.errors.applicationId?.message}
                />
              </label>
              <label className="field">
                <span>Start date (optional)</span>
                <input type="date" {...form.register('startsOn')} />
                <FieldError
                  id="mon-placement-start-error"
                  message={form.formState.errors.startsOn?.message}
                />
              </label>
              <label className="field">
                <span>End date (optional)</span>
                <input type="date" {...form.register('endsOn')} />
                <FieldError id="mon-placement-end-error" message={form.formState.errors.endsOn?.message} />
              </label>
              <label className="field span-two">
                <span>Mentor name (optional)</span>
                <input {...form.register('mentorName')} maxLength={120} />
              </label>
              <label className="field span-two">
                <span>Placement fee (USD, optional)</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  {...form.register('feeCents', {
                    setValueAs: (value: string) =>
                      value === '' ? undefined : Math.round(Number(value) * 100),
                  })}
                />
                <FieldError id="mon-placement-fee-error" message={form.formState.errors.feeCents?.message} />
                <small>Leave blank to use the role’s configured fee or the server default.</small>
              </label>
            </div>
          )}
        </ValidatedForm>
      </DialogBody>
    </ConfirmDialog>
  );
}

function CompletePlacementDialog({ placement, onClose }: { placement: PlacementDto; onClose: () => void }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const complete = useMutation({
    mutationFn: (values: z.output<typeof placementCompletionFormSchema>) =>
      api<{ ok: boolean; certificateSerial: string | null }>(`/admin/placements/${placement.id}/complete`, {
        method: 'POST',
        body: values,
      }),
    onSuccess: async (result) => {
      toast('Placement completed', 'success');
      if (result.certificateSerial)
        toast(`Internship certificate issued: ${result.certificateSerial}`, 'success');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'placements'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'organizations'] }),
      ]);
      onClose();
    },
  });
  return (
    <ConfirmDialog
      open
      title="Complete internship placement"
      hideConfirm
      label="Close"
      onClose={onClose}
      onConfirm={() => undefined}
    >
      <DialogBody>
        <h3>
          {placement.candidate?.name ?? 'Candidate'} · {placement.role.title}
        </h3>
        <ValidatedForm
          schema={placementCompletionFormSchema}
          defaultValues={{
            hours: placement.hours || 1,
            mentorName: placement.mentorName,
            endsOn: '',
            issueCredential: true,
          }}
          submitLabel="Complete placement"
          submit={async (values) => {
            await complete.mutateAsync(values);
          }}
        >
          {(form) => (
            <div className="form-grid">
              <label className="field">
                <span>Completed hours</span>
                <input
                  type="number"
                  min="1"
                  max="5000"
                  step="1"
                  {...form.register('hours', { valueAsNumber: true })}
                />
                <FieldError id="mon-complete-hours-error" message={form.formState.errors.hours?.message} />
              </label>
              <label className="field">
                <span>End date (optional)</span>
                <input type="date" {...form.register('endsOn')} />
                <FieldError id="mon-complete-end-error" message={form.formState.errors.endsOn?.message} />
                <small>Leave blank to use today’s date.</small>
              </label>
              <label className="field span-two">
                <span>Mentor name</span>
                <input {...form.register('mentorName')} minLength={2} maxLength={120} />
                <FieldError
                  id="mon-complete-mentor-error"
                  message={form.formState.errors.mentorName?.message}
                />
              </label>
              <label className="check-field span-two">
                <input type="checkbox" {...form.register('issueCredential')} />
                <span>Issue internship certificate</span>
              </label>
            </div>
          )}
        </ValidatedForm>
      </DialogBody>
    </ConfirmDialog>
  );
}

const invoiceFormSchema = invoiceCreateSchema.extend({
  organizationId: z.string().uuid('Select an organisation.'),
  placementId: z.preprocess(
    (value) => (value === '' ? undefined : value),
    invoiceCreateSchema.shape.placementId,
  ),
});

function PartnerInvoices({ onCreateInvoice }: { onCreateInvoice: () => void }) {
  const [page, setPage] = useState(1);
  const [action, setAction] = useState<{ invoice: B2bInvoiceDto; kind: 'paid' | 'void' } | null>(null);
  const { toast, apiError } = useToast();
  const queryClient = useQueryClient();
  const query = usePaged<B2bInvoiceDto>('invoices', '/admin/invoices', { page, pageSize: 20 });
  const mutation = useMutation({
    mutationFn: async ({ invoice, kind }: { invoice: B2bInvoiceDto; kind: 'paid' | 'void' }) => {
      if (kind === 'paid') {
        await api<B2bInvoiceDto>(`/admin/invoices/${invoice.id}/mark-paid`, { method: 'POST' });
        return { ok: true };
      }
      return api<{ ok: boolean }>(`/admin/invoices/${invoice.id}/void`, { method: 'POST' });
    },
    onSuccess: async () => {
      const kind = mutation.variables?.kind;
      toast(kind === 'paid' ? 'Invoice marked as paid.' : 'Invoice voided.', 'success');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'invoices'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'organizations'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'placements'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'revenue'] }),
      ]);
      setAction(null);
    },
    onError: apiError,
  });
  const data = pageOf(query.data, page, 20);
  return (
    <div className="mon-stack">
      <div className="admin-table-toolbar mon-toolbar">
        <p>B2B invoices for sponsor and employer partners.</p>
        <button type="button" className="button button-primary button-small" onClick={onCreateInvoice}>
          Create invoice
        </button>
      </div>
      <section className="admin-panel mon-section">
        <div className="mon-section-head">
          <h2>Partner invoices</h2>
          <small>Create, reconcile and record payment</small>
        </div>
        {query.isPending ? (
          <Loading />
        ) : query.error ? (
          <QueryState error={query.error} retry={() => void query.refetch()} />
        ) : (
          data && (
            <RecordTable
              data={data}
              onPage={setPage}
              label="Partner invoices"
              columns={[
                'Organisation / description',
                'Amount',
                'Status',
                'Due date',
                'Created',
                'Hosted invoice',
                'Actions',
              ]}
            >
              {data.items.map((invoice) => (
                <tr key={invoice.id}>
                  <td>
                    <strong>{invoice.description}</strong>
                    <small className="mon-code">Organisation {invoice.organizationId.slice(0, 8)}</small>
                  </td>
                  <td>{money(invoice.amountCents, invoice.currency)}</td>
                  <td>
                    <Pill tone={statusTone(invoice.status)}>{titleCase(invoice.status)}</Pill>
                    {invoice.paidAt && <small>Paid {date(invoice.paidAt)}</small>}
                  </td>
                  <td>{date(invoice.dueDate)}</td>
                  <td>{date(invoice.createdAt)}</td>
                  <td>
                    {invoice.hostedUrl ? (
                      <a href={invoice.hostedUrl} target="_blank" rel="noopener noreferrer">
                        Open hosted invoice
                      </a>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>
                    <div className="mon-actions">
                      {!['paid', 'void'].includes(invoice.status) && (
                        <button
                          type="button"
                          className="button button-outline button-small"
                          onClick={() => setAction({ invoice, kind: 'paid' })}
                        >
                          Mark paid
                        </button>
                      )}
                      {!['paid', 'void'].includes(invoice.status) && (
                        <button
                          type="button"
                          className="button text-button danger-text"
                          onClick={() => setAction({ invoice, kind: 'void' })}
                        >
                          Void
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </RecordTable>
          )
        )}
        {Array.isArray(query.data) && (
          <p className="mon-note">
            The current endpoint returns up to 200 invoices. Pagination is applied to the returned records.
          </p>
        )}
      </section>
      <ConfirmDialog
        open={!!action}
        title={action?.kind === 'paid' ? 'Record invoice payment?' : 'Void this invoice?'}
        danger={action?.kind === 'void'}
        pending={mutation.isPending}
        label={action?.kind === 'paid' ? 'Mark paid' : 'Void invoice'}
        onClose={() => setAction(null)}
        onConfirm={() => {
          if (action) mutation.mutate(action);
        }}
      >
        <DialogBody>
          <p>{action?.invoice.description}</p>
          <p>{action ? money(action.invoice.amountCents, action.invoice.currency) : ''}</p>
          <p>
            {action?.kind === 'paid'
              ? 'Confirm that the invoice has been paid outside this interface.'
              : 'This marks the invoice void. Paid invoices cannot be voided.'}
          </p>
        </DialogBody>
      </ConfirmDialog>
    </div>
  );
}

function CreateInvoiceDialog({ organizationId, onClose }: { organizationId: string; onClose: () => void }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const organizations = useQuery({
    queryKey: ['admin', 'organizations', { page: '1', pageSize: '100' }],
    queryFn: () => api<PageDto<AdminOrganizationDto>>('/admin/organizations?page=1&pageSize=100'),
  });
  const create = useMutation({
    mutationFn: (values: z.output<typeof invoiceFormSchema>) => {
      const { organizationId: targetId, ...body } = values;
      return api<B2bInvoiceDto & { warning?: string }>(`/admin/organizations/${targetId}/invoices`, {
        method: 'POST',
        body,
      });
    },
    onSuccess: async (invoice) => {
      toast(invoice.warning ?? 'Invoice created.', invoice.warning ? 'error' : 'success');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'invoices'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'organizations'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'placements'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'revenue'] }),
      ]);
      onClose();
    },
  });
  const options = organizations.data?.items ?? [];
  const presetAvailable =
    !organizationId || options.some((organization) => organization.id === organizationId);
  return (
    <ConfirmDialog
      open
      title="Create partner invoice"
      hideConfirm
      label="Close"
      onClose={onClose}
      onConfirm={() => undefined}
    >
      <DialogBody>
        {organizations.isPending ? (
          <Loading rows={2} />
        ) : organizations.error ? (
          <QueryState error={organizations.error} retry={() => void organizations.refetch()} />
        ) : (
          <>
            <ValidatedForm
              schema={invoiceFormSchema}
              defaultValues={{
                organizationId,
                description: '',
                amountCents: 0,
                dueInDays: 30,
                placementId: '',
              }}
              submitLabel="Create invoice"
              submit={async (values) => {
                await create.mutateAsync(values);
              }}
            >
              {(form) => (
                <div className="form-grid">
                  <label className="field span-two">
                    <span>Organisation</span>
                    <select {...form.register('organizationId')}>
                      <option value="">Select an organisation</option>
                      {!presetAvailable && (
                        <option value={organizationId}>Organisation {organizationId.slice(0, 8)}</option>
                      )}
                      {options.map((organization) => (
                        <option key={organization.id} value={organization.id}>
                          {organization.name} · {organization.contactEmail}
                        </option>
                      ))}
                    </select>
                    <FieldError
                      id="mon-invoice-organisation-error"
                      message={form.formState.errors.organizationId?.message}
                    />
                  </label>
                  <label className="field span-two">
                    <span>Description</span>
                    <textarea rows={3} minLength={3} maxLength={300} {...form.register('description')} />
                    <FieldError
                      id="mon-invoice-description-error"
                      message={form.formState.errors.description?.message}
                    />
                  </label>
                  <label className="field">
                    <span>Amount (USD, may be 0)</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      {...form.register('amountCents', {
                        setValueAs: (value: string) => (value === '' ? NaN : Math.round(Number(value) * 100)),
                      })}
                    />
                    <FieldError
                      id="mon-invoice-amount-error"
                      message={form.formState.errors.amountCents?.message}
                    />
                  </label>
                  <label className="field">
                    <span>Due in days</span>
                    <input
                      type="number"
                      min="1"
                      max="90"
                      step="1"
                      {...form.register('dueInDays', { valueAsNumber: true })}
                    />
                    <FieldError
                      id="mon-invoice-due-error"
                      message={form.formState.errors.dueInDays?.message}
                    />
                  </label>
                  <label className="field span-two">
                    <span>Placement ID (UUID, optional)</span>
                    <input {...form.register('placementId')} placeholder="Link this invoice to a placement" />
                    <FieldError
                      id="mon-invoice-placement-error"
                      message={form.formState.errors.placementId?.message}
                    />
                  </label>
                </div>
              )}
            </ValidatedForm>
            {options.length < (organizations.data?.total ?? 0) && (
              <p className="mon-note">
                This selector shows the first 100 organisations. Use an organisation’s Invoice action to
                address others.
              </p>
            )}
            <p className="mon-note">
              If Stripe is configured, the invoice is sent through Stripe. Otherwise it is saved as an open
              record for manual collection.
            </p>
          </>
        )}
      </DialogBody>
    </ConfirmDialog>
  );
}

/* ------------------------------------------------------------------ cohorts */
const cohortFormSchema = cohortUpsertSchema
  .extend({
    enrollmentCloseAt: z.preprocess((value) => {
      if (typeof value !== 'string' || !value) return undefined;
      const parsed = new Date(value);
      return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
    }, cohortUpsertSchema.shape.enrollmentCloseAt),
  })
  .superRefine((values, context) => {
    if (values.endDate <= values.startDate) {
      context.addIssue({
        code: 'custom',
        path: ['endDate'],
        message: 'The end date must be after the start date.',
      });
    }
    if (values.scholarshipSeats > values.seats) {
      context.addIssue({
        code: 'custom',
        path: ['scholarshipSeats'],
        message: 'Scholarship seats cannot exceed total seats.',
      });
    }
  });

export function AdminCohorts() {
  const { toast, apiError } = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['admin', 'cohorts'],
    queryFn: () => api<AdminCohortDto[]>('/admin/cohorts'),
  });
  const [editor, setEditor] = useState<AdminCohortDto | 'create' | null>(null);
  const [enroll, setEnroll] = useState<AdminCohortDto | null>(null);
  const [withdraw, setWithdraw] = useState<{
    cohort: AdminCohortDto;
    enrollment: AdminCohortDto['enrollments'][number];
  } | null>(null);
  const withdrawMutation = useMutation({
    mutationFn: ({
      cohort,
      enrollment,
    }: {
      cohort: AdminCohortDto;
      enrollment: AdminCohortDto['enrollments'][number];
    }) =>
      api<{ ok: boolean }>(`/admin/cohorts/${cohort.id}/enrollments/${enrollment.userId}`, {
        method: 'DELETE',
      }),
    onSuccess: async () => {
      toast('Learner withdrawn.', 'success');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'cohorts'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'revenue'] }),
      ]);
      setWithdraw(null);
    },
    onError: apiError,
  });
  return (
    <>
      <PageHeading
        eyebrow="Cohort operations"
        title={
          <>
            Mentor-led learning, <span className="mon-heading-accent">at scale.</span>
          </>
        }
        description="Manage cohorts, reserve scholarship seats and enrol learners with a clear, auditable record."
        action={
          <button type="button" className="button button-primary" onClick={() => setEditor('create')}>
            New cohort <span aria-hidden="true">+</span>
          </button>
        }
      />
      <div className="mon-page mon-stack">
        <div className="notice mon-price-hint">
          Default price: {money(COHORT_DEFAULT_PRICE_CENTS)} (US${COHORT_DEFAULT_PRICE_CENTS / 100}).
          Scholarship target: {COHORT_SCHOLARSHIP_SHARE * 100}% of seats.
        </div>
        {query.isPending ? (
          <Loading />
        ) : query.error ? (
          <QueryState error={query.error} retry={() => void query.refetch()} />
        ) : !query.data?.length ? (
          <EmptyState
            title="Create your first mentor-led cohort."
            action={
              <button type="button" className="button button-outline" onClick={() => setEditor('create')}>
                New cohort
              </button>
            }
          />
        ) : (
          <div className="mon-cohort-grid">
            {query.data.map((cohort) => (
              <article className="admin-panel mon-cohort-card" key={cohort.id}>
                <div className="panel-title">
                  <div>
                    <Eyebrow>{cohort.program.title}</Eyebrow>
                    <h2>{cohort.title}</h2>
                  </div>
                  <Pill tone={statusTone(cohort.status)}>{titleCase(cohort.status)}</Pill>
                </div>
                <p className="mon-meta">{cohort.mentorName || 'Mentor not assigned'}</p>
                <p className="mon-meta">
                  {date(cohort.startDate)} — {date(cohort.endDate)}
                </p>
                <p className="mon-price">
                  {cohort.priceCents === 0 ? 'Free access' : money(cohort.priceCents, cohort.currency)}
                </p>
                <div className="mon-card-stats">
                  <div>
                    <span>Seats taken</span>
                    <strong>
                      {cohort.seatsTaken} / {cohort.seats}
                    </strong>
                  </div>
                  <div>
                    <span>Scholarships left</span>
                    <strong>
                      {cohort.scholarshipSeatsLeft} / {cohort.scholarshipSeats}
                    </strong>
                  </div>
                </div>
                <div className="mon-actions">
                  <button
                    type="button"
                    className="button button-outline button-small"
                    onClick={() => setEditor(cohort)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="button button-outline button-small"
                    aria-label={`Enrol a learner in ${cohort.title}`}
                    onClick={() => setEnroll(cohort)}
                  >
                    Enrol a learner
                  </button>
                </div>
                {cohort.descriptionMd && (
                  <details className="mon-description">
                    <summary>Cohort description</summary>
                    <Markdown content={cohort.descriptionMd} />
                  </details>
                )}
                <CohortEnrollmentTable
                  cohort={cohort}
                  onWithdraw={(enrollment) => setWithdraw({ cohort, enrollment })}
                />
              </article>
            ))}
          </div>
        )}
        {editor && (
          <CohortDialog
            key={editor === 'create' ? 'new' : editor.id}
            cohort={editor === 'create' ? undefined : editor}
            onClose={() => setEditor(null)}
          />
        )}
        {enroll && <EnrollCohortDialog key={enroll.id} cohort={enroll} onClose={() => setEnroll(null)} />}
        <ConfirmDialog
          open={!!withdraw}
          title="Withdraw this learner?"
          danger
          pending={withdrawMutation.isPending}
          label="Withdraw learner"
          onClose={() => setWithdraw(null)}
          onConfirm={() => {
            if (withdraw) withdrawMutation.mutate(withdraw);
          }}
        >
          <DialogBody>
            <p>
              {withdraw?.enrollment.name} · {withdraw?.enrollment.email}
            </p>
            <p>
              This removes the learner from the active cohort and frees their seat. The enrolment history is
              preserved.
            </p>
          </DialogBody>
        </ConfirmDialog>
      </div>
    </>
  );
}

function CohortEnrollmentTable({
  cohort,
  onWithdraw,
}: {
  cohort: AdminCohortDto;
  onWithdraw: (enrollment: AdminCohortDto['enrollments'][number]) => void;
}) {
  return (
    <section className="mon-enrollment-section">
      <div className="mon-section-head">
        <h3>Enrolments</h3>
        <small>{cohort.enrollments.length} recorded</small>
      </div>
      {!cohort.enrollments.length ? (
        <EmptyState title="No learners enrolled yet." />
      ) : (
        <div className="table-wrap">
          <table>
            <caption className="sr-only">Learners enrolled in {cohort.title}</caption>
            <thead>
              <tr>
                <th scope="col">Learner</th>
                <th scope="col">Source / status</th>
                <th scope="col">Enrolled</th>
                <th scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              {cohort.enrollments.map((enrollment) => (
                <tr key={enrollment.userId}>
                  <td>
                    <strong>{enrollment.name}</strong>
                    <small>{enrollment.email}</small>
                  </td>
                  <td>
                    {titleCase(enrollment.source)}
                    <small>
                      <Pill tone={statusTone(enrollment.status)}>{titleCase(enrollment.status)}</Pill>
                    </small>
                  </td>
                  <td>{date(enrollment.createdAt)}</td>
                  <td>
                    {enrollment.status !== 'withdrawn' && (
                      <button
                        type="button"
                        className="button text-button danger-text"
                        aria-label={`Withdraw ${enrollment.name}`}
                        onClick={() => onWithdraw(enrollment)}
                      >
                        Withdraw
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function CohortDialog({ cohort, onClose }: { cohort?: AdminCohortDto; onClose: () => void }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const programs = useQuery({
    queryKey: ['programs'],
    queryFn: () => api<{ items: ProgramSummaryDto[] }>('/programs'),
  });
  const save = useMutation({
    mutationFn: async (values: z.output<typeof cohortFormSchema>) => {
      if (cohort) {
        const { slug: _slug, ...payload } = values;
        void _slug;
        const result = await api<{ ok: boolean }>(`/admin/cohorts/${cohort.id}`, {
          method: 'PATCH',
          body: payload,
        });
        return result;
      }
      await api<{ id: string; slug: string }>('/admin/cohorts', { method: 'POST', body: values });
      return { ok: true };
    },
    onSuccess: async () => {
      toast('Cohort saved.', 'success');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'cohorts'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'revenue'] }),
      ]);
      onClose();
    },
  });
  const programOptions = new Map<string, { slug: string; title: string }>();
  for (const program of programs.data?.items ?? [])
    programOptions.set(program.slug, { slug: program.slug, title: program.title });
  if (cohort) programOptions.set(cohort.program.slug, cohort.program);
  const options = [...programOptions.values()];
  return (
    <ConfirmDialog
      open
      title={cohort ? 'Edit cohort' : 'Create cohort'}
      hideConfirm
      label="Close"
      onClose={onClose}
      onConfirm={() => undefined}
    >
      <DialogBody>
        {programs.isPending ? (
          <Loading rows={2} />
        ) : programs.error ? (
          <QueryState error={programs.error} retry={() => void programs.refetch()} />
        ) : !options.length ? (
          <EmptyState title="No programs available.">
            <p>Create a published program before adding a cohort.</p>
          </EmptyState>
        ) : (
          <ValidatedForm
            schema={cohortFormSchema}
            defaultValues={{
              slug: cohort?.slug ?? '',
              programSlug: cohort?.program.slug ?? options[0].slug,
              title: cohort?.title ?? '',
              descriptionMd: cohort?.descriptionMd ?? '',
              mentorName: cohort?.mentorName ?? '',
              startDate: cohort?.startDate ?? '',
              endDate: cohort?.endDate ?? '',
              seats: cohort?.seats ?? 20,
              scholarshipSeats: cohort?.scholarshipSeats ?? 10,
              priceCents: cohort ? cohort.priceCents / 100 : COHORT_DEFAULT_PRICE_CENTS / 100,
              status: cohort?.status ?? 'draft',
              enrollmentCloseAt: '',
            }}
            submitLabel={cohort ? 'Save cohort' : 'Create cohort'}
            submit={async (values) => {
              await save.mutateAsync(values);
            }}
          >
            {(form) => (
              <div className="form-grid">
                <label className="field span-two">
                  <span>Cohort title</span>
                  <input {...form.register('title')} minLength={3} maxLength={160} />
                  <FieldError id="mon-cohort-title-error" message={form.formState.errors.title?.message} />
                </label>
                <label className="field">
                  <span>Program</span>
                  <select {...form.register('programSlug')}>
                    {options.map((program) => (
                      <option key={program.slug} value={program.slug}>
                        {program.title}
                      </option>
                    ))}
                  </select>
                  <FieldError
                    id="mon-cohort-program-error"
                    message={form.formState.errors.programSlug?.message}
                  />
                </label>
                <label className="field">
                  <span>Status</span>
                  <select {...form.register('status')}>
                    {['draft', 'enrolling', 'running', 'completed', 'cancelled'].map((status) => (
                      <option key={status} value={status}>
                        {titleCase(status)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field span-two">
                  <span>Slug (optional)</span>
                  <input
                    {...form.register('slug')}
                    readOnly={!!cohort}
                    placeholder="Generated from the program and start date if blank"
                  />
                  <FieldError id="mon-cohort-slug-error" message={form.formState.errors.slug?.message} />
                </label>
                <label className="field span-two">
                  <span>Description (Markdown)</span>
                  <textarea rows={4} maxLength={8000} {...form.register('descriptionMd')} />
                </label>
                <label className="field span-two">
                  <span>Mentor name (optional)</span>
                  <input {...form.register('mentorName')} maxLength={120} />
                </label>
                <label className="field">
                  <span>Start date</span>
                  <input type="date" {...form.register('startDate')} />
                  <FieldError
                    id="mon-cohort-start-error"
                    message={form.formState.errors.startDate?.message}
                  />
                </label>
                <label className="field">
                  <span>End date</span>
                  <input type="date" {...form.register('endDate')} />
                  <FieldError id="mon-cohort-end-error" message={form.formState.errors.endDate?.message} />
                </label>
                <label className="field">
                  <span>Total seats</span>
                  <input
                    type="number"
                    min="1"
                    max="500"
                    step="1"
                    {...form.register('seats', { valueAsNumber: true })}
                  />
                  <FieldError id="mon-cohort-seats-error" message={form.formState.errors.seats?.message} />
                </label>
                <label className="field">
                  <span>Scholarship seats</span>
                  <input
                    type="number"
                    min="0"
                    max="500"
                    step="1"
                    {...form.register('scholarshipSeats', { valueAsNumber: true })}
                  />
                  <FieldError
                    id="mon-cohort-scholarship-error"
                    message={form.formState.errors.scholarshipSeats?.message}
                  />
                </label>
                <label className="field">
                  <span>Price per seat (USD)</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    {...form.register('priceCents', {
                      setValueAs: (value: string) =>
                        value === '' ? undefined : Math.round(Number(value) * 100),
                    })}
                  />
                  <FieldError
                    id="mon-cohort-price-error"
                    message={form.formState.errors.priceCents?.message}
                  />
                </label>
                <label className="field">
                  <span>Enrolment closes (local time, optional)</span>
                  <input type="datetime-local" {...form.register('enrollmentCloseAt')} />
                  <FieldError
                    id="mon-cohort-close-error"
                    message={form.formState.errors.enrollmentCloseAt?.message}
                  />
                  <small>Blank preserves the existing close date when editing.</small>
                </label>
                <p className="mon-note span-two">
                  The default price is US${COHORT_DEFAULT_PRICE_CENTS / 100}. The scholarship goal is{' '}
                  {COHORT_SCHOLARSHIP_SHARE * 100}% of seats; set the reserved seats explicitly.
                </p>
              </div>
            )}
          </ValidatedForm>
        )}
      </DialogBody>
    </ConfirmDialog>
  );
}

const enrollCohortFormSchema = z.object({
  email: emailSchema,
  source: cohortEnrollSchema.shape.source,
});

function EnrollCohortDialog({ cohort, onClose }: { cohort: AdminCohortDto; onClose: () => void }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const enroll = useMutation({
    mutationFn: (values: z.output<typeof enrollCohortFormSchema>) =>
      api<{ ok: boolean }>(`/admin/cohorts/${cohort.id}/enroll`, { method: 'POST', body: values }),
    onSuccess: async () => {
      toast('Learner enrolled.', 'success');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'cohorts'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'revenue'] }),
      ]);
      onClose();
    },
  });
  return (
    <ConfirmDialog
      open
      title={`Enrol a learner · ${cohort.title}`}
      hideConfirm
      label="Close"
      onClose={onClose}
      onConfirm={() => undefined}
    >
      <DialogBody>
        <p>
          The learner needs an existing active academy account. {cohort.scholarshipSeatsLeft} scholarship
          seats are currently available.
        </p>
        <ValidatedForm
          schema={enrollCohortFormSchema}
          defaultValues={{ email: '', source: 'scholarship' }}
          submitLabel="Enrol learner"
          submit={async (values) => {
            await enroll.mutateAsync(values);
          }}
        >
          {(form) => (
            <div className="form-grid">
              <label className="field span-two">
                <span>Learner email</span>
                <input type="email" autoComplete="email" {...form.register('email')} />
                <FieldError
                  id="mon-cohort-enroll-email-error"
                  message={form.formState.errors.email?.message}
                />
              </label>
              <label className="field span-two">
                <span>Enrolment source</span>
                <select {...form.register('source')}>
                  <option value="scholarship">Scholarship</option>
                  <option value="grant">Grant</option>
                  <option value="admin">Admin</option>
                </select>
              </label>
            </div>
          )}
        </ValidatedForm>
      </DialogBody>
    </ConfirmDialog>
  );
}

/* ------------------------------------------------------------------ USDT */
export function AdminUsdtPayments() {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [review, setReview] = useState<{ payment: AdminUsdtPaymentDto; kind: 'confirm' | 'reject' } | null>(
    null,
  );
  const query = usePaged<AdminUsdtPaymentDto>('usdt', '/admin/usdt-payments', { page, pageSize: 20, status });
  const tabs = [
    { value: '', label: 'All' },
    { value: 'submitted', label: 'Submitted' },
    { value: 'pending', label: 'Pending' },
    { value: 'confirmed', label: 'Confirmed' },
    { value: 'rejected', label: 'Rejected' },
  ];
  const data = pageOf(query.data, page, 20);
  return (
    <>
      <PageHeading
        eyebrow="USDT payment review"
        title={
          <>
            Payments checked. <span className="mon-heading-accent">Credentials unlocked.</span>
          </>
        }
        description="Verify stablecoin payments against the block explorer before issuing the learner’s paid credential."
      />
      <div className="mon-page mon-stack">
        <section className="admin-panel mon-info">
          <Eyebrow>How it works</Eyebrow>
          <h2>Verify first. Confirm once.</h2>
          <ol className="mon-info-steps">
            <li>Learners pay in USDT to the academy wallet.</li>
            <li>Verify the transaction hash and exact amount on the block explorer before confirming.</li>
            <li>Confirming issues the credential automatically.</li>
          </ol>
          <details className="mon-config-note" id="mon-usdt-configuration">
            <summary>Wallet and rate configuration</summary>
            <p>
              The wallet address and naira rate are set with <code>USDT_WALLET_ADDRESS</code> /{' '}
              <code>USDT_NGN_RATE</code>.
            </p>
            <p className="mon-note">
              <a href="/admin/billing">Review Stripe billing settings</a>
            </p>
          </details>
        </section>
        <Tabs
          id="mon-usdt"
          label="USDT payment status"
          options={tabs}
          value={status}
          onChange={(value) => {
            setStatus(value);
            setPage(1);
          }}
        />
        <section className="admin-panel mon-section">
          <div className="mon-section-head">
            <h2>Payment requests</h2>
            <small>Review the exact wallet, network and amount</small>
          </div>
          {query.isPending ? (
            <Loading />
          ) : query.error ? (
            <QueryState error={query.error} retry={() => void query.refetch()} />
          ) : (
            data && (
              <RecordTable
                data={data}
                onPage={setPage}
                label="USDT payment requests"
                columns={[
                  'Learner / item',
                  'Amount owed',
                  'Rate',
                  'Network',
                  'Academy wallet',
                  'Transaction hash',
                  'Submitted',
                  'Status',
                  'Actions',
                ]}
              >
                {data.items.map((payment) => (
                  <tr key={payment.id}>
                    <td>
                      <strong>{payment.user.name}</strong>
                      <small>{payment.user.email}</small>
                      <small>{payment.title}</small>
                    </td>
                    <td>
                      <strong>{`${(payment.usdtCents / 100).toFixed(2)} USDT`}</strong>
                      <small>{`₦${(payment.amountNgnKobo / 100).toLocaleString()}`}</small>
                    </td>
                    <td>
                      {payment.rate.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                      <small>NGN per USDT</small>
                    </td>
                    <td>
                      <Pill tone="cyan">{payment.network}</Pill>
                    </td>
                    <td>
                      <CopyWallet value={payment.walletAddress} />
                    </td>
                    <td>
                      <UsdtTransaction hash={payment.txHash} network={payment.network} />
                    </td>
                    <td>
                      {payment.submittedAt ? date(payment.submittedAt, true) : 'Not submitted'}
                      <small>{relative(payment.createdAt)}</small>
                    </td>
                    <td>
                      <Pill tone={statusTone(payment.status)}>{titleCase(payment.status)}</Pill>
                      {payment.confirmedBy && <small>By {payment.confirmedBy}</small>}
                      {payment.certificateSerial && (
                        <small className="mon-code">{payment.certificateSerial}</small>
                      )}
                    </td>
                    <td>
                      {['pending', 'submitted'].includes(payment.status) && (
                        <div className="mon-actions">
                          <button
                            type="button"
                            className="button button-primary button-small"
                            aria-label={`Confirm payment for ${payment.user.name}`}
                            onClick={() => setReview({ payment, kind: 'confirm' })}
                          >
                            Confirm payment
                          </button>
                          <button
                            type="button"
                            className="button text-button danger-text"
                            onClick={() => setReview({ payment, kind: 'reject' })}
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </RecordTable>
            )
          )}
        </section>
        {review && (
          <ReviewUsdtPayment
            key={`${review.payment.id}-${review.kind}`}
            payment={review.payment}
            kind={review.kind}
            onClose={() => setReview(null)}
          />
        )}
      </div>
    </>
  );
}

function CopyWallet({ value }: { value: string }) {
  const { toast } = useToast();
  const [copying, setCopying] = useState(false);
  const short = value.length > 18 ? `${value.slice(0, 8)}…${value.slice(-6)}` : value;
  return (
    <div className="mon-wallet">
      <span className="mon-address" title={value}>
        {short || 'Wallet unavailable'}
      </span>
      {value && (
        <button
          type="button"
          className="button text-button mon-copy-button"
          aria-label={`Copy academy wallet address ${short}`}
          disabled={copying}
          onClick={async () => {
            setCopying(true);
            try {
              if (!navigator.clipboard) throw new Error('Clipboard unavailable.');
              await navigator.clipboard.writeText(value);
              toast('Wallet address copied.', 'success');
            } catch {
              toast('Could not copy the wallet address. Select the address to copy it manually.', 'error');
            } finally {
              setCopying(false);
            }
          }}
        >
          Copy
        </button>
      )}
    </div>
  );
}

function UsdtTransaction({ hash, network }: { hash: string | null; network: string }) {
  if (!hash) return <span className="mon-muted">Not submitted</span>;
  const short = `${hash.slice(0, 8)}…${hash.slice(-6)}`;
  const valid = /^[a-fA-F0-9]{64}$/.test(hash);
  const upperNetwork = network.toUpperCase();
  const url = valid
    ? upperNetwork === 'TRC20'
      ? `https://tronscan.org/#/transaction/${hash}`
      : upperNetwork === 'BEP20'
        ? `https://bscscan.com/tx/${hash}`
        : null
    : null;
  return url ? (
    <a className="mon-code" href={url} title={hash} target="_blank" rel="noopener noreferrer">
      {short}
    </a>
  ) : (
    <span className="mon-address" title={hash}>
      {hash.length > 20 ? short : hash}
    </span>
  );
}

const confirmUsdtSchema = usdtReviewSchema.extend({
  txHash: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z
      .string()
      .trim()
      .regex(/^[A-Fa-f0-9]{64}$/, 'Enter the 64-character transaction hash.')
      .optional(),
  ),
});
const rejectUsdtSchema = usdtReviewSchema.extend({
  note: usdtReviewSchema.shape.note.refine(
    (value) => value.length >= 3,
    'Explain why this payment is being rejected.',
  ),
});

function ReviewUsdtPayment({
  payment,
  kind,
  onClose,
}: {
  payment: AdminUsdtPaymentDto;
  kind: 'confirm' | 'reject';
  onClose: () => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const schema =
    kind === 'confirm'
      ? confirmUsdtSchema.superRefine((values, context) => {
          if (!payment.txHash && !values.txHash)
            context.addIssue({
              code: 'custom',
              path: ['txHash'],
              message: 'Add the transaction hash before confirming.',
            });
        })
      : rejectUsdtSchema;
  const mutation = useMutation({
    mutationFn: (values: z.output<typeof confirmUsdtSchema> | z.output<typeof rejectUsdtSchema>) =>
      api<UsdtPaymentDto>(`/admin/usdt-payments/${payment.id}/${kind}`, {
        method: 'POST',
        body:
          kind === 'confirm'
            ? { note: values.note, ...(values.txHash ? { txHash: values.txHash } : {}) }
            : { note: values.note },
      }),
    onSuccess: async () => {
      toast(kind === 'confirm' ? 'Payment confirmed. Credential issued.' : 'Payment rejected.', 'success');
      await queryClient.invalidateQueries({ queryKey: ['admin', 'usdt'] });
      onClose();
    },
  });
  return (
    <ConfirmDialog
      open
      title={kind === 'confirm' ? 'Confirm USDT payment' : 'Reject USDT payment'}
      hideConfirm
      label="Close"
      onClose={onClose}
      onConfirm={() => undefined}
    >
      <DialogBody>
        <h3>{payment.title}</h3>
        <p>
          {payment.user.name} · {payment.user.email}
        </p>
        <p>
          Expected: <strong>{`${(payment.usdtCents / 100).toFixed(2)} USDT`}</strong> on {payment.network}.
          Owed: <strong>{`₦${(payment.amountNgnKobo / 100).toLocaleString()}`}</strong>.
        </p>
        <div className="mon-wallet mon-dialog-wallet">
          <CopyWallet value={payment.walletAddress} />
        </div>
        {payment.txHash ? (
          <p>
            Submitted transaction: <UsdtTransaction hash={payment.txHash} network={payment.network} />
          </p>
        ) : (
          <p>The learner has not submitted a transaction hash yet.</p>
        )}
        {payment.note && <p className="mon-review-note">Existing note: {payment.note}</p>}
        <ValidatedForm
          schema={schema}
          defaultValues={{ note: '', txHash: undefined }}
          submitLabel={kind === 'confirm' ? 'Confirm payment' : 'Reject payment'}
          submit={async (values) => {
            await mutation.mutateAsync(values);
          }}
        >
          {(form) => (
            <div className="form-grid">
              <label className="field span-two">
                <span>{kind === 'confirm' ? 'Review notes (optional)' : 'Rejection note (required)'}</span>
                <textarea
                  rows={3}
                  minLength={kind === 'reject' ? 3 : undefined}
                  maxLength={500}
                  {...form.register('note')}
                />
                <FieldError id="mon-usdt-note-error" message={form.formState.errors.note?.message} />
              </label>
              {kind === 'confirm' && !payment.txHash && (
                <label className="field span-two">
                  <span>Transaction hash</span>
                  <input
                    {...form.register('txHash')}
                    placeholder="64-character transaction hash"
                    maxLength={64}
                  />
                  <FieldError id="mon-usdt-hash-error" message={form.formState.errors.txHash?.message} />
                </label>
              )}
            </div>
          )}
        </ValidatedForm>
        {kind === 'confirm' && (
          <p className="mon-note">
            Confirm only after verifying the exact amount and wallet on the block explorer. Confirmation
            automatically issues the expert certificate or unlocks the internship credential pack.
          </p>
        )}
      </DialogBody>
    </ConfirmDialog>
  );
}
