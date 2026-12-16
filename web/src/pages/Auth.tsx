import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  acceptInviteSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  tokenSchema,
  type AuthResultDto,
  type UserDto,
} from '@shared/api';
import { z } from 'zod';

const mfaCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .min(6, 'Enter the 6-digit code or a recovery code.')
    .max(20, 'That code is too long.'),
  remember: z.boolean().optional(),
});
import { safeNextPath } from '@shared/validation';
import { api } from '../api/client';
import { useSession, useToast } from '../contexts';
import {
  FieldError,
  Icon,
  PageHeading,
  PageTitle,
  PasswordStrength,
  QueryState,
  ValidatedForm,
} from '../components/ui';

function AuthShell({
  eyebrow,
  title,
  description,
  children,
  footer,
}: {
  eyebrow: string;
  title: React.ReactNode;
  description: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <div className="auth-page">
      <div className="auth-side">
        <Link to="/" className="auth-back">
          ← Back to the academy
        </Link>
        <span className="auth-star" aria-hidden="true">
          ✦
        </span>
        <h2>
          Your ideas.
          <br />
          <em>Your next skill.</em>
          <br />
          Your next chapter.
        </h2>
        <p>A welcoming place to learn, practise and grow — one step at a time.</p>
        <div className="auth-quote">
          <span aria-hidden="true">“</span>
          <p>You don't need to know everything to start. You just need a clear place to begin.</p>
          <small>THE INTELLIGENCE SYSTEMS APPROACH</small>
        </div>
        <div className="auth-lines" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      </div>
      <section className="auth-panel">
        <PageHeading eyebrow={eyebrow} title={title} description={description} />
        {children}
        <p className="auth-trust">
          <Icon name="check" size={17} /> Free learning. Academy-issued certificates. No card needed for free
          programs.
        </p>
        {footer && <div className="auth-footer">{footer}</div>}
      </section>
    </div>
  );
}
export function Login() {
  const [params] = useSearchParams();
  const next = safeNextPath(params.get('next'));
  const session = useSession();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [challenge, setChallenge] = useState<{
    token: string;
    expiresInSeconds: number;
    remember?: boolean;
  } | null>(null);
  return (
    <>
      <PageTitle>Log in</PageTitle>
      <AuthShell
        eyebrow={challenge ? 'Two-step sign in' : 'Welcome back'}
        title={
          challenge ? (
            <>
              Confirm it's <em>you.</em>
            </>
          ) : (
            <>
              Welcome to your <em>learning space.</em>
            </>
          )
        }
        description={
          challenge
            ? 'Enter the 6-digit code from your authenticator app, or one of your recovery codes.'
            : 'Good to see you again. Pick up your next lesson, or discover a new skill at your own pace.'
        }
        footer={
          <>
            New here? Join the academy — it's free.{' '}
            <Link to="/register">
              Create account <span aria-hidden="true">→</span>
            </Link>
          </>
        }
      >
        {challenge ? (
          <ValidatedForm
            schema={mfaCodeSchema}
            defaultValues={{ code: '', remember: challenge.remember ?? false }}
            submitLabel="Verify and sign in"
            submit={async (values) => {
              const user = await session.completeMfa({
                code: values.code,
                remember: values.remember,
                challengeToken: challenge.token,
              });
              toast(`Welcome back, ${user.name.split(' ')[0]}.`, 'success');
              navigate(next);
            }}
          >
            {(form) => (
              <>
                <label className="field">
                  <span>Authenticator code</span>
                  <input
                    {...form.register('code')}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    autoFocus
                    placeholder="123456 or a recovery code"
                    aria-describedby="mfa-login-error"
                  />
                  <FieldError id="mfa-login-error" message={form.formState.errors.code?.message} />
                </label>
                <button
                  className="button button-outline button-small"
                  type="button"
                  onClick={() => setChallenge(null)}
                >
                  Back to sign in
                </button>
              </>
            )}
          </ValidatedForm>
        ) : (
          <ValidatedForm
            schema={loginSchema}
            defaultValues={{ email: '', password: '', remember: false }}
            submitLabel="Sign in"
            submit={async (values) => {
              const result = await session.login(values);
              if ('mfaRequired' in result && result.mfaRequired) {
                setChallenge({
                  token: result.challengeToken,
                  expiresInSeconds: result.expiresInSeconds,
                  remember: values.remember,
                });
                return;
              }
              toast(`Welcome back, ${(result as UserDto).name.split(' ')[0]}.`, 'success');
              navigate(next);
            }}
          >
            {(form) => (
              <>
                <label className="field">
                  <span>Email address</span>
                  <input
                    {...form.register('email')}
                    type="email"
                    autoComplete="username"
                    placeholder="you@example.com"
                    aria-invalid={!!form.formState.errors.email}
                    aria-describedby="login-email-error"
                  />
                  <FieldError id="login-email-error" message={form.formState.errors.email?.message} />
                </label>
                <label className="field">
                  <span>Password</span>
                  <input
                    {...form.register('password')}
                    type="password"
                    autoComplete="current-password"
                    placeholder="Your password"
                    aria-invalid={!!form.formState.errors.password}
                    aria-describedby="login-password-error"
                  />
                  <FieldError id="login-password-error" message={form.formState.errors.password?.message} />
                </label>
                <div className="form-between">
                  <label className="check-field">
                    <input type="checkbox" {...form.register('remember')} />
                    <span>Remember me for 30 days</span>
                  </label>
                  <Link to="/forgot-password">Forgot password?</Link>
                </div>
              </>
            )}
          </ValidatedForm>
        )}
      </AuthShell>
    </>
  );
}
export function Register() {
  const session = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNextPath(params.get('next'));
  const { toast } = useToast();
  return (
    <>
      <PageTitle>Create an account</PageTitle>
      <AuthShell
        eyebrow="Your learning starts here"
        title={
          <>
            Join the academy —
            <br />
            <em>it's free.</em>
          </>
        }
        description="Start with a beginner-friendly path. Save your progress, collect badges and explore internships when you are ready."
        footer={
          <>
            Already learning?{' '}
            <Link to="/login">
              Sign in <span aria-hidden="true">→</span>
            </Link>
          </>
        }
      >
        <ValidatedForm
          schema={registerSchema}
          defaultValues={{
            name: '',
            email: '',
            password: '',
            acceptTerms: undefined as unknown as true,
            acceptPrivacy: undefined as unknown as true,
            marketing: false,
            website: '',
          }}
          submitLabel="Create my account"
          submit={async (values) => {
            const user = await session.register(values);
            if (user) {
              toast('Account created. Check your inbox to verify your email.', 'success');
              navigate(next === '/' ? '/dashboard' : next);
            }
          }}
        >
          {(form) => (
            <>
              <label className="field">
                <span>Full name</span>
                <input
                  {...form.register('name')}
                  autoComplete="name"
                  placeholder="Your name"
                  aria-invalid={!!form.formState.errors.name}
                  aria-describedby="register-name-error"
                />
                <FieldError id="register-name-error" message={form.formState.errors.name?.message} />
              </label>
              <label className="field">
                <span>Email address</span>
                <input
                  {...form.register('email')}
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  aria-invalid={!!form.formState.errors.email}
                  aria-describedby="register-email-error"
                />
                <FieldError id="register-email-error" message={form.formState.errors.email?.message} />
              </label>
              <label className="field">
                <span>Password</span>
                <input
                  {...form.register('password')}
                  type="password"
                  autoComplete="new-password"
                  placeholder="Create a strong password"
                  aria-invalid={!!form.formState.errors.password}
                  aria-describedby="register-password-error register-password-help"
                />
                <span id="register-password-help" className="field-help">
                  Use 12 or more characters with at least 6 different characters.
                </span>
                <PasswordStrength value={form.watch('password') ?? ''} />
                <FieldError id="register-password-error" message={form.formState.errors.password?.message} />
              </label>
              <label className="check-field">
                <input
                  type="checkbox"
                  {...form.register('acceptTerms')}
                  aria-invalid={!!form.formState.errors.acceptTerms}
                  aria-describedby="register-terms-error"
                />
                <span>
                  I accept the <Link to="/terms">Terms of Service</Link>.
                </span>
              </label>
              <FieldError id="register-terms-error" message={form.formState.errors.acceptTerms?.message} />
              <label className="check-field">
                <input
                  type="checkbox"
                  {...form.register('acceptPrivacy')}
                  aria-invalid={!!form.formState.errors.acceptPrivacy}
                  aria-describedby="register-privacy-error"
                />
                <span>
                  I accept the <Link to="/privacy">Privacy Policy</Link>.
                </span>
              </label>
              <FieldError
                id="register-privacy-error"
                message={form.formState.errors.acceptPrivacy?.message}
              />
              <label className="check-field optional-consent">
                <input type="checkbox" {...form.register('marketing')} />
                <span>Send me optional academy updates. You can change this choice later.</span>
              </label>
              <label className="honeypot" aria-hidden="true" tabIndex={-1}>
                Website
                <input {...form.register('website')} tabIndex={-1} autoComplete="off" />
              </label>
            </>
          )}
        </ValidatedForm>
      </AuthShell>
    </>
  );
}
export function ForgotPassword() {
  const [sent, setSent] = useState(false);
  return (
    <>
      <PageTitle>Reset your password</PageTitle>
      <AuthShell
        eyebrow="Account recovery"
        title={
          <>
            Find your way
            <br />
            <em>back in.</em>
          </>
        }
        description="Enter your email and we'll send a recovery link if an account exists."
        footer={
          <>
            <Link to="/login">← Back to sign in</Link>
          </>
        }
      >
        {sent ? (
          <div className="auth-success" role="status">
            <span aria-hidden="true">✓</span>
            <h2>Check your inbox.</h2>
            <p>
              If an account exists for that email, a password reset link has been sent. The link is
              time-limited.
            </p>
            <button className="button button-outline" type="button" onClick={() => setSent(false)}>
              Send another link
            </button>
          </div>
        ) : (
          <ValidatedForm
            schema={forgotPasswordSchema}
            defaultValues={{ email: '' }}
            submitLabel="Send recovery link"
            submit={async (values) => {
              await api('/auth/forgot-password', { method: 'POST', body: values });
              setSent(true);
            }}
          >
            {(form) => (
              <label className="field">
                <span>Email address</span>
                <input
                  {...form.register('email')}
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  aria-invalid={!!form.formState.errors.email}
                  aria-describedby="forgot-email-error"
                />
                <FieldError id="forgot-email-error" message={form.formState.errors.email?.message} />
              </label>
            )}
          </ValidatedForm>
        )}
      </AuthShell>
    </>
  );
}
export function ResetPassword() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const token = params.get('token') ?? '';
  return (
    <>
      <PageTitle>Choose a new password</PageTitle>
      <AuthShell
        eyebrow="Account recovery"
        title={
          <>
            A fresh <em>start.</em>
          </>
        }
        description="Choose a strong password you have not used before."
      >
        {!token ? (
          <>
            <QueryState
              error={new Error('This reset link is missing its token. Request a new link to continue.')}
            />
            <div className="auth-footer">
              <Link to="/forgot-password">Request a new link →</Link>
            </div>
          </>
        ) : (
          <ValidatedForm
            schema={resetPasswordSchema}
            defaultValues={{ token, password: '' }}
            submitLabel="Save new password"
            submit={async (values) => {
              await api('/auth/reset-password', { method: 'POST', body: values });
              toast('Password reset. Sign in with your new password.', 'success');
              navigate('/login');
            }}
          >
            {(form) => (
              <label className="field">
                <span>New password</span>
                <input
                  {...form.register('password')}
                  type="password"
                  autoComplete="new-password"
                  aria-invalid={!!form.formState.errors.password}
                />
                <PasswordStrength value={form.watch('password') ?? ''} />
                <FieldError id="reset-password-error" message={form.formState.errors.password?.message} />
              </label>
            )}
          </ValidatedForm>
        )}
      </AuthShell>
    </>
  );
}
export function VerifyEmail() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const session = useSession();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (value: string) =>
      api<{ ok: boolean; user: UserDto }>('/auth/verify-email', {
        method: 'POST',
        body: tokenSchema.parse({ token: value }),
      }),
    onSuccess: (data) => {
      session.updateUser(data.user);
      void queryClient.invalidateQueries({ queryKey: ['session'] });
      void queryClient.invalidateQueries({ queryKey: ['learning'] });
    },
  });
  // Email links open this page with ?token=...: verify automatically once.
  const autoStarted = useRef(false);
  const verify = mutation.mutate;
  useEffect(() => {
    if (token && !autoStarted.current) {
      autoStarted.current = true;
      verify(token);
    }
  }, [token, verify]);
  return (
    <>
      <PageTitle>Verify email</PageTitle>
      <AuthShell
        eyebrow="One small step"
        title={
          <>
            Your learning space
            <br />
            <em>is almost ready.</em>
          </>
        }
        description="Verification confirms that your email belongs to you and lets you save progress."
        footer={<Link to="/dashboard">Go to your dashboard →</Link>}
      >
        {!token ? (
          <QueryState
            error={
              new Error(
                'This verification link is missing its token. Check your inbox for a new verification email.',
              )
            }
          />
        ) : mutation.isPending ? (
          <div className="loading-state" role="status" aria-live="polite">
            <div className="skeleton skeleton-row" />
            <p>Verifying your email…</p>
          </div>
        ) : mutation.error ? (
          <QueryState error={mutation.error} retry={() => mutation.mutate(token)} />
        ) : mutation.data ? (
          <div className="auth-success" role="status">
            <span aria-hidden="true">✓</span>
            <h2>Email verified.</h2>
            <p>Your account is ready. Enrol in a program and start building your learning record.</p>
            <Link className="button button-primary" to="/programs">
              Explore the curriculum ↗
            </Link>
          </div>
        ) : (
          <ValidatedForm
            schema={tokenSchema}
            defaultValues={{ token }}
            submitLabel="Verify email"
            submit={async (values) => {
              await mutation.mutateAsync(values.token);
            }}
          >
            {(form) => (
              <label className="field">
                <span>Verification token</span>
                <input {...form.register('token')} autoComplete="off" />
                <FieldError id="verify-token-error" message={form.formState.errors.token?.message} />
              </label>
            )}
          </ValidatedForm>
        )}
      </AuthShell>
    </>
  );
}
export function AcceptInvite() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const token = params.get('token') ?? '';
  const acceptSession = (result: AuthResultDto) => {
    queryClient.setQueryData(['session'], { user: result.user, csrfToken: result.csrfToken });
  };
  return (
    <>
      <PageTitle>Accept invitation</PageTitle>
      <AuthShell
        eyebrow="Academy team invitation"
        title={
          <>
            Welcome to the
            <br />
            <em>staff workspace.</em>
          </>
        }
        description="Create your password to accept the invitation and join the academy team."
        footer={<Link to="/login">← Back to sign in</Link>}
      >
        {!token ? (
          <QueryState
            error={
              new Error(
                'This invitation is missing its token. Ask an academy administrator to resend your invitation.',
              )
            }
          />
        ) : (
          <ValidatedForm
            schema={acceptInviteSchema}
            defaultValues={{ token, name: '', password: '' }}
            submitLabel="Accept invitation"
            submit={async (values) => {
              const result = await api<AuthResultDto>('/auth/accept-invite', {
                method: 'POST',
                body: values,
              });
              acceptSession(result);
              void queryClient.invalidateQueries({ queryKey: ['session'] });
              toast('Invitation accepted. Welcome to the academy team.', 'success');
              navigate('/admin');
            }}
          >
            {(form) => (
              <>
                <label className="field">
                  <span>
                    Your name <small>(optional)</small>
                  </span>
                  <input {...form.register('name')} autoComplete="name" />
                  <FieldError id="invite-name-error" message={form.formState.errors.name?.message} />
                </label>
                <label className="field">
                  <span>Create a password</span>
                  <input
                    {...form.register('password')}
                    type="password"
                    autoComplete="new-password"
                    aria-invalid={!!form.formState.errors.password}
                  />
                  <PasswordStrength value={form.watch('password') ?? ''} />
                  <FieldError id="invite-password-error" message={form.formState.errors.password?.message} />
                </label>
              </>
            )}
          </ValidatedForm>
        )}
      </AuthShell>
    </>
  );
}
export { changePasswordSchema };
