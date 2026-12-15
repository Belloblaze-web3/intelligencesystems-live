import type { AppContext } from './types';
import type { UserRow } from './types';
import * as templates from './mail/templates';

function link(ctx: AppContext, pathname: string, query?: Record<string, string>): string {
  const url = new URL(pathname, ctx.config.appOrigin);
  for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, value);
  return url.toString();
}

async function send(
  ctx: AppContext,
  kind: string,
  to: string,
  content: templates.EmailContent,
  dedupeKey?: string,
): Promise<void> {
  await ctx.outbox.enqueue(templates.toMailMessage(to, content, ctx.config.appOrigin), { kind, dedupeKey });
}

export async function sendVerificationEmail(
  ctx: AppContext,
  user: Pick<UserRow, 'id' | 'name' | 'email'>,
  rawToken: string,
): Promise<void> {
  await send(
    ctx,
    'verify_email',
    user.email,
    templates.verifyEmail(user.name, link(ctx, '/verify-email', { token: rawToken })),
  );
}

export async function sendWelcomeEmail(
  ctx: AppContext,
  user: Pick<UserRow, 'name' | 'email'>,
): Promise<void> {
  await send(ctx, 'welcome', user.email, templates.welcomeEmail(user.name, link(ctx, '/programs')));
}

export async function sendResetEmail(
  ctx: AppContext,
  user: Pick<UserRow, 'name' | 'email'>,
  rawToken: string,
): Promise<void> {
  await send(
    ctx,
    'reset_password',
    user.email,
    templates.resetPasswordEmail(user.name, link(ctx, '/reset-password', { token: rawToken })),
  );
}

export async function sendPasswordChangedEmail(
  ctx: AppContext,
  user: Pick<UserRow, 'name' | 'email'>,
): Promise<void> {
  await send(ctx, 'password_changed', user.email, templates.passwordChangedEmail(user.name));
}

export async function sendInviteEmail(
  ctx: AppContext,
  user: Pick<UserRow, 'name' | 'email'>,
  role: string,
  rawToken: string,
): Promise<void> {
  await send(
    ctx,
    'invite',
    user.email,
    templates.inviteEmail(user.name, role, link(ctx, '/accept-invite', { token: rawToken })),
  );
}

export async function sendApplicationReceived(
  ctx: AppContext,
  applicant: { name: string; email: string },
  roleTitle: string,
): Promise<void> {
  await send(
    ctx,
    'application_received',
    applicant.email,
    templates.applicationReceived(applicant.name, roleTitle),
  );
}

export async function sendApplicationNotification(
  ctx: AppContext,
  details: {
    id: string;
    role: string;
    name: string;
    email: string;
    phone: string;
    portfolio: string;
    linkedin: string;
    message: string;
  },
): Promise<void> {
  await send(
    ctx,
    'application_notification',
    ctx.config.mail.notificationTo,
    templates.applicationNotification(details, link(ctx, '/admin/applications')),
    `application:${details.id}`,
  );
}

export async function sendCertificateEmail(
  ctx: AppContext,
  user: Pick<UserRow, 'name' | 'email'>,
  title: string,
  verifyUrl: string,
): Promise<void> {
  await send(ctx, 'certificate_issued', user.email, templates.certificateIssued(user.name, title, verifyUrl));
}

export async function sendBadgeEmail(
  ctx: AppContext,
  user: Pick<UserRow, 'name' | 'email'>,
  badge: string,
  description: string,
): Promise<void> {
  await send(ctx, 'badge_earned', user.email, templates.badgeEarned(user.name, badge, description));
}
