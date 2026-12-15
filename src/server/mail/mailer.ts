import nodemailer, { type Transporter } from 'nodemailer';
import type { AppConfig } from '../config';
import type { Database } from '../db/pool';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface MailDriver {
  readonly name: string;
  send(message: MailMessage): Promise<void>;
}

export class ConsoleMailDriver implements MailDriver {
  readonly name = 'console';
  constructor(private readonly log: (message: string) => void = console.log) {}
  async send(message: MailMessage): Promise<void> {
    this.log(
      `[mail:console] to=${message.to} subject="${message.subject}" (set RESEND_API_KEY or SMTP_HOST to deliver)`,
    );
  }
}

/** Used by tests and local E2E runs. Emails stay in process memory. */
export class MemoryMailDriver implements MailDriver {
  readonly name = 'memory';
  readonly sent: MailMessage[] = [];
  async send(message: MailMessage): Promise<void> {
    this.sent.push(message);
  }
  reset() {
    this.sent.length = 0;
  }
  lastTo(to: string): MailMessage | undefined {
    for (let index = this.sent.length - 1; index >= 0; index -= 1)
      if (this.sent[index]!.to.toLowerCase() === to.toLowerCase()) return this.sent[index];
    return undefined;
  }
}

/** HTTPS API driver. Works on Render's free plan, which blocks outbound SMTP ports. */
export class ResendMailDriver implements MailDriver {
  readonly name = 'resend';
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    private readonly replyTo?: string,
  ) {}
  async send(message: MailMessage): Promise<void> {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${this.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: this.from,
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
        ...(this.replyTo ? { reply_to: this.replyTo } : {}),
      }),
    });
    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new Error(`Resend API ${response.status}: ${body.slice(0, 300)}`);
    }
  }
}

export class SmtpMailDriver implements MailDriver {
  readonly name = 'smtp';
  private readonly transport: Transporter;
  constructor(
    private readonly from: string,
    options: { host: string; port: number; secure: boolean; user?: string; pass?: string; replyTo?: string },
  ) {
    this.transport = nodemailer.createTransport({
      host: options.host,
      port: options.port,
      secure: options.secure,
      auth: options.user ? { user: options.user, pass: options.pass ?? '' } : undefined,
    });
    this.replyTo = options.replyTo;
  }
  private readonly replyTo?: string;
  async send(message: MailMessage): Promise<void> {
    await this.transport.sendMail({
      from: this.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
      replyTo: this.replyTo,
    });
  }
}

export function createMailDriver(
  config: AppConfig,
  log: (message: string) => void = console.log,
): MailDriver {
  const { mail } = config;
  if (mail.driver === 'memory') return new MemoryMailDriver();
  if (mail.driver === 'resend') {
    if (!mail.resendApiKey) throw new Error('MAIL_DRIVER=resend requires RESEND_API_KEY.');
    return new ResendMailDriver(mail.resendApiKey, mail.from, mail.replyTo);
  }
  if (mail.driver === 'smtp') {
    if (!mail.smtp.host) throw new Error('MAIL_DRIVER=smtp requires SMTP_HOST.');
    return new SmtpMailDriver(mail.from, { ...mail.smtp, host: mail.smtp.host, replyTo: mail.replyTo });
  }
  return new ConsoleMailDriver(log);
}

interface OutboxRow {
  id: string;
  seq: string | number;
  recipient: string;
  subject: string;
  body_text: string;
  body_html: string;
  attempts: number;
}

export interface EnqueueOptions {
  kind: string;
  dedupeKey?: string;
  /** If a row with this dedupe key exists, do nothing and return false. */
}

/** Durable, at-least-once email delivery with exponential backoff and a max attempt count. */
export class OutboxWorker {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private stopped = false;
  constructor(
    private readonly db: Database,
    private readonly driver: MailDriver,
    private readonly log: (message: string) => void = () => undefined,
    private readonly options: { maxAttempts?: number; intervalMs?: number } = {},
  ) {}

  async enqueue(message: MailMessage, options: EnqueueOptions): Promise<boolean> {
    const result = await this.db.query(
      `INSERT INTO notification_outbox (kind, recipient, subject, body_text, body_html, dedupe_key)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (dedupe_key) DO NOTHING`,
      [options.kind, message.to, message.subject, message.text, message.html, options.dedupeKey ?? null],
    );
    return (result.rowCount ?? 0) > 0;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(
      () =>
        void this.processDue().catch((error) => this.log(`Outbox worker error: ${(error as Error).message}`)),
      this.options.intervalMs ?? 5000,
    );
    this.timer.unref();
    void this.processDue().catch((error) => this.log(`Outbox worker error: ${(error as Error).message}`));
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Sends up to `limit` due emails. Safe to call concurrently: rows are claimed atomically. */
  async processDue(limit = 10): Promise<number> {
    if (this.running || this.stopped) return 0;
    this.running = true;
    try {
      const rows = await this.db.many<OutboxRow>(
        `UPDATE notification_outbox SET next_attempt_at = now() + interval '3 minutes'
         WHERE id IN (
           SELECT id FROM notification_outbox
           WHERE status = 'pending' AND next_attempt_at <= now()
           ORDER BY seq
           LIMIT $1
           FOR UPDATE SKIP LOCKED
         )
         RETURNING id, seq, recipient, subject, body_text, body_html, attempts`,
        [limit],
      );
      // RETURNING does not preserve subquery order: sort explicitly by the monotonic sequence.
      rows.sort((a, b) => Number(a.seq) - Number(b.seq));
      for (const row of rows) {
        try {
          await this.driver.send({
            to: row.recipient,
            subject: row.subject,
            text: row.body_text,
            html: row.body_html,
          });
          await this.db.query(
            `UPDATE notification_outbox SET status = 'sent', sent_at = now(), last_error = NULL WHERE id = $1`,
            [row.id],
          );
        } catch (error) {
          const attempts = row.attempts + 1;
          const maxAttempts = this.options.maxAttempts ?? 10;
          const delaySeconds = Math.min(3600, 30 * 2 ** Math.min(attempts - 1, 7));
          const message = String((error as Error).message || 'Mail delivery failed').slice(0, 500);
          if (attempts >= maxAttempts) {
            await this.db.query(
              `UPDATE notification_outbox SET status = 'failed', attempts = $2, last_error = $3 WHERE id = $1`,
              [row.id, attempts, message],
            );
            this.log(`Outbox: email ${row.id} permanently failed after ${attempts} attempts: ${message}`);
          } else {
            await this.db.query(
              `UPDATE notification_outbox SET attempts = $2, next_attempt_at = now() + ($3 * interval '1 second'), last_error = $4 WHERE id = $1`,
              [row.id, attempts, delaySeconds, message],
            );
            this.log(`Outbox: email ${row.id} failed (attempt ${attempts}); retrying in ${delaySeconds}s.`);
          }
        }
      }
      return rows.length;
    } finally {
      this.running = false;
    }
  }

  async retry(id: string): Promise<void> {
    await this.db.query(
      `UPDATE notification_outbox SET status = 'pending', attempts = 0, next_attempt_at = now(), last_error = NULL WHERE id = $1 AND status <> 'sent'`,
      [id],
    );
  }
}
