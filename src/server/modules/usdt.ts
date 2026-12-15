import type { FastifyInstance } from 'fastify';
import {
  usdtOrderSchema,
  usdtReviewSchema,
  usdtSubmitSchema,
  type AdminUsdtPaymentDto,
  type PageDto,
  type UsdtConfigDto,
  type UsdtOptionDto,
  type UsdtPaymentDto,
  type UsdtPaymentKind,
  type UsdtPaymentStatus,
} from '../../shared/api';
import {
  EXPERT_CERTIFICATE,
  INTERNSHIP_CREDENTIAL_PACK,
  formatUsdt,
  usdtCentsFor,
} from '../../shared/pricing';
import { auditFromRequest } from '../audit';
import { badRequest, conflict, notFound, serviceUnavailable } from '../lib/errors';
import { iso, isoRequired, queryOf } from '../mappers';
import { requireAdmin, requireAuth, requireVerified } from '../security/sessions';
import { issueExpertCertificate, hasCompletionCertificate } from './certificates';
import { EVENTS, recordEvent } from '../lib/analytics';
import type { AppContext } from '../types';

const TX_HASH = /^[A-Fa-f0-9]{64}$/;

interface PaymentRow {
  id: string;
  user_id: string;
  kind: UsdtPaymentKind;
  reference_id: string | null;
  program_id: string | null;
  placement_id: string | null;
  title: string;
  amount_ngn_kobo: string | number;
  usdt_cents: string | number;
  rate_naira: string | number;
  network: string;
  wallet_address: string;
  status: UsdtPaymentStatus;
  tx_hash: string | null;
  note: string;
  certificate_id: string | null;
  confirmed_by: string | null;
  submitted_at: Date | null;
  confirmed_at: Date | null;
  created_at: Date;
  certificate_serial?: string | null;
  user_name?: string;
  user_email?: string;
}

function paymentDto(row: PaymentRow): UsdtPaymentDto {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    status: row.status,
    amountNgnKobo: Number(row.amount_ngn_kobo),
    usdtCents: Number(row.usdt_cents),
    rate: Number(row.rate_naira),
    network: row.network,
    walletAddress: row.wallet_address,
    txHash: row.tx_hash,
    note: row.note,
    certificateSerial: row.certificate_serial ?? null,
    submittedAt: iso(row.submitted_at),
    confirmedAt: iso(row.confirmed_at),
    createdAt: isoRequired(row.created_at),
  };
}

/** Whether a placement has been completed and its certificate issued, for the internship pack. */
async function internshipPlacementFor(ctx: AppContext, userId: string, serial: string) {
  return ctx.db.one<{
    placement_id: string;
    hours: number;
    role_title: string;
    organization_name: string | null;
    credential_paid_at: Date | null;
    certificate_id: string;
  }>(
    `SELECT pl.id AS placement_id, pl.hours, r.title AS role_title, o.name AS organization_name, pl.credential_paid_at, c.id AS certificate_id
     FROM certificates c JOIN internship_placements pl ON pl.id = c.internship_placement_id
     JOIN internship_roles r ON r.id = pl.role_id LEFT JOIN organizations o ON o.id = pl.organization_id
     WHERE c.serial = $1 AND c.user_id = $2 AND c.kind = 'internship' AND c.revoked_at IS NULL`,
    [serial, userId],
  );
}

export async function usdtRoutes(app: FastifyInstance): Promise<void> {
  const { db, config } = app.ctx;
  const { usdt } = config;

  app.get('/payments/usdt/config', async (req): Promise<UsdtConfigDto> => {
    const user = req.user;
    const options: UsdtOptionDto[] = [];
    if (user) {
      const programs = await db.many<{ id: string; slug: string; title: string }>(
        `SELECT p.id, p.slug, p.title FROM certificates c JOIN programs p ON p.id = c.program_id
         WHERE c.user_id = $1 AND c.kind = 'program' AND c.revoked_at IS NULL AND NOT EXISTS
           (SELECT 1 FROM certificates e WHERE e.user_id = c.user_id AND e.program_id = c.program_id AND e.kind = 'expert' AND e.revoked_at IS NULL)
         ORDER BY p.title LIMIT 5`,
        [user.id],
      );
      for (const program of programs) {
        options.push({
          kind: 'expert_certificate',
          title: `${program.title}: Expert Certificate`,
          description: EXPERT_CERTIFICATE.blurb,
          amountNgnKobo: EXPERT_CERTIFICATE.ngnKobo,
          usdtCents: usdtCentsFor(EXPERT_CERTIFICATE.ngnKobo, usdt.rate),
          available: usdt.enabled,
          unavailableReason: usdt.enabled ? null : 'USDT payments are not configured yet.',
        });
      }
      const interns = await db.many<{ serial: string; title: string }>(
        `SELECT c.serial, r.title AS title FROM certificates c JOIN internship_placements pl ON pl.id = c.internship_placement_id
         JOIN internship_roles r ON r.id = pl.role_id
         WHERE c.user_id = $1 AND c.kind = 'internship' AND c.revoked_at IS NULL AND pl.credential_paid_at IS NULL`,
        [user.id],
      );
      for (const intern of interns) {
        options.push({
          kind: 'internship_pack',
          title: `${intern.title}: certificate + letter of recommendation`,
          description: INTERNSHIP_CREDENTIAL_PACK.blurb,
          amountNgnKobo: INTERNSHIP_CREDENTIAL_PACK.ngnKobo,
          usdtCents: usdtCentsFor(INTERNSHIP_CREDENTIAL_PACK.ngnKobo, usdt.rate),
          available: usdt.enabled,
          unavailableReason: usdt.enabled ? null : 'USDT payments are not configured yet.',
        });
      }
    }
    return {
      enabled: usdt.enabled,
      network: usdt.network,
      walletAddress: usdt.walletAddress,
      rate: usdt.rate,
      explorerTxUrl: usdt.explorerTxUrl ?? null,
      options,
    };
  });

  app.post(
    '/payments/usdt/orders',
    { config: { rateLimit: { max: 10, timeWindow: 60_000 } } },
    async (req, reply) => {
      const user = await requireVerified(req);
      if (!usdt.enabled)
        throw serviceUnavailable('USDT payments are not available yet. Please contact the academy team.');
      const input = usdtOrderSchema.parse(req.body ?? {});
      let amount: number;
      let title: string;
      let programId: string | null = null;
      let placementId: string | null = null;
      let referenceId: string | null;

      if (input.kind === 'expert_certificate') {
        const program = await db.one<{ id: string; title: string }>(
          'SELECT id, title FROM programs WHERE slug = $1',
          [input.programSlug],
        );
        if (!program) throw notFound('Program not found.');
        if (!(await hasCompletionCertificate(app.ctx, user.id, program.id)))
          throw badRequest(
            'Earn the free certificate of completion first, then upgrade to the Expert Certificate.',
          );
        const existing = await db.one(
          "SELECT 1 FROM certificates WHERE user_id = $1 AND program_id = $2 AND kind = 'expert' AND revoked_at IS NULL",
          [user.id, program.id],
        );
        if (existing) throw conflict('You already hold the Expert Certificate for this program.');
        amount = EXPERT_CERTIFICATE.ngnKobo;
        title = `${program.title}: Expert Certificate`;
        programId = program.id;
        referenceId = program.id;
      } else {
        const placement = await internshipPlacementFor(app.ctx, user.id, input.serial);
        if (!placement) throw notFound('Internship certificate not found for your account.');
        if (placement.credential_paid_at) throw conflict('This credential pack is already unlocked.');
        amount = INTERNSHIP_CREDENTIAL_PACK.ngnKobo;
        title = `${placement.role_title}: certificate + letter of recommendation`;
        placementId = placement.placement_id;
        referenceId = placement.placement_id;
      }

      const usdtCents = usdtCentsFor(amount, usdt.rate);
      // Re-use an open request for the same item (one live payment per learner and item).
      const open = await db.one<PaymentRow>(
        `SELECT * FROM usdt_payments WHERE user_id = $1 AND kind = $2 AND reference_id IS NOT DISTINCT FROM $3 AND status IN ('pending','submitted') FOR UPDATE`,
        [user.id, input.kind, referenceId],
      );
      let payment: PaymentRow;
      if (open) {
        payment = (await db.one<PaymentRow>(
          `UPDATE usdt_payments SET usdt_cents = $2, rate_naira = $3, wallet_address = $4, network = $5, updated_at = now() WHERE id = $1 RETURNING *`,
          [open.id, usdtCents, usdt.rate, usdt.walletAddress, usdt.network],
        ))!;
      } else {
        try {
          payment = (await db.one<PaymentRow>(
            `INSERT INTO usdt_payments (user_id, kind, reference_id, program_id, placement_id, title, amount_ngn_kobo, usdt_cents, rate_naira, network, wallet_address)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
            [
              user.id,
              input.kind,
              referenceId,
              programId,
              placementId,
              title,
              amount,
              usdtCents,
              usdt.rate,
              usdt.network,
              usdt.walletAddress,
            ],
          ))!;
        } catch (error) {
          if ((error as { code?: string }).code === '23505')
            throw conflict('A payment for this item is already open. Refresh the page to see it.');
          throw error;
        }
      }
      await auditFromRequest(db, req, 'payment.usdt_order_created', 'usdt_payment', payment.id);
      recordEvent(db, EVENTS.checkoutStarted, {
        userId: user.id,
        metadata: { provider: 'usdt', kind: input.kind, currency: 'NGN', amountCents: amount },
      });
      reply.code(open ? 200 : 201);
      return paymentDto(payment);
    },
  );

  app.get('/me/usdt-payments', async (req): Promise<UsdtPaymentDto[]> => {
    const user = await requireAuth(req);
    const rows = await db.many<PaymentRow>(
      `SELECT p.*, c.serial AS certificate_serial FROM usdt_payments p LEFT JOIN certificates c ON c.id = p.certificate_id
       WHERE p.user_id = $1 ORDER BY p.created_at DESC LIMIT 50`,
      [user.id],
    );
    return rows.map(paymentDto);
  });

  app.post(
    '/me/usdt-payments/:id/submit',
    { config: { rateLimit: { max: 20, timeWindow: 60_000 } } },
    async (req) => {
      const user = await requireVerified(req);
      const { id } = req.params as { id: string };
      const input = usdtSubmitSchema.parse(req.body ?? {});
      if (!TX_HASH.test(input.txHash))
        throw badRequest('Enter the 64-character transaction hash.', {
          txHash: 'That is not a transaction hash.',
        });
      const row = await db.one<PaymentRow>('SELECT * FROM usdt_payments WHERE id = $1 AND user_id = $2', [
        id,
        user.id,
      ]);
      if (!row) throw notFound('Payment not found.');
      if (row.status === 'confirmed') throw conflict('This payment is already confirmed.');
      if (row.status === 'rejected' || row.status === 'expired')
        throw badRequest('This payment request has closed. Create a new one.');
      const taken = await db.one('SELECT 1 FROM usdt_payments WHERE tx_hash = $1 AND id <> $2', [
        input.txHash.toLowerCase(),
        id,
      ]);
      if (taken) throw conflict('That transaction has already been submitted.');
      const updated = await db.one<PaymentRow>(
        "UPDATE usdt_payments SET tx_hash = $2, status = 'submitted', submitted_at = COALESCE(submitted_at, now()), updated_at = now() WHERE id = $1 RETURNING *",
        [id, input.txHash.toLowerCase()],
      );
      await auditFromRequest(db, req, 'payment.usdt_submitted', 'usdt_payment', id);
      recordEvent(db, 'payment.usdt_submitted', {
        userId: user.id,
        metadata: { kind: row.kind, provider: 'usdt', currency: 'NGN' },
      });
      return paymentDto(updated!);
    },
  );
}

/** Admin review of USDT payments. Confirmation is a manual check against the block explorer. */
export async function adminUsdtRoutes(app: FastifyInstance): Promise<void> {
  const { db } = app.ctx;

  app.get('/usdt-payments', async (req): Promise<PageDto<AdminUsdtPaymentDto>> => {
    await requireAdmin(req);
    const query = queryOf(req.query) as Record<string, string | undefined>;
    const status = ['pending', 'submitted', 'confirmed', 'rejected', 'expired'].includes(query.status ?? '')
      ? query.status
      : null;
    const page = Math.max(1, Number(query.page ?? 1) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(query.pageSize ?? 20) || 20));
    const rows = await db.many<PaymentRow>(
      `SELECT p.*, c.serial AS certificate_serial, u.name AS user_name, u.email AS user_email, cb.name AS confirmed_by_name
       FROM usdt_payments p JOIN users u ON u.id = p.user_id LEFT JOIN users cb ON cb.id = p.confirmed_by
       LEFT JOIN certificates c ON c.id = p.certificate_id
       WHERE ($1::text IS NULL OR p.status = $1) ORDER BY p.created_at DESC LIMIT $2 OFFSET $3`,
      [status, pageSize, (page - 1) * pageSize],
    );
    const total = await db.count(
      'SELECT count(*) FROM usdt_payments WHERE ($1::text IS NULL OR status = $1)',
      [status],
    );
    return {
      items: rows.map((row) => ({
        ...paymentDto(row),
        user: { id: row.user_id, name: row.user_name ?? '', email: row.user_email ?? '' },
        confirmedBy: row.confirmed_by
          ? ((row as PaymentRow & { confirmed_by_name?: string }).confirmed_by_name ?? null)
          : null,
      })),
      total,
      page,
      pageSize,
    };
  });

  app.post('/usdt-payments/:id/confirm', async (req) => {
    const admin = await requireAdmin(req);
    const { id } = req.params as { id: string };
    const input = usdtReviewSchema.parse(req.body ?? {});
    const result = await db.withTx(async (client) => {
      const row = (
        await client.query<PaymentRow>('SELECT * FROM usdt_payments WHERE id = $1 FOR UPDATE', [id])
      ).rows[0];
      if (!row) throw notFound('Payment not found.');
      if (row.status === 'confirmed') return row;
      if (row.status !== 'submitted' && row.status !== 'pending')
        throw badRequest('This payment cannot be confirmed.');
      if (!row.tx_hash && !input.txHash) throw badRequest('Add the transaction hash before confirming.');
      return { ...row, tx_hash: row.tx_hash ?? input.txHash ?? null, note: input.note || row.note };
    });
    // Issue the credential outside the transaction so certificate signing failures do not strand the payment row.
    let certificateSerial: string | null = null;
    if (result.kind === 'expert_certificate' && result.program_id) {
      const cert = await issueExpertCertificate(app.ctx, result.user_id, result.program_id);
      certificateSerial = cert.serial;
    }
    if (result.kind === 'internship_pack' && result.placement_id) {
      await db.query(
        'UPDATE internship_placements SET credential_paid_at = now(), letter_issued_at = now() WHERE id = $1 AND credential_paid_at IS NULL',
        [result.placement_id],
      );
    }
    const updated = await db.one<PaymentRow>(
      `UPDATE usdt_payments SET status = 'confirmed', tx_hash = COALESCE(tx_hash, $2), note = $3, confirmed_by = $4, confirmed_at = now(), updated_at = now(),
         certificate_id = COALESCE((SELECT id FROM certificates WHERE serial = $5), certificate_id) WHERE id = $1 RETURNING *`,
      [id, result.tx_hash, input.note || result.note, admin.id, certificateSerial],
    );
    await auditFromRequest(db, req, 'payment.usdt_confirmed', 'usdt_payment', id);
    recordEvent(db, EVENTS.paymentCompleted, {
      userId: result.user_id,
      metadata: {
        provider: 'usdt',
        kind: result.kind,
        currency: 'NGN',
        amountCents: Number(result.amount_ngn_kobo),
      },
    });
    const withSerial = await db.one<PaymentRow>(
      `SELECT p.*, c.serial AS certificate_serial FROM usdt_payments p LEFT JOIN certificates c ON c.id = p.certificate_id WHERE p.id = $1`,
      [updated!.id],
    );
    return paymentDto(withSerial!);
  });

  app.post('/usdt-payments/:id/reject', async (req) => {
    await requireAdmin(req);
    const { id } = req.params as { id: string };
    const input = usdtReviewSchema.parse(req.body ?? {});
    if (!input.note) throw badRequest('Add a short note so the learner knows what happened.');
    const updated = await db.one<PaymentRow>(
      "UPDATE usdt_payments SET status = 'rejected', note = $2, updated_at = now() WHERE id = $1 AND status IN ('pending','submitted') RETURNING *",
      [id, input.note],
    );
    if (!updated) throw badRequest('This payment cannot be rejected.');
    await auditFromRequest(db, req, 'payment.usdt_rejected', 'usdt_payment', id);
    return paymentDto(updated);
  });

  /** Small helper used by tests and the operations page: the formatted amount owed. */
  app.get('/usdt-payments/:id', async (req) => {
    await requireAdmin(req);
    const { id } = req.params as { id: string };
    const row = await db.one<PaymentRow>('SELECT * FROM usdt_payments WHERE id = $1', [id]);
    if (!row) throw notFound('Payment not found.');
    return { ...paymentDto(row), formattedUsdt: formatUsdt(Number(row.usdt_cents)) };
  });
}
