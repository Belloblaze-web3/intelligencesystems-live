import '../admin-monetization.css';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {
  selarBuyerAddSchema,
  selarBuyerImportSchema,
  selarCodeCreateSchema,
  selarProductCreateSchema,
  selarProductUpdateSchema,
  type AdminProgramDto,
  type AdminSelarBuyerDto,
  type AdminSelarCodeDto,
  type AdminSelarOverviewDto,
  type AdminSelarProductDto,
} from '@shared/api';
import { emailSchema, httpsUrlSchema, slugSchema } from '@shared/validation';
import { formatNaira } from '@shared/selar';
import { api } from '../api/client';
import { useToast } from '../contexts';
import { date, relative } from '../lib/format';
import {
  EmptyState,
  Eyebrow,
  FieldError,
  Loading,
  PageHeading,
  Pill,
  QueryState,
  ValidatedForm,
} from '../components/ui';

const nairaToKobo = (value: string) => (value === '' ? 0 : Math.round(Number(value) * 100));

const editSchema = z.object({
  title: z.string().trim().min(3, 'At least 3 characters.').max(160),
  tagline: z.string().trim().max(300),
  selarUrl: z.union([z.literal(''), httpsUrlSchema]),
  priceNaira: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/, 'Enter an amount in naira, e.g. 15000.')
    .refine((value) => Number(value) > 0, 'Set a price above zero.'),
  downloadUrl: z.union([z.literal(''), httpsUrlSchema]),
  isActive: z.boolean(),
  sortOrder: z.number().int().min(0).max(10_000),
});

const importSchema = z.object({ csv: z.string().trim().min(3, 'Paste at least one e-mail address.') });
const addBuyerSchema = z.object({
  email: emailSchema,
  orderReference: z.string().trim().max(120).optional(),
});
const codeSchema = z.object({
  count: z.number().int().min(1).max(500),
  label: z.string().trim().max(120),
  maxRedemptions: z.number().int().min(1).max(10_000),
  expiresInDays: z.number().int().min(0).max(3650).optional(),
});
function downloadText(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function AdminSelar() {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const overview = useQuery({
    queryKey: ['admin-selar-overview'],
    queryFn: () => api<AdminSelarOverviewDto>('/admin/selar/overview'),
  });
  const products = useQuery({
    queryKey: ['admin-selar-products'],
    queryFn: () => api<{ items: AdminSelarProductDto[] }>('/admin/selar/products'),
  });
  const selected = products.data?.items.find((item) => item.id === selectedId) ?? null;
  const stats = [
    {
      label: 'Products',
      value: String(overview.data?.products ?? '—'),
      note: `${overview.data?.activeProducts ?? 0} live on the store`,
    },
    {
      label: 'Selar buyers',
      value: String(overview.data?.buyers ?? '—'),
      note: 'Active, allow-listed e-mails',
    },
    {
      label: 'Unlocked',
      value: String(overview.data?.redeemed ?? '—'),
      note: 'Learner accounts with access',
    },
    {
      label: 'Access codes',
      value: String(overview.data?.accessCodes ?? '—'),
      note: 'Unused codes available',
    },
    {
      label: 'Recorded sales',
      value: overview.data ? formatNaira(overview.data.revenueKobo) : '—',
      note: 'Sum of allow-listed buyer prices',
    },
  ];
  return (
    <div className="mon-page mon-stack">
      <PageHeading
        eyebrow="Selar store"
        title={
          <>
            Courses sold on Selar. <span className="mon-heading-accent">Verified access here.</span>
          </>
        }
        description="Publish paid courses and guides through Selar, then give each buyer access by matching the e-mail they paid with, or by handing out one-time access codes."
      />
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
      <section className="admin-panel mon-info">
        <Eyebrow>How access works</Eyebrow>
        <h2>One purchase, one verified learner.</h2>
        <ol className="mon-info-steps">
          <li>
            Create the product on Selar and set its post-purchase redirect to <code>/unlock</code>.
          </li>
          <li>Switch the product on here with its Selar link and price.</li>
          <li>
            Import buyers from your Selar orders export (or issue access codes), and the learner unlocks the
            course with their account e-mail.
          </li>
        </ol>
        <p className="mon-note">
          Courses switched on here leave the free curriculum and appear only in the Academy store.
        </p>
      </section>

      <section className="admin-panel mon-section">
        <div className="mon-section-head">
          <h2>Products</h2>
          <small>Choose a product to manage buyers and codes</small>
        </div>
        {products.isPending ? (
          <Loading />
        ) : products.error ? (
          <QueryState error={products.error} retry={() => void products.refetch()} />
        ) : !products.data!.items.length ? (
          <EmptyState title="No products yet." />
        ) : (
          <div className="table-wrap">
            <table>
              <caption className="sr-only">Selar products</caption>
              <thead>
                <tr>
                  <th scope="col">Product</th>
                  <th scope="col">Price</th>
                  <th scope="col">Selar link</th>
                  <th scope="col">Status</th>
                  <th scope="col">Buyers</th>
                  <th scope="col">Codes</th>
                  <th scope="col">Manage</th>
                </tr>
              </thead>
              <tbody>
                {products.data!.items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.title}</strong>
                      <small>
                        {item.kind === 'course'
                          ? `Course · ${item.totals.lessons} lessons`
                          : 'Digital download'}
                      </small>
                    </td>
                    <td>{formatNaira(item.priceKobo)}</td>
                    <td>
                      {item.selarUrl ? (
                        <a href={item.selarUrl} target="_blank" rel="noopener noreferrer">
                          Open on Selar ↗
                        </a>
                      ) : (
                        <small>Not added</small>
                      )}
                    </td>
                    <td>
                      <Pill tone={item.isActive ? 'lime' : 'default'}>
                        {item.isActive ? 'Live' : 'Hidden'}
                      </Pill>
                    </td>
                    <td>
                      {item.buyerCount}
                      <small>{item.redeemedCount} unlocked</small>
                    </td>
                    <td>{item.activeCodeCount}</td>
                    <td>
                      <button
                        type="button"
                        className="button button-outline button-small"
                        onClick={() => setSelectedId(item.id)}
                      >
                        Manage
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selected && <ProductPanel key={selected.id} product={selected} onClose={() => setSelectedId(null)} />}

      <AddProduct products={products.data?.items ?? []} />
    </div>
  );
}

/* ------------------------------------------------------------------ product panel */

function ProductPanel({ product, onClose }: { product: AdminSelarProductDto; onClose: () => void }) {
  const [tab, setTab] = useState<'settings' | 'buyers' | 'codes'>('settings');
  return (
    <section className="admin-panel mon-section" aria-label={`Manage ${product.title}`}>
      <div className="mon-section-head">
        <div>
          <Eyebrow>{product.kind === 'course' ? 'Course product' : 'Download product'}</Eyebrow>
          <h2>{product.title}</h2>
        </div>
        <button type="button" className="text-link" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="editor-tabs mon-tabs" role="tablist" aria-label="Product sections">
        {(['settings', 'buyers', 'codes'] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            className={tab === value ? 'active' : ''}
            onClick={() => setTab(value)}
          >
            {value === 'settings' ? 'Settings' : value === 'buyers' ? 'Buyers' : 'Access codes'}
          </button>
        ))}
      </div>
      {tab === 'settings' && <ProductSettings product={product} />}
      {tab === 'buyers' && <BuyersPanel product={product} />}
      {tab === 'codes' && <CodesPanel product={product} />}
    </section>
  );
}

function ProductSettings({ product }: { product: AdminSelarProductDto }) {
  const queryClient = useQueryClient();
  const { toast, apiError } = useToast();
  const save = useMutation({
    mutationFn: (values: z.output<typeof editSchema>) =>
      api(`/admin/selar/products/${product.id}`, {
        method: 'PATCH',
        body: selarProductUpdateSchema.parse({
          title: values.title,
          tagline: values.tagline,
          selarUrl: values.selarUrl,
          priceKobo: nairaToKobo(values.priceNaira),
          isActive: values.isActive,
          sortOrder: values.sortOrder,
          ...(product.kind === 'download' ? { downloadUrl: values.downloadUrl || null } : {}),
        }),
      }),
    onSuccess: async () => {
      toast('Product saved.', 'success');
      await queryClient.invalidateQueries({ queryKey: ['admin-selar-products'] });
    },
    onError: apiError,
  });
  return (
    <ValidatedForm
      schema={editSchema}
      submitLabel="Save product"
      defaultValues={{
        title: product.title,
        tagline: product.tagline,
        selarUrl: product.selarUrl,
        priceNaira: String(product.priceKobo / 100),
        downloadUrl: '',
        isActive: product.isActive,
        sortOrder: product.sortOrder,
      }}
      submit={async (values) => {
        await save.mutateAsync(values);
      }}
    >
      {(form) => (
        <div className="form-grid">
          <label className="field">
            <span>Title</span>
            <input {...form.register('title')} />
            <FieldError id="selar-title-error" message={form.formState.errors.title?.message} />
          </label>
          <label className="field">
            <span>Price (naira)</span>
            <input inputMode="decimal" {...form.register('priceNaira')} />
            <FieldError id="selar-price-error" message={form.formState.errors.priceNaira?.message} />
          </label>
          <label className="field span-two">
            <span>Tagline</span>
            <input {...form.register('tagline')} />
          </label>
          <label className="field span-two">
            <span>Selar product link</span>
            <input placeholder="https://selar.co/…" {...form.register('selarUrl')} />
            <FieldError id="selar-url-error" message={form.formState.errors.selarUrl?.message} />
          </label>
          {product.kind === 'download' && (
            <label className="field span-two">
              <span>Download link revealed after unlock</span>
              <input placeholder="https://…/guide.pdf" {...form.register('downloadUrl')} />
              <FieldError id="selar-download-error" message={form.formState.errors.downloadUrl?.message} />
              {product.downloadUrl && <small>Current: {product.downloadUrl}</small>}
            </label>
          )}
          <label className="field">
            <span>Order on the store</span>
            <input
              type="number"
              min="0"
              max="10000"
              {...form.register('sortOrder', { valueAsNumber: true })}
            />
          </label>
          <label className="field">
            <span>Live on the store</span>
            <input type="checkbox" {...form.register('isActive')} />
            <small>Courses that are live leave the free curriculum.</small>
          </label>
        </div>
      )}
    </ValidatedForm>
  );
}

function BuyersPanel({ product }: { product: AdminSelarProductDto }) {
  const queryClient = useQueryClient();
  const { toast, apiError } = useToast();
  const buyers = useQuery({
    queryKey: ['admin-selar-buyers', product.id],
    queryFn: () => api<{ items: AdminSelarBuyerDto[] }>(`/admin/selar/products/${product.id}/buyers`),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['admin-selar-buyers', product.id] });
  const importBuyers = useMutation({
    mutationFn: (csv: string) =>
      api<{ received: number; skipped: number; duplicates: number; changed: number }>(
        `/admin/selar/products/${product.id}/buyers/import`,
        { method: 'POST', body: selarBuyerImportSchema.parse({ csv, note: '' }) },
      ),
    onSuccess: async (result) => {
      toast(
        `Imported ${result.received} e-mail(s) (${result.changed} new or restored, ${result.skipped} skipped, ${result.duplicates} duplicates).`,
        'success',
      );
      await refresh();
    },
    onError: apiError,
  });
  const addBuyer = useMutation({
    mutationFn: (values: z.output<typeof addBuyerSchema>) =>
      api(`/admin/selar/products/${product.id}/buyers`, {
        method: 'POST',
        body: selarBuyerAddSchema.parse({
          email: values.email,
          orderReference: values.orderReference,
          note: '',
        }),
      }),
    onSuccess: async () => {
      toast('Buyer added.', 'success');
      await refresh();
    },
    onError: apiError,
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api(`/admin/selar/buyers/${id}/revoke`, { method: 'POST' }),
    onSuccess: async () => {
      toast('Buyer revoked and their access removed.', 'success');
      await refresh();
    },
    onError: apiError,
  });
  return (
    <div className="mon-stack">
      <ValidatedForm
        schema={importSchema}
        submitLabel="Import buyers"
        defaultValues={{ csv: '' }}
        submit={async (values) => {
          await importBuyers.mutateAsync(values.csv);
        }}
      >
        {(form) => (
          <label className="field">
            <span>Paste a Selar orders export (CSV or TSV) or a list of e-mail addresses, one per line</span>
            <textarea
              rows={6}
              placeholder={'Buyer Email,Order ID\nada@example.com,ORD-100'}
              {...form.register('csv')}
            />
            <FieldError id="selar-csv-error" message={form.formState.errors.csv?.message} />
          </label>
        )}
      </ValidatedForm>
      <ValidatedForm
        schema={addBuyerSchema}
        submitLabel="Add buyer"
        defaultValues={{ email: '', orderReference: '' }}
        submit={async (values) => {
          await addBuyer.mutateAsync(values);
        }}
      >
        {(form) => (
          <div className="form-grid">
            <label className="field">
              <span>Buyer e-mail</span>
              <input type="email" {...form.register('email')} />
              <FieldError id="selar-buyer-email-error" message={form.formState.errors.email?.message} />
            </label>
            <label className="field">
              <span>Selar order reference (optional)</span>
              <input {...form.register('orderReference')} />
            </label>
          </div>
        )}
      </ValidatedForm>
      {buyers.isPending ? (
        <Loading />
      ) : buyers.error ? (
        <QueryState error={buyers.error} retry={() => void buyers.refetch()} />
      ) : !buyers.data!.items.length ? (
        <EmptyState title="No buyers yet.">
          <p>Import your Selar orders or add buyers manually.</p>
        </EmptyState>
      ) : (
        <div className="table-wrap">
          <table>
            <caption className="sr-only">Buyers of {product.title}</caption>
            <thead>
              <tr>
                <th scope="col">E-mail</th>
                <th scope="col">Order</th>
                <th scope="col">Status</th>
                <th scope="col">Added</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {buyers.data!.items.map((buyer) => (
                <tr key={buyer.id}>
                  <td>{buyer.email}</td>
                  <td>{buyer.orderReference ?? '—'}</td>
                  <td>
                    <Pill tone={buyer.revokedAt ? 'orange' : buyer.redeemedAt ? 'lime' : 'default'}>
                      {buyer.revokedAt ? 'Revoked' : buyer.redeemedAt ? 'Unlocked' : 'Waiting'}
                    </Pill>
                    {buyer.redeemedUser && (
                      <small>{buyer.redeemedUser.name || buyer.redeemedUser.email}</small>
                    )}
                  </td>
                  <td>
                    {relative(buyer.createdAt)}
                    {buyer.redeemedAt && <small>Unlocked {date(buyer.redeemedAt, true)}</small>}
                  </td>
                  <td>
                    {!buyer.revokedAt && (
                      <button
                        type="button"
                        className="button button-outline button-small"
                        onClick={() => revoke.mutate(buyer.id)}
                        disabled={revoke.isPending}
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
      )}
    </div>
  );
}

function CodesPanel({ product }: { product: AdminSelarProductDto }) {
  const queryClient = useQueryClient();
  const { toast, apiError } = useToast();
  const [fresh, setFresh] = useState<string[]>([]);
  const [now] = useState(() => Date.now());
  const codes = useQuery({
    queryKey: ['admin-selar-codes', product.id],
    queryFn: () => api<{ items: AdminSelarCodeDto[] }>(`/admin/selar/products/${product.id}/codes`),
  });
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin-selar-codes', product.id] }),
      queryClient.invalidateQueries({ queryKey: ['admin-selar-products'] }),
    ]);
  const create = useMutation({
    mutationFn: (values: z.output<typeof codeSchema>) =>
      api<{ codes: string[] }>(`/admin/selar/products/${product.id}/codes`, {
        method: 'POST',
        body: selarCodeCreateSchema.parse({
          count: values.count,
          label: values.label,
          maxRedemptions: values.maxRedemptions,
          ...(values.expiresInDays
            ? { expiresAt: new Date(Date.now() + values.expiresInDays * 86_400_000).toISOString() }
            : {}),
        }),
      }),
    onSuccess: async (result) => {
      setFresh(result.codes);
      await refresh();
    },
    onError: apiError,
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api(`/admin/selar/codes/${id}/revoke`, { method: 'POST' }),
    onSuccess: async () => {
      toast('Access code cancelled.', 'success');
      await refresh();
    },
    onError: apiError,
  });
  return (
    <div className="mon-stack">
      <ValidatedForm
        schema={codeSchema}
        submitLabel="Generate codes"
        defaultValues={{ count: 10, label: '', maxRedemptions: 1, expiresInDays: undefined }}
        submit={async (values) => {
          setFresh([]);
          await create.mutateAsync(values);
        }}
      >
        {(form) => (
          <div className="form-grid">
            <label className="field">
              <span>How many codes</span>
              <input type="number" min="1" max="500" {...form.register('count', { valueAsNumber: true })} />
              <FieldError id="selar-count-error" message={form.formState.errors.count?.message} />
            </label>
            <label className="field">
              <span>Uses per code</span>
              <input
                type="number"
                min="1"
                max="10000"
                {...form.register('maxRedemptions', { valueAsNumber: true })}
              />
              <small>1 = one learner only (recommended).</small>
            </label>
            <label className="field">
              <span>Label (optional)</span>
              <input placeholder="e.g. Gift batch, launch promo" {...form.register('label')} />
            </label>
            <label className="field">
              <span>Expires after (days, optional)</span>
              <input
                type="number"
                min="0"
                max="3650"
                {...form.register('expiresInDays', {
                  setValueAs: (value: string) => (value === '' ? undefined : Number(value)),
                })}
              />
            </label>
          </div>
        )}
      </ValidatedForm>
      {fresh.length > 0 && (
        <div className="notice" role="status">
          <p>
            <strong>Copy these codes now.</strong> For security they are shown once; only a hash is stored.
          </p>
          <textarea readOnly rows={Math.min(10, fresh.length)} value={fresh.join('\n')} />
          <div className="selar-card-actions">
            <button
              type="button"
              className="button button-primary button-small"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(fresh.join('\n'));
                  toast('Codes copied.', 'success');
                } catch {
                  toast('Could not copy. Select the codes and copy them manually.', 'error');
                }
              }}
            >
              Copy codes
            </button>
            <button
              type="button"
              className="button button-outline button-small"
              onClick={() => downloadText(`selar-codes-${product.slug}.txt`, `${fresh.join('\n')}\n`)}
            >
              Download .txt
            </button>
            <button type="button" className="text-link" onClick={() => setFresh([])}>
              Hide
            </button>
          </div>
        </div>
      )}
      {codes.isPending ? (
        <Loading />
      ) : codes.error ? (
        <QueryState error={codes.error} retry={() => void codes.refetch()} />
      ) : !codes.data!.items.length ? (
        <EmptyState title="No access codes yet.">
          <p>Generate codes to give access to buyers you cannot match by e-mail.</p>
        </EmptyState>
      ) : (
        <div className="table-wrap">
          <table>
            <caption className="sr-only">Access codes for {product.title}</caption>
            <thead>
              <tr>
                <th scope="col">Label</th>
                <th scope="col">Used</th>
                <th scope="col">Expires</th>
                <th scope="col">Created</th>
                <th scope="col">Status</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {codes.data!.items.map((code) => {
                const expired = code.expiresAt && new Date(code.expiresAt).getTime() < now;
                const state = code.revokedAt
                  ? { label: 'Cancelled', tone: 'orange' }
                  : expired
                    ? { label: 'Expired', tone: 'orange' }
                    : code.redemptions >= code.maxRedemptions
                      ? { label: 'Used', tone: 'cyan' }
                      : { label: 'Available', tone: 'lime' };
                return (
                  <tr key={code.id}>
                    <td>{code.label || '—'}</td>
                    <td>
                      {code.redemptions} / {code.maxRedemptions}
                    </td>
                    <td>{code.expiresAt ? date(code.expiresAt) : 'Never'}</td>
                    <td>{relative(code.createdAt)}</td>
                    <td>
                      <Pill tone={state.tone}>{state.label}</Pill>
                    </td>
                    <td>
                      {!code.revokedAt && state.label === 'Available' && (
                        <button
                          type="button"
                          className="button button-outline button-small"
                          onClick={() => revoke.mutate(code.id)}
                          disabled={revoke.isPending}
                        >
                          Cancel
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ create product */

type NewProduct =
  | { kind: 'course'; programId: string; selarUrl: string; priceNaira: string }
  | {
      kind: 'download';
      slug: string;
      title: string;
      tagline: string;
      selarUrl: string;
      priceNaira: string;
      downloadUrl: string;
    };

function AddProduct({ products }: { products: AdminSelarProductDto[] }) {
  const queryClient = useQueryClient();
  const { toast, apiError } = useToast();
  const [kind, setKind] = useState<'course' | 'download'>('course');
  const programs = useQuery({
    queryKey: ['admin-programs'],
    queryFn: () => api<{ items: AdminProgramDto[] }>('/admin/programs'),
  });
  const usedProgramSlugs = new Set(products.map((item) => item.program?.slug).filter(Boolean));
  const available = (programs.data?.items ?? []).filter((program) => !usedProgramSlugs.has(program.slug));
  const create = useMutation({
    mutationFn: (values: NewProduct) =>
      api('/admin/selar/products', {
        method: 'POST',
        body:
          values.kind === 'course'
            ? selarProductCreateSchema.parse({
                kind: 'course',
                programId: values.programId,
                selarUrl: values.selarUrl,
                priceKobo: nairaToKobo(values.priceNaira),
              })
            : selarProductCreateSchema.parse({
                kind: 'download',
                slug: values.slug,
                title: values.title,
                tagline: values.tagline,
                descriptionMd: '',
                selarUrl: values.selarUrl,
                priceKobo: nairaToKobo(values.priceNaira),
                downloadUrl: values.downloadUrl,
              }),
      }),
    onSuccess: async () => {
      toast('Product created. Add its Selar link, then switch it on.', 'success');
      await queryClient.invalidateQueries({ queryKey: ['admin-selar-products'] });
    },
    onError: apiError,
  });
  return (
    <section className="admin-panel mon-section">
      <div className="mon-section-head">
        <h2>Add a product</h2>
        <small>A program can have one course product</small>
      </div>
      <div className="editor-tabs mon-tabs" role="tablist" aria-label="Product type">
        <button type="button" role="tab" aria-selected={kind === 'course'} onClick={() => setKind('course')}>
          Course from the curriculum
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={kind === 'download'}
          onClick={() => setKind('download')}
        >
          Digital download
        </button>
      </div>
      {kind === 'course' ? (
        available.length ? (
          <ValidatedForm
            schema={z.object({
              kind: z.literal('course'),
              programId: z.uuid('Choose a program.'),
              selarUrl: z.union([z.literal(''), httpsUrlSchema]),
              priceNaira: z.string().regex(/^\d+(\.\d{1,2})?$/, 'Enter an amount in naira, e.g. 15000.'),
            })}
            submitLabel="Add course product"
            defaultValues={{ kind: 'course', programId: available[0]!.id, selarUrl: '', priceNaira: '15000' }}
            submit={async (values) => {
              await create.mutateAsync(values);
            }}
          >
            {(form) => (
              <div className="form-grid">
                <label className="field">
                  <span>Program</span>
                  <select {...form.register('programId')}>
                    {available.map((program) => (
                      <option key={program.id} value={program.id}>
                        {program.title} ({program.status})
                      </option>
                    ))}
                  </select>
                  <FieldError id="selar-program-error" message={form.formState.errors.programId?.message} />
                </label>
                <label className="field">
                  <span>Price (naira)</span>
                  <input inputMode="decimal" {...form.register('priceNaira')} />
                  <FieldError
                    id="selar-new-price-error"
                    message={form.formState.errors.priceNaira?.message}
                  />
                </label>
                <label className="field span-two">
                  <span>Selar product link (optional for now)</span>
                  <input placeholder="https://selar.co/…" {...form.register('selarUrl')} />
                  <FieldError id="selar-new-url-error" message={form.formState.errors.selarUrl?.message} />
                </label>
              </div>
            )}
          </ValidatedForm>
        ) : (
          <EmptyState title="Every program already has a Selar product." />
        )
      ) : (
        <ValidatedForm
          schema={z.object({
            kind: z.literal('download'),
            slug: slugSchema,
            title: z.string().trim().min(3, 'At least 3 characters.').max(160),
            tagline: z.string().trim().max(300),
            selarUrl: z.union([z.literal(''), httpsUrlSchema]),
            priceNaira: z.string().regex(/^\d+(\.\d{1,2})?$/, 'Enter an amount in naira, e.g. 2500.'),
            downloadUrl: z.union([z.literal(''), httpsUrlSchema]),
          })}
          submitLabel="Add download product"
          defaultValues={{
            kind: 'download',
            slug: '',
            title: '',
            tagline: '',
            selarUrl: '',
            priceNaira: '2500',
            downloadUrl: '',
          }}
          submit={async (values) => {
            await create.mutateAsync(values);
          }}
        >
          {(form) => (
            <div className="form-grid">
              <label className="field">
                <span>Title</span>
                <input {...form.register('title')} />
                <FieldError id="selar-dl-title-error" message={form.formState.errors.title?.message} />
              </label>
              <label className="field">
                <span>Slug</span>
                <input placeholder="ai-productivity-starter-kit" {...form.register('slug')} />
                <FieldError id="selar-dl-slug-error" message={form.formState.errors.slug?.message} />
              </label>
              <label className="field span-two">
                <span>Tagline</span>
                <input {...form.register('tagline')} />
              </label>
              <label className="field">
                <span>Price (naira)</span>
                <input inputMode="decimal" {...form.register('priceNaira')} />
                <FieldError id="selar-dl-price-error" message={form.formState.errors.priceNaira?.message} />
              </label>
              <label className="field">
                <span>Selar product link</span>
                <input placeholder="https://selar.co/…" {...form.register('selarUrl')} />
                <FieldError id="selar-dl-url-error" message={form.formState.errors.selarUrl?.message} />
              </label>
              <label className="field span-two">
                <span>Download link revealed after unlock</span>
                <input placeholder="https://…/guide.pdf" {...form.register('downloadUrl')} />
                <FieldError
                  id="selar-dl-download-error"
                  message={form.formState.errors.downloadUrl?.message}
                />
              </label>
            </div>
          )}
        </ValidatedForm>
      )}
    </section>
  );
}
