import { APP_NAME } from '../../shared/constants';
import { escapeHtml } from '../lib/crypto';
import type { MailMessage } from './mailer';

export interface EmailContent {
  subject: string;
  text: string;
  html: string;
}

const brand = {
  bg: '#070a22',
  panel: '#0e1435',
  text: '#f4f6ff',
  muted: '#8b95bd',
  accent: '#b8f57a',
  cyan: '#62e7ff',
  line: 'rgba(185,196,255,.15)',
};

function layout(
  title: string,
  bodyHtml: string,
  footerNote = 'You are receiving this email because of your account on the Intelligence Systems Academy.',
): string {
  return `<!doctype html><html lang="en"><body style="margin:0;background:#f2f4fb;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#111633">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f4fb;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:${brand.bg};border-radius:14px;overflow:hidden">
<tr><td style="padding:28px 32px 8px"><div style="font-size:12px;letter-spacing:.14em;color:${brand.cyan};font-weight:700">INTELLIGENCE SYSTEMS</div>
<div style="font-size:24px;line-height:1.25;color:${brand.text};font-weight:700;margin-top:10px">${escapeHtml(title)}</div></td></tr>
<tr><td style="padding:18px 32px 30px;font-size:15px;line-height:1.6;color:${brand.text}">${bodyHtml}</td></tr>
<tr><td style="padding:18px 32px;background:${brand.panel};border-top:1px solid ${brand.line};font-size:12px;line-height:1.6;color:${brand.muted}">
${escapeHtml(APP_NAME)} · <a href="{{APP_URL}}" style="color:${brand.cyan};text-decoration:none">{{APP_URL}}</a><br>${escapeHtml(footerNote)}</td></tr>
</table></td></tr></table></body></html>`;
}

function button(label: string, href: string): string {
  return `<p style="margin:24px 0"><a href="${escapeHtml(href)}" style="display:inline-block;background:${brand.accent};color:#08122b;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px">${escapeHtml(label)}</a></p>`;
}

function para(text: string): string {
  return `<p style="margin:0 0 14px">${escapeHtml(text)}</p>`;
}

const signoff = `<p style="margin:22px 0 0;color:${brand.muted}">— The Intelligence Systems Academy team</p>`;

function finish(subject: string, text: string, html: string): EmailContent {
  return { subject, text, html };
}

export function verifyEmail(name: string, link: string): EmailContent {
  return finish(
    'Verify your email address — Intelligence Systems Academy',
    `Hello ${name},\n\nConfirm your email address to activate your academy account:\n${link}\n\nThis link expires in 24 hours. If you did not create an account, ignore this email.`,
    layout(
      'Confirm your email address',
      `${para(`Hello ${name},`)}${para('Welcome to the academy. Confirm your email address to activate your account. This link expires in 24 hours.')}${button('Verify email', link)}${para('If you did not create an account, you can safely ignore this message.')}${signoff}`,
    ),
  );
}

export function welcomeEmail(name: string, link: string): EmailContent {
  return finish(
    'Welcome to Intelligence Systems Academy',
    `Welcome ${name},\n\nYour email is verified. Start with any program: ${link}`,
    layout(
      'Your account is active',
      `${para(`Welcome, ${name}.`)}${para('Your email address is confirmed. Choose a program, work through its modules at your own pace, and earn verified certificates and badges.')}${button('Explore programs', link)}${signoff}`,
    ),
  );
}

export function resetPasswordEmail(name: string, link: string): EmailContent {
  return finish(
    'Reset your password — Intelligence Systems Academy',
    `Hello ${name},\n\nUse this link to choose a new password:\n${link}\n\nThe link expires in 1 hour and can be used once. If you did not request a reset, you can ignore this email.`,
    layout(
      'Reset your password',
      `${para(`Hello ${name},`)}${para('Use the button below to choose a new password. The link expires in one hour and can be used once.')}${button('Choose a new password', link)}${para('If you did not request a password reset, ignore this email. Your password has not changed.')}${signoff}`,
    ),
  );
}

export function passwordChangedEmail(name: string): EmailContent {
  return finish(
    'Your password was changed',
    `Hello ${name},\n\nYour academy password was just changed. If this was not you, reset your password immediately.`,
    layout(
      'Your password was changed',
      `${para(`Hello ${name},`)}${para('Your password was just changed and your other sessions were signed out.')}${para('If this was not you, reset your password right away and contact support.')}${signoff}`,
    ),
  );
}

export function inviteEmail(name: string, role: string, link: string): EmailContent {
  return finish(
    'You have been invited to the academy team',
    `Hello ${name},\n\nYou were invited as ${role}. Set your password here:\n${link}\n\nThe link expires in 72 hours.`,
    layout(
      'Set up your team account',
      `${para(`Hello ${name},`)}${para(`You have been invited to join the academy team as ${role}. Choose a password to activate your account. This link expires in 72 hours.`)}${button('Set your password', link)}${signoff}`,
    ),
  );
}

export function applicationReceived(name: string, role: string): EmailContent {
  return finish(
    `We received your application: ${role}`,
    `Hello ${name},\n\nThank you for applying for ${role}. Our team will review your application and reply if there is a fit.`,
    layout(
      'Application received',
      `${para(`Hello ${name},`)}${para(`Thank you for applying for ${role}. Our team reviews applications regularly and will contact you if your profile matches an opening.`)}${para('Keep building. Your learning progress is saved in your academy account.')}${signoff}`,
    ),
  );
}

export function applicationNotification(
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
  adminUrl: string,
): EmailContent {
  return finish(
    `New internship application: ${details.role}`,
    `Role: ${details.role}\nName: ${details.name}\nEmail: ${details.email}\nPhone: ${details.phone || 'Not provided'}\nPortfolio: ${details.portfolio || 'Not provided'}\nLinkedIn: ${details.linkedin || 'Not provided'}\n\nMessage:\n${details.message}\n\nApplication ID: ${details.id}\nReview it in the admin dashboard: ${adminUrl}`,
    layout(
      'New internship application',
      `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;font-size:14px;line-height:1.7;color:${brand.text}">
<tr><td style="color:${brand.muted};width:110px;vertical-align:top">Role</td><td>${escapeHtml(details.role)}</td></tr>
<tr><td style="color:${brand.muted}">Name</td><td>${escapeHtml(details.name)}</td></tr>
<tr><td style="color:${brand.muted}">Email</td><td>${escapeHtml(details.email)}</td></tr>
<tr><td style="color:${brand.muted}">Phone</td><td>${escapeHtml(details.phone || 'Not provided')}</td></tr>
<tr><td style="color:${brand.muted}">Portfolio</td><td>${escapeHtml(details.portfolio || 'Not provided')}</td></tr>
<tr><td style="color:${brand.muted}">LinkedIn</td><td>${escapeHtml(details.linkedin || 'Not provided')}</td></tr>
<tr><td style="color:${brand.muted};vertical-align:top">Message</td><td>${escapeHtml(details.message).replace(/\n/g, '<br>')}</td></tr></table>${button('Review application', adminUrl)}`,
    ),
  );
}

export function certificateIssued(name: string, title: string, verifyUrl: string): EmailContent {
  return finish(
    `Your certificate is ready: ${title}`,
    `Congratulations ${name},\n\nYou earned "${title}". Verify or download it here:\n${verifyUrl}`,
    layout(
      'Your certificate is ready',
      `${para(`Congratulations, ${name}.`)}${para(`You earned the credential "${title}". The certificate is registered in our public verification registry and is valid for two years.`)}${button('View credential', verifyUrl)}${signoff}`,
    ),
  );
}

export function badgeEarned(name: string, badge: string, description: string): EmailContent {
  return finish(
    `New badge earned: ${badge}`,
    `Congratulations ${name},\n\nYou earned the badge "${badge}". ${description}`,
    layout(
      'You earned a badge',
      `${para(`Congratulations, ${name}.`)}${para(`You earned the badge "${badge}".`)}${para(description)}${signoff}`,
    ),
  );
}

export function refundIssued(name: string, amount: string, link: string): EmailContent {
  return finish(
    'Your refund has been processed — Intelligence Systems Academy',
    `Hello ${name},\n\nA refund of ${amount} has been processed for your account. Refunds usually reach your card within 5–10 business days, depending on your bank.\n\nQuestions? Reply to this email.`,
    layout(
      'Refund processed',
      `${para(`Hello ${name},`)}${para(`We have processed a refund of ${amount}. Refunds usually reach your card within 5–10 business days, depending on your bank. Any paid course access associated with a full refund has been closed; certificates you already earned remain valid records of your learning.`)}${button('View your account', link)}${para('If anything looks wrong, reply to this email and a human will help.')}${signoff}`,
    ),
  );
}

export function proWelcome(name: string, link: string): EmailContent {
  return finish(
    'Pro is active — Intelligence Systems Academy',
    `Hello ${name},\n\nPro is active on your account: priority capstone review and the AI study coach are unlocked. Manage your plan any time from your account.\n\n${link}`,
    layout(
      'Pro is active',
      `${para(`Welcome to Pro, ${name}.`)}${para('Your capstone reviews move to the priority queue (target two business days) and the AI study coach is unlocked with a 100-message daily limit. Courses and credentials stay free — Pro only adds convenience.')}${button('Manage your plan', link)}${signoff}`,
    ),
  );
}

export function cohortEnrolled(name: string, cohort: string, starts: string, link: string): EmailContent {
  return finish(
    `You are enrolled: ${cohort} — Intelligence Systems Academy`,
    `Hello ${name},\n\nYou are enrolled in ${cohort}, starting ${starts}. Your mentor will be in touch before the kickoff.\n\n${link}`,
    layout(
      'Your cohort seat is confirmed',
      `${para(`You are enrolled in ${cohort}, starting ${starts}.`)}${para('Your mentor will contact you before kickoff with the schedule and the first week’s materials. The self-paced curriculum stays available alongside the cohort.')}${button('Open your cohort', link)}${signoff}`,
    ),
  );
}

export function internshipOffer(name: string, role: string, stipend: string, link: string): EmailContent {
  return finish(
    `An offer for ${role} — Intelligence Systems Academy`,
    `Hello ${name},\n\nA partner has sent you an offer for ${role}. Stipend: ${stipend}. Review it from your dashboard; learners never pay to accept an internship.\n\n${link}`,
    layout(
      'You have an internship offer',
      `${para(`Hello ${name},`)}${para(`A partner employer has sent you an offer for ${role}. Stipend: ${stipend}.`)}${para('Learners never pay to apply for or accept an internship. If you accept, the academy will confirm the placement and your mentor with you before the start date.')}${button('Review your offers', link)}${signoff}`,
    ),
  );
}

export function partnerApproved(name: string, organization: string, link: string): EmailContent {
  return finish(
    `${organization} is approved — Intelligence Systems Academy`,
    `Hello ${name},\n\n${organization} has been approved as an academy partner. You can now post roles, review applications shared by candidates, and manage your team.\n\n${link}`,
    layout(
      'Your organisation is approved',
      `${para(`Hello ${name},`)}${para(`${organization} has been approved as an academy partner. You can now post internship roles and review applications from candidates who have consented to share them with your organisation. Candidates are never charged by you or by us.`)}${button('Open the partner workspace', link)}${signoff}`,
    ),
  );
}

export function adminAlert(subject: string, message: string, link?: string): EmailContent {
  return finish(
    `${subject} — academy operations`,
    `${message}${link ? `\n\n${link}` : ''}`,
    layout(
      subject,
      `${para(message)}${link ? button('Open staff workspace', link) : ''}${signoff}`,
      'Operational alert from the Intelligence Systems Academy.',
    ),
  );
}

export function toMailMessage(to: string, content: EmailContent, appUrl: string): MailMessage {
  return {
    to,
    subject: content.subject,
    text: content.text,
    html: content.html.replaceAll('{{APP_URL}}', appUrl),
  };
}
