import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  changePasswordSchema,
  deleteAccountSchema,
  quizAttemptSchema,
  submitProjectSchema,
  updateMeSchema,
  type AttemptResultDto,
  type LearningDto,
  type LearningCourseDto,
  type LessonDetailDto,
  type MetaDto,
  type ProgramDetailDto,
  type ProgramSummaryDto,
  type QuizDto,
  type QuizInfoDto,
  type CertificateDto,
  type UserDto,
} from '@shared/api';
import { CERTIFICATE_KIND_LABELS, LESSON_KIND_LABELS, LEVEL_LABELS } from '@shared/constants';
import { BillingPanel, CoachWidget, OffersPanel, PlanCard, SecurityMfa, UsdtPanel } from './DashboardPanels';
import { api, ApiError, downloadApi } from '../api/client';
import { useSession, useToast } from '../contexts';
import { date, money, relative, titleCase, videoEmbed } from '../lib/format';
import { BadgeArtwork } from '../components/BadgeArtwork';
import { type OrderDto, type UserSession } from '../lib/format';
import {
  Avatar,
  ConfirmDialog,
  EmptyState,
  Eyebrow,
  FeedbackForm,
  FieldError,
  Icon,
  Loading,
  Markdown,
  PageHeading,
  PageTitle,
  PasswordStrength,
  Pill,
  Progress,
  QueryState,
  ValidatedForm,
} from '../components/ui';

export function Dashboard() {
  const session = useSession();
  const user = session.user;
  const [tab, setTab] = useState('learning');
  const [params, setParams] = useSearchParams();
  const learning = useQuery({
    queryKey: ['learning'],
    queryFn: () => api<LearningDto>('/me/learning'),
    enabled: true,
  });
  const meta = useQuery({ queryKey: ['meta'], queryFn: () => api<MetaDto>('/meta') });
  const { toast, apiError } = useToast();
  const { refresh } = session;
  const resend = useMutation({
    mutationFn: () => api('/auth/resend-verification', { method: 'POST' }),
    onSuccess: () => toast('Verification email requested. Check your inbox.', 'success'),
    onError: apiError,
  });
  if (!user) return null;
  const tabs = [
    'learning',
    'credentials',
    ...(meta.data?.paymentsEnabled ? ['orders'] : []),
    'billing',
    'offers',
    'usdt',
    'account',
    'security',
    'privacy',
  ];
  const selected = tabs.includes(tab) ? tab : 'learning';
  return (
    <div className="page-shell">
      <PageHeading
        eyebrow="Your learning space"
        title={
          <>
            Welcome back, <em>{user.name.split(' ')[0]}.</em>
          </>
        }
        description="A little progress every day adds up. Here's your next step — at your own pace."
        action={
          <Link className="button button-outline" to="/programs">
            Browse programs ↗
          </Link>
        }
      />
      {!user.emailVerified && (
        <div className="verification-banner">
          <span aria-hidden="true">!</span>
          <div>
            <h2>Verify your email to start your learning record.</h2>
            <p>We sent a verification link to {user.email}. Check your inbox, including your spam folder.</p>
            <p className="small-note">
              Email not arriving? Use <strong>Resend verification</strong> below, or ask the academy team
              (internships@intelligencesystems.in) — staff can send your link by WhatsApp or SMS and mark your
              email verified for you.
            </p>
          </div>
          <button
            className="button button-outline button-small"
            type="button"
            disabled={resend.isPending}
            onClick={() => resend.mutate()}
          >
            {resend.isPending ? 'Requesting…' : 'Resend verification'}
          </button>
        </div>
      )}
      <div className="dashboard-layout">
        <aside className="dashboard-sidebar">
          <div className="profile-mini">
            <Avatar name={user.name} size={54} />
            <div>
              <strong>{user.name}</strong>
              <small>{user.email}</small>
              <Pill tone={user.emailVerified ? 'lime' : 'orange'}>
                {user.emailVerified ? 'Verified learner' : 'Email not verified'}
              </Pill>
            </div>
          </div>
          <nav aria-label="Dashboard sections">
            {tabs.map((item) => (
              <button
                type="button"
                key={item}
                className={selected === item ? 'active' : ''}
                aria-current={selected === item ? 'page' : undefined}
                onClick={() => {
                  setTab(item);
                  setParams({});
                }}
              >
                <span className="dash-nav-icon" aria-hidden="true">
                  {(
                    {
                      learning: '▤',
                      credentials: '☆',
                      orders: '◇',
                      billing: '₵',
                      offers: '↗',
                      usdt: '◈',
                      account: '○',
                      security: '⌁',
                      privacy: '◎',
                    } as Record<string, string>
                  )[item] ?? '○'}
                </span>
                {titleCase(item)}
                <span aria-hidden="true">›</span>
              </button>
            ))}
          </nav>
          <Link className="side-help" to="/policies">
            <span aria-hidden="true">✦</span>
            <p>
              Need a little guidance?
              <br />
              <strong>Explore learning & certificates →</strong>
            </p>
          </Link>
        </aside>
        <div className="dashboard-content">
          {selected === 'learning' && <LearningPanel learning={learning} />}
          {selected === 'credentials' && <CredentialsPanel learning={learning} />}
          {selected === 'orders' && <OrdersPanel />}
          {selected === 'billing' && <BillingPanel />}
          {selected === 'offers' && <OffersPanel />}
          {selected === 'usdt' && <UsdtPanel />}
          {selected === 'account' && (
            <AccountPanel
              user={user}
              onUpdate={(updated) => {
                session.updateUser(updated);
                void refresh();
              }}
            />
          )}
          {selected === 'security' && <SecurityPanel />}
          {selected === 'privacy' && <PrivacyPanel user={user} />}
          {(params.get('tab') || params.get('section')) && (
            <p className="sr-only" role="status">
              Section selected
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
function useNextLesson(course?: LearningCourseDto) {
  const queryClient = useQueryClient();
  const ordered = course
    ? course.program.levels.flatMap((level) =>
        level.modules.flatMap((module) => module.lessons.map((lesson) => ({ lesson, module, level }))),
      )
    : [];
  return useQuery({
    queryKey: [
      'next-lesson',
      course?.program.id,
      course?.progress.completedLessons,
      course?.progress.totalLessons,
    ],
    enabled:
      !!course &&
      course.enrollment.status === 'active' &&
      course.progress.completedLessons < course.progress.totalLessons &&
      ordered.length > 0,
    staleTime: 60_000,
    retry: 1,
    queryFn: async () => {
      if (!course) return null;
      const read = (item: (typeof ordered)[number]) =>
        queryClient.fetchQuery({
          queryKey: ['lesson', course.program.slug, item.lesson.slug],
          queryFn: () =>
            api<LessonDetailDto>(
              `/programs/${encodeURIComponent(course.program.slug)}/lessons/${encodeURIComponent(item.lesson.slug)}`,
            ),
          staleTime: 60_000,
        });
      const completedIds = new Set<string>();
      const knownIncomplete = ordered.find((item) => {
        const cached = queryClient.getQueryData<LessonDetailDto>([
          'lesson',
          course.program.slug,
          item.lesson.slug,
        ]);
        if (cached?.completed) completedIds.add(cached.id);
        return cached?.completed === false;
      });
      if (knownIncomplete) return knownIncomplete;
      // The API exposes counts, not a completion-ID list. Check the likely next
      // lesson first, then a bounded scan for non-sequential completion.
      const likelyIndex = Math.min(course.progress.completedLessons, ordered.length - 1);
      const likely = await read(ordered[likelyIndex]!);
      if (!likely.completed) return ordered[likelyIndex]!;
      if (likely.completed) completedIds.add(likely.id);
      let cursor = 0;
      while (cursor <= likelyIndex) {
        const batch = ordered.slice(cursor, Math.min(cursor + 6, likelyIndex + 1));
        const results = await Promise.all(batch.map(read));
        results.forEach((result) => {
          if (result.completed) completedIds.add(result.id);
        });
        const index = batch.findIndex((_item, position) => !completedIds.has(results[position]!.id));
        if (index >= 0) return batch[index]!;
        cursor += batch.length;
      }
      return null;
    },
  });
}
function StarterCard({ program }: { program: ProgramSummaryDto }) {
  return (
    <article className="starter-card" style={{ '--accent': program.accent } as CSSProperties}>
      <span className="starter-icon" aria-hidden="true">
        {program.icon}
      </span>
      <Pill tone="beginner">Beginner friendly</Pill>
      <h3>
        <Link to={`/programs/${program.slug}`}>{program.title}</Link>
      </h3>
      <p>{program.tagline || program.summary}</p>
      <div className="starter-meta">
        <span>{program.totals.lessons} lessons</span>
        <span>{program.estimatedHours ? `${program.estimatedHours} hours` : 'Self-paced'}</span>
      </div>
      <Link className="text-link" to={`/programs/${program.slug}`}>
        Explore this path <Icon name="arrow" size={17} />
      </Link>
    </article>
  );
}
function ContinueLearning({
  course,
  resume,
}: {
  course?: LearningCourseDto;
  resume: ReturnType<typeof useNextLesson>;
}) {
  if (!course)
    return (
      <section className="continue-learning empty-continue">
        <span className="continue-icon">
          <Icon name="play" size={26} />
        </span>
        <div>
          <Eyebrow>Continue learning</Eyebrow>
          <h2>Your first lesson awaits.</h2>
          <p>Choose a beginner-friendly program and your next step will be waiting right here.</p>
        </div>
        <Link className="button button-outline" to="/programs">
          Explore beginner paths <Icon name="arrow" size={17} />
        </Link>
      </section>
    );
  const complete =
    course.progress.completedLessons >= course.progress.totalLessons ||
    course.enrollment.status === 'completed';
  const next = resume.data;
  return (
    <section className="continue-learning" style={{ '--accent': course.program.accent } as CSSProperties}>
      <span className="continue-icon">
        <Icon name={complete ? 'award' : 'play'} size={26} />
      </span>
      <div className="continue-copy">
        <Eyebrow>{complete ? 'A path well explored' : 'Continue learning'}</Eyebrow>
        <h2>
          {complete
            ? 'You made it to the finish line.'
            : next
              ? next.lesson.title
              : resume.isPending
                ? 'Finding your next lesson…'
                : 'Your next lesson is waiting.'}
        </h2>
        <p>
          {complete
            ? 'Take a moment to celebrate your progress. You can revisit any lesson whenever you like.'
            : next
              ? `${course.program.title} · ${next.module.title}`
              : 'Return to your learning path to pick up where you left off.'}
        </p>
        {next && (
          <span className="continue-time">
            <Icon name="clock" size={15} /> {next.lesson.durationMin} min · {LEVEL_LABELS[next.level.level]}
          </span>
        )}
      </div>
      <div className="continue-actions">
        <Link
          className="button button-primary"
          to={
            next
              ? `/programs/${course.program.slug}/lessons/${next.lesson.slug}`
              : `/programs/${course.program.slug}`
          }
        >
          {complete ? 'Review your path' : next ? 'Resume' : 'Open learning path'}{' '}
          <Icon name="arrow" size={18} />
        </Link>
        <small>
          {course.progress.completedLessons} of {course.progress.totalLessons} lessons complete
        </small>
      </div>
    </section>
  );
}
function LearningPanel({ learning }: { learning: ReturnType<typeof useQuery<LearningDto>> }) {
  return (
    <>
      <PlanCard />
      <LearningBody learning={learning} />
    </>
  );
}
function LearningBody({ learning }: { learning: ReturnType<typeof useQuery<LearningDto>> }) {
  const suggestions = useQuery({
    queryKey: ['programs', 'home'],
    queryFn: () => api<{ items: ProgramSummaryDto[] }>('/programs'),
    enabled: !learning.isPending && !learning.error && !learning.data?.courses.length,
  });
  const activeCourse = learning.data?.courses.find((course) => course.enrollment.status === 'active');
  const latestCourse =
    activeCourse ?? learning.data?.courses.find((course) => course.enrollment.status !== 'revoked');
  const resume = useNextLesson(latestCourse);
  if (learning.isPending) return <Loading label="Loading your learning record…" rows={5} />;
  if (learning.error) return <QueryState error={learning.error} retry={() => void learning.refetch()} />;
  const data = learning.data;
  if (!data?.courses.length)
    return (
      <div className="dashboard-onboarding">
        <ContinueLearning course={undefined} resume={resume} />
        <section className="welcome-learning">
          <Eyebrow>A fresh start, a little at a time</Eyebrow>
          <h2>Your learning journey starts here.</h2>
          <p>
            Pick a path that sparks your curiosity. Start with the beginner level, explore practical lessons
            and build confidence as you go. You don't need experience to take the first step.
          </p>
          <Link className="button button-primary" to="/programs">
            Browse all programs <Icon name="arrow" size={18} />
          </Link>
        </section>
        <section className="starter-section">
          <div className="dashboard-heading">
            <div>
              <h2>Where would you like to begin?</h2>
              <p className="muted">Three welcoming starting points from our learning community.</p>
            </div>
          </div>
          {suggestions.isPending ? (
            <Loading rows={2} />
          ) : suggestions.error ? (
            <QueryState error={suggestions.error} retry={() => void suggestions.refetch()} />
          ) : (
            <div className="starter-grid">
              {(suggestions.data?.items ?? []).slice(0, 3).map((program) => (
                <StarterCard key={program.id} program={program} />
              ))}
            </div>
          )}
        </section>
      </div>
    );
  return (
    <>
      <ContinueLearning course={latestCourse} resume={resume} />
      <div className="dashboard-heading">
        <div>
          <Eyebrow>My learning</Eyebrow>
          <h2>Programs in motion.</h2>
        </div>
        <span>
          {data.courses.length} enrolled {data.courses.length === 1 ? 'path' : 'paths'}
        </span>
      </div>
      {data.courses.map((course) => (
        <article
          className="learning-card"
          key={course.program.id}
          style={{ '--accent': course.program.accent } as CSSProperties}
        >
          <div className="learning-card-head">
            <span className="course-square" aria-hidden="true">
              {course.program.icon}
            </span>
            <div>
              <h3>{course.program.title}</h3>
              <p>
                {course.program.category} · {titleCase(course.enrollment.status)} enrolment
              </p>
            </div>
            <div
              className="course-progress-ring"
              style={{ '--progress': `${course.progress.percent * 3.6}deg` } as CSSProperties}
              aria-hidden="true"
            >
              <span>{course.progress.percent}%</span>
            </div>
            <Link
              className="button button-outline button-small"
              to={`/programs/${course.program.slug}`}
              aria-label={`Open ${course.program.title} overview`}
            >
              Overview ↗
            </Link>
          </div>
          <Progress
            value={course.progress.percent}
            label={`${course.progress.completedLessons} of ${course.progress.totalLessons} lessons complete`}
          />
          <div className="learning-levels">
            {course.program.levels.map((level) => (
              <div key={level.id}>
                <div className="learning-level-title">
                  <span>{LEVEL_LABELS[level.level]}</span>
                  <small>{level.modules.length} modules</small>
                </div>
                {moduleLinks(level.modules, course.program.slug)}
              </div>
            ))}
          </div>
          <div className="learning-card-foot">
            <span>
              {course.progress.percent === 100
                ? 'Path complete. Take a moment to celebrate.'
                : `${course.progress.completedLessons} of ${course.progress.totalLessons} lessons complete · keep going at your pace.`}
            </span>
            <Link className="text-link" to={firstLesson(course.program)}>
              Open your learning path <span aria-hidden="true">→</span>
            </Link>
          </div>
        </article>
      ))}
      {data.courses.some((course) => course.enrollment.status !== 'revoked') && (
        <DashboardFeedback courses={data.courses} />
      )}
    </>
  );
}
function moduleLinks(modules: ProgramDetailDto['levels'][number]['modules'], slug: string) {
  return modules.map((module) => (
    <div className="dash-lesson-links" key={module.id + '-links'}>
      {module.lessons.map((lesson) => (
        <Link key={lesson.id} to={`/programs/${slug}/lessons/${lesson.slug}`}>
          <span aria-hidden="true">{lesson.kind === 'project' ? '↗' : '›'}</span>
          {lesson.title}
          <small>{lesson.durationMin} min</small>
        </Link>
      ))}
    </div>
  ));
}
function firstLesson(program: ProgramDetailDto) {
  const lesson = program.levels.flatMap((level) => level.modules.flatMap((module) => module.lessons))[0];
  return lesson ? `/programs/${program.slug}/lessons/${lesson.slug}` : `/programs/${program.slug}`;
}
function feedbackProgram(courses: LearningDto['courses'][number][]) {
  return courses.find((course) => course.enrollment.status !== 'revoked')?.program.slug ?? '';
}
function DashboardFeedback({ courses }: { courses: LearningDto['courses'] }) {
  const [slug, setSlug] = useState(feedbackProgram(courses));
  return (
    <div className="dashboard-feedback" id="feedback">
      <div>
        <Eyebrow>Help us improve</Eyebrow>
        <h3>Make the next lesson better.</h3>
        <p>Share feedback on a program you're enrolled in.</p>
        <select
          aria-label="Program for feedback"
          value={slug}
          onChange={(event) => setSlug(event.target.value)}
        >
          {courses
            .filter((course) => course.enrollment.status !== 'revoked')
            .map((course) => (
              <option key={course.program.id} value={course.program.slug}>
                {course.program.title}
              </option>
            ))}
        </select>
      </div>
      <FeedbackForm key={slug} slug={slug} />
    </div>
  );
}
function AssessmentCard({ quiz, from }: { quiz: QuizInfoDto; from: string }) {
  return (
    <section className="assessment-card">
      <span className="assessment-symbol" aria-hidden="true">
        ◎
      </span>
      <div>
        <Eyebrow>{quiz.kind === 'exam' ? 'Demonstrate your level' : 'Show what you know'}</Eyebrow>
        <h2>{quiz.title}</h2>
        <p>
          {quiz.questionCount} questions · {quiz.passPercent}% to pass · {quiz.maxAttempts} attempts
          available.
        </p>
        <div className="assessment-meta">
          <Pill tone={quiz.passed ? 'lime' : 'default'}>
            {quiz.passed
              ? 'Passed'
              : quiz.bestScorePercent !== null
                ? `Best ${quiz.bestScorePercent}%`
                : 'Ready to begin'}
          </Pill>
          <span>
            {quiz.attemptsUsed} / {quiz.maxAttempts} attempts used
          </span>
        </div>
      </div>
      <Link className="button button-outline" to={`/quiz/${quiz.id}?from=${encodeURIComponent(from)}`}>
        {quiz.passed ? 'Review assessment' : 'Take assessment'} <span aria-hidden="true">↗</span>
      </Link>
    </section>
  );
}
function CertificateRequests({
  courses,
  certificates,
}: {
  courses: LearningDto['courses'];
  certificates: CertificateDto[];
}) {
  const { toast, apiError } = useToast();
  const queryClient = useQueryClient();
  const request = useMutation({
    mutationFn: ({ slug, kind, levelId }: { slug: string; kind: 'level' | 'program'; levelId?: string }) =>
      api<{ certificate: CertificateDto }>(`/programs/${slug}/certificates`, {
        method: 'POST',
        body: { kind, ...(levelId ? { levelId } : {}) },
      }),
    onSuccess: () => {
      toast('Certificate issued. Your public verification record is ready.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['learning'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
    },
    onError: apiError,
  });
  const eligibleCourses = courses.filter((course) => course.enrollment.status !== 'revoked');
  if (!eligibleCourses.length) return null;
  return (
    <section className="settings-panel certificate-requests">
      <Eyebrow>Certificate eligibility</Eyebrow>
      <h3>Turn completed work into a credential.</h3>
      <p>
        Reach 100%: complete every lesson and pass every quiz, test and exam. The academy re-checks your
        learning record before issuing a certificate.
      </p>
      {eligibleCourses.map((course) => (
        <div className="certificate-request-row" key={course.program.id}>
          <div>
            <strong>{course.program.title}</strong>
            <small>
              {course.progress.completedLessons} / {course.progress.totalLessons} lessons complete ·{' '}
              {course.program.certificatePolicy.passPercent}% pass mark for assessments
            </small>
          </div>
          <div>
            {course.program.levels.map((level) => {
              const issued = learningCertificateIssued(course, level.id, certificates);
              return (
                <button
                  type="button"
                  key={level.id}
                  className="button button-outline button-small"
                  disabled={request.isPending || !!issued}
                  onClick={() =>
                    request.mutate({ slug: course.program.slug, kind: 'level', levelId: level.id })
                  }
                >
                  {issued
                    ? `${LEVEL_LABELS[level.level]} issued ✓`
                    : `${LEVEL_LABELS[level.level]} certificate`}{' '}
                  {level.exam ? '· exam required' : ''}
                </button>
              );
            })}
            <button
              type="button"
              className="button button-primary button-small"
              disabled={request.isPending || !!course.certificate}
              onClick={() => request.mutate({ slug: course.program.slug, kind: 'program' })}
            >
              {course.certificate ? 'Program credential issued ✓' : 'Request program certificate'}
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}
function learningCertificateIssued(
  course: LearningDto['courses'][number],
  levelId: string,
  certificates: CertificateDto[],
) {
  const level = course.program.levels.find((item) => item.id === levelId);
  if (!level) return false;
  return certificates.some(
    (cert) =>
      cert.kind === 'level' &&
      cert.level === level.level &&
      cert.programSlug === course.program.slug &&
      !cert.revokedAt,
  );
}
function CredentialsPanel({ learning }: { learning: ReturnType<typeof useQuery<LearningDto>> }) {
  if (learning.isPending) return <Loading />;
  if (learning.error) return <QueryState error={learning.error} retry={() => void learning.refetch()} />;
  const earnedBadges = learning.data?.badges.filter((badge) => badge.earnedAt) ?? [];
  return (
    <>
      <div className="dashboard-heading">
        <div>
          <Eyebrow>Credentials</Eyebrow>
          <h2>Your work, worth sharing.</h2>
        </div>
        <Link className="text-link" to="/verify">
          Verify a credential →
        </Link>
      </div>
      <CertificateRequests
        courses={learning.data?.courses ?? []}
        certificates={learning.data?.certificates ?? []}
      />
      <ExpertUpgrade courses={learning.data?.courses ?? []} />
      <div className="certificate-grid">
        {learning.data?.certificates.length ? (
          learning.data.certificates.map((cert) => <CertificateCard key={cert.id} cert={cert} />)
        ) : (
          <div className="span-all">
            <EmptyState title="Your first certificate is waiting for you." icon="☆">
              <p>
                Your learning adds up. Complete a level or program, meet any required assessments and request
                your academy certificate. It will appear here, ready to share.
              </p>
            </EmptyState>
          </div>
        )}
      </div>
      <h3 className="subheading">Badge collection</h3>
      <p className="muted">Small milestones. Something to be proud of.</p>
      {!earnedBadges.length && (
        <div className="achievement-nudge">
          <Icon name="sparkles" size={22} />
          <div>
            <strong>Your first badge is waiting — complete a module.</strong>
            <p>
              Quizzes check your understanding, while lessons and learning milestones help you grow your
              collection.
            </p>
          </div>
        </div>
      )}
      <div className="badge-grid">
        {learning.data?.badges.map((badge) => (
          <article className={`badge-card ${badge.earnedAt ? 'earned' : 'unearned'}`} key={badge.id}>
            {badge.imageUrl ? (
              <img
                src={badge.imageUrl}
                alt={`${badge.name} badge artwork`}
                loading="lazy"
                onError={(event) => {
                  event.currentTarget.hidden = true;
                }}
              />
            ) : null}
            <span className="badge-art" aria-hidden="true">
              <BadgeArtwork
                type={
                  badge.kind === 'level'
                    ? 'level'
                    : badge.kind === 'program'
                      ? 'program'
                      : badge.kind === 'skill'
                        ? 'skill'
                        : badge.kind === 'special'
                          ? 'special'
                          : 'module'
                }
                caption={
                  badge.kind === 'module'
                    ? 'Certified badge'
                    : badge.kind === 'program'
                      ? 'Program'
                      : badge.kind === 'level'
                        ? 'Level'
                        : 'Skill badge'
                }
                earned={Boolean(badge.earnedAt)}
              />
            </span>
            <Pill tone={badge.earnedAt ? 'lime' : 'default'}>{badge.earnedAt ? 'Earned' : 'Locked'}</Pill>
            <h3>{badge.name}</h3>
            <Markdown content={badge.descriptionMd || badge.criteriaMd} />
            <small>
              {badge.earnedAt ? `Earned ${date(badge.earnedAt)}` : 'Your next milestone · keep learning'}
            </small>
          </article>
        ))}
      </div>
      {!learning.data?.badges.length && (
        <EmptyState title="Your collection is just getting started." icon="☆">
          <p>Complete a module to begin collecting learning badges.</p>
        </EmptyState>
      )}
    </>
  );
}

function CertificateCard({ cert }: { cert: CertificateDto }) {
  const { toast } = useToast();
  const [downloading, setDownloading] = useState(false);
  const download = async () => {
    setDownloading(true);
    try {
      await downloadApi(`/verify/${encodeURIComponent(cert.serial)}/pdf`, `${cert.serial}.pdf`);
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'The certificate could not be downloaded.', 'error');
    } finally {
      setDownloading(false);
    }
  };
  return (
    <article className={`certificate-card ${cert.kind === 'expert' ? 'expert' : ''}`}>
      <div className="certificate-symbol" aria-hidden="true">
        {cert.kind === 'expert' ? '♛' : '✦'}
      </div>
      <Pill tone={cert.kind === 'expert' ? 'expert' : 'lime'}>{CERTIFICATE_KIND_LABELS[cert.kind]}</Pill>
      <h3>{cert.title}</h3>
      <p>
        Issued {date(cert.issuedAt)} · Valid until {date(cert.expiresAt)}
      </p>
      <small className="serial">{cert.serial}</small>
      <div className="certificate-actions">
        <button
          className="button button-outline button-small"
          type="button"
          onClick={() => void download()}
          disabled={downloading}
        >
          {downloading ? 'Preparing…' : 'Download PDF ↓'}
        </button>
        <Link className="button button-outline button-small" to={`/verify/${cert.serial}`}>
          Verify ↗
        </Link>
        {cert.kind === 'internship' && cert.letterAvailable && cert.recommendationUrl && (
          <a
            className="button button-outline button-small"
            href={cert.recommendationUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Letter of recommendation ↗
          </a>
        )}
      </div>
      {cert.kind === 'internship' && !cert.letterAvailable && (
        <p className="small-note">
          Unlock the certificate PDF and your mentor's letter of recommendation in{' '}
          <Link to="/credentials">Credentials</Link>.
        </p>
      )}
    </article>
  );
}

function ExpertUpgrade({ courses }: { courses: LearningCourseDto[] }) {
  const eligible = courses.filter((course) => course.certificate && !course.expertCertificate);
  const owned = courses.filter((course) => course.expertCertificate);
  if (!eligible.length && !owned.length) {
    return (
      <div className="achievement-nudge" style={{ marginBottom: 18 }}>
        <Icon name="sparkles" size={22} />
        <div>
          <strong>Unlock the Expert Certificate.</strong>
          <p>
            Complete a program and earn its free certificate of completion. You can then upgrade to the
            premium Expert Certificate, a signed, verifiable credential.
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="achievement-nudge" style={{ marginBottom: 18 }}>
      <Icon name="sparkles" size={22} />
      <div>
        <strong>
          {eligible.length ? 'You can upgrade to the Expert Certificate.' : 'Your Expert Certificates'}
        </strong>
        <p>
          {eligible.map((course) => course.program.title).join(', ')}
          {eligible.length ? '. ' : ''}
          {owned.length ? `You own: ${owned.map((course) => course.program.title).join(', ')}.` : ''}
        </p>
        <Link className="text-link" to="/credentials#expert">
          See upgrade options →
        </Link>
      </div>
    </div>
  );
}

function OrdersPanel() {
  const query = useQuery({ queryKey: ['orders'], queryFn: () => api<{ items: OrderDto[] }>('/me/orders') });
  if (query.isPending) return <Loading />;
  if (query.error) return <QueryState error={query.error} retry={() => void query.refetch()} />;
  return (
    <>
      <div className="dashboard-heading">
        <div>
          <Eyebrow>Account activity</Eyebrow>
          <h2>Your orders.</h2>
        </div>
      </div>
      {!query.data?.items.length ? (
        <EmptyState title="No purchases yet." icon="◇">
          Paid program access and order history will appear here.
        </EmptyState>
      ) : (
        <div className="table-wrap">
          <table>
            <caption className="sr-only">Your program orders</caption>
            <thead>
              <tr>
                <th scope="col">Program</th>
                <th scope="col">Amount</th>
                <th scope="col">Status</th>
                <th scope="col">Date</th>
              </tr>
            </thead>
            <tbody>
              {query.data.items.map((order) => (
                <tr key={order.id}>
                  <td>
                    <Link to={`/programs/${order.programSlug}`}>{order.programTitle}</Link>
                  </td>
                  <td>{money(order.amountCents, order.currency)}</td>
                  <td>
                    <Pill>{titleCase(order.status)}</Pill>
                  </td>
                  <td>{date(order.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
function AccountPanel({ user, onUpdate }: { user: UserDto; onUpdate: (user: UserDto) => void }) {
  const { toast } = useToast();
  return (
    <>
      <div className="dashboard-heading">
        <div>
          <Eyebrow>Your profile</Eyebrow>
          <h2>Make it yours.</h2>
        </div>
        <Avatar name={user.name} size={52} />
      </div>
      <section className="settings-panel">
        <h3>Profile details</h3>
        <p className="muted">Update your name and choose an optional public handle.</p>
        <ValidatedForm
          schema={updateMeSchema}
          defaultValues={{ name: user.name, handle: user.handle, publicProfile: user.publicProfile }}
          submitLabel="Save profile"
          submit={async (values) => {
            const updated = await api<UserDto>('/me', { method: 'PATCH', body: values });
            onUpdate(updated);
            toast('Profile saved.', 'success');
          }}
        >
          {(form) => (
            <>
              <label className="field">
                <span>Full name</span>
                <input {...form.register('name')} autoComplete="name" maxLength={120} />
                <FieldError id="profile-name-error" message={form.formState.errors.name?.message} />
              </label>
              <label className="field">
                <span>
                  Public handle <small>(optional)</small>
                </span>
                <div className="input-prefix">
                  <span>/u/</span>
                  <input
                    {...form.register('handle')}
                    placeholder="your-handle"
                    maxLength={30}
                    autoComplete="username"
                  />
                  <FieldError id="profile-handle-error" message={form.formState.errors.handle?.message} />
                </div>
              </label>
              <label className="check-field">
                <input type="checkbox" {...form.register('publicProfile')} />
                <span>Enable a public profile with my badges and certificates</span>
              </label>
              <p className="small-note">
                Choose a handle before enabling your public profile. Your email stays private.
              </p>
              {user.publicProfile && user.handle && (
                <Link className="text-link" to={`/u/${user.handle}`}>
                  View my public profile ↗
                </Link>
              )}
            </>
          )}
        </ValidatedForm>
      </section>
    </>
  );
}
function SecurityPanel() {
  const { toast, apiError } = useToast();
  const queryClient = useQueryClient();
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => api<UserSession>('/me/sessions') });
  const [confirm, setConfirm] = useState(false);
  const revoke = useMutation({
    mutationFn: () => api('/me/sessions/revoke-others', { method: 'POST' }),
    onSuccess: () => {
      toast('Other sessions revoked.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
    },
    onError: apiError,
  });
  return (
    <>
      <div className="dashboard-heading">
        <div>
          <Eyebrow>Security & sessions</Eyebrow>
          <h2>Keep control.</h2>
        </div>
      </div>
      <section className="settings-panel">
        <h3>Change password</h3>
        <p className="muted">Changing your password signs out your other devices.</p>
        <ValidatedForm
          schema={changePasswordSchema}
          defaultValues={{ currentPassword: '', newPassword: '' }}
          submitLabel="Update password"
          submit={async (values) => {
            await api('/auth/change-password', { method: 'POST', body: values });
            toast('Password updated. Other sessions signed out.', 'success');
            await queryClient.invalidateQueries({ queryKey: ['sessions'] });
          }}
        >
          {(form) => (
            <>
              <label className="field">
                <span>Current password</span>
                <input
                  type="password"
                  {...form.register('currentPassword')}
                  autoComplete="current-password"
                />
                <FieldError
                  id="change-current-error"
                  message={form.formState.errors.currentPassword?.message}
                />
              </label>
              <label className="field">
                <span>New password</span>
                <input type="password" {...form.register('newPassword')} autoComplete="new-password" />
                <PasswordStrength value={form.watch('newPassword') ?? ''} />
                <FieldError id="change-new-error" message={form.formState.errors.newPassword?.message} />
              </label>
            </>
          )}
        </ValidatedForm>
      </section>
      <section className="settings-panel">
        <div className="settings-title">
          <div>
            <h3>Signed-in sessions</h3>
            <p className="muted">Recognise your devices and close sessions you no longer use.</p>
          </div>
          <button
            type="button"
            className="button button-outline button-small"
            disabled={revoke.isPending}
            onClick={() => setConfirm(true)}
          >
            Sign out other devices
          </button>
        </div>
        {sessions.isPending ? (
          <Loading rows={2} />
        ) : sessions.error ? (
          <QueryState error={sessions.error} retry={() => void sessions.refetch()} />
        ) : !sessions.data?.items.length ? (
          <p className="muted">No active sessions found.</p>
        ) : (
          <div className="session-list">
            {sessions.data.items.map((session) => (
              <div className="session-row" key={session.createdAt}>
                <span className="session-icon" aria-hidden="true">
                  ⌁
                </span>
                <div>
                  <strong>Current device {session.current && <Pill tone="lime">This session</Pill>}</strong>
                  <small>
                    {session.userAgent ?? 'Unknown browser'} · Signed in {date(session.createdAt, true)}
                  </small>
                  <small>
                    Last active {relative(session.lastSeenAt)} · Expires {date(session.expiresAt)}
                  </small>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      <SecurityMfa />
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Sign out other devices?"
        label="Sign out others"
        pending={revoke.isPending}
        onConfirm={() => revoke.mutate(undefined, { onSuccess: () => setConfirm(false) })}
      >
        <p>
          This keeps your current session open and ends every other session. You will need to sign in again on
          your other devices.
        </p>
      </ConfirmDialog>
    </>
  );
}
function PrivacyPanel({ user }: { user: UserDto }) {
  const { toast, apiError } = useToast();
  const { logout } = useSession();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState(false);
  const [exporting, setExporting] = useState(false);
  const deletion = useMutation({
    mutationFn: (password: string) => api<void>('/me', { method: 'DELETE', body: { password } }),
    onSuccess: async () => {
      await logout();
      queryClient.clear();
      toast('Account deleted. Your private data has been removed.', 'success');
      navigate('/');
    },
    onError: apiError,
  });
  return (
    <>
      <div className="dashboard-heading">
        <div>
          <Eyebrow>Your data, your choices</Eyebrow>
          <h2>Privacy matters.</h2>
        </div>
      </div>
      <section className="settings-panel">
        <h3>Export your academy data</h3>
        <p className="muted">
          Download a JSON snapshot of your profile, enrolments, progress, badges and certificates.
        </p>
        <button
          type="button"
          className="button button-outline"
          disabled={exporting}
          onClick={async () => {
            setExporting(true);
            try {
              await downloadApi('/me/export', `academy-data-${user.id.slice(0, 8)}.json`);
              toast('Your data export has downloaded.', 'success');
            } catch (error) {
              apiError(error);
            } finally {
              setExporting(false);
            }
          }}
        >
          {exporting ? 'Preparing export…' : 'Download my data'} <span aria-hidden="true">↓</span>
        </button>
      </section>
      <section className="settings-panel danger-panel">
        <h3>Delete account</h3>
        <p className="muted">
          This removes your private data and active sessions. Credential serials remain only as anonymous
          revocation records. This cannot be undone.
        </p>
        <button className="button button-danger" type="button" onClick={() => setConfirm(true)}>
          Request account deletion
        </button>
      </section>
      <ConfirmDialog
        open={confirm}
        title="Delete your academy account?"
        label="Permanently delete account"
        danger
        pending={deletion.isPending}
        hideConfirm
        onClose={() => setConfirm(false)}
        onConfirm={() => undefined}
      >
        <p>
          Your learning progress, credentials, badges, sessions and profile will be removed. This cannot be
          undone.
        </p>
        <ValidatedForm
          schema={deleteAccountSchema}
          defaultValues={{ password: '' }}
          submitLabel="Confirm deletion"
          submit={async (values) => {
            await deletion.mutateAsync(values.password);
          }}
        >
          {(form) => (
            <label className="field">
              <span>Enter your password to confirm</span>
              <input type="password" {...form.register('password')} autoComplete="current-password" />
              <FieldError id="delete-password-error" message={form.formState.errors.password?.message} />
            </label>
          )}
        </ValidatedForm>
      </ConfirmDialog>
    </>
  );
}
export function LessonViewer() {
  const { slug = '', lessonSlug = '' } = useParams();
  const queryClient = useQueryClient();
  const { toast, apiError } = useToast();
  const { user } = useSession();
  const program = useQuery({
    queryKey: ['program', slug],
    queryFn: () => api<ProgramDetailDto>(`/programs/${encodeURIComponent(slug)}`),
  });
  const lesson = useQuery({
    queryKey: ['lesson', slug, lessonSlug],
    queryFn: () =>
      api<LessonDetailDto>(`/programs/${encodeURIComponent(slug)}/lessons/${encodeURIComponent(lessonSlug)}`),
    enabled: true,
  });
  const [completedSlug, setCompletedSlug] = useState<string | null>(null);
  const completed = completedSlug === lessonSlug;
  const started = useRef<number | null>(null);
  useEffect(() => {
    started.current = Date.now();
  }, [slug, lessonSlug]);
  const complete = useMutation({
    mutationFn: () =>
      api<{
        completedAt: string;
        badges: unknown[];
        progress: { completedLessons: number; totalLessons: number; percent: number };
        enrollmentCompleted: boolean;
      }>(`/lessons/${lesson.data?.id}/complete`, {
        method: 'POST',
        body: {
          secondsSpent: Math.min(86400, Math.floor((Date.now() - (started.current ?? Date.now())) / 1000)),
        },
      }),
    onSuccess: (data) => {
      setCompletedSlug(lessonSlug);
      toast(
        data.enrollmentCompleted
          ? 'Program complete. Your credential eligibility is ready to review.'
          : 'Lesson complete. Your progress is saved.',
        'success',
      );
      void queryClient.invalidateQueries({ queryKey: ['lesson', slug, lessonSlug] });
      void queryClient.invalidateQueries({ queryKey: ['program', slug] });
      void queryClient.invalidateQueries({ queryKey: ['learning'] });
    },
    onError: apiError,
  });
  const project = useMutation({
    mutationFn: (values: { url: string; notes: string }) =>
      api(`/lessons/${lesson.data?.id}/project`, { method: 'POST', body: values }),
    onSuccess: () => {
      toast('Project submitted for review.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['lesson', slug, lessonSlug] });
      void queryClient.invalidateQueries({ queryKey: ['learning'] });
    },
    onError: apiError,
  });
  const data = lesson.data;
  const locked = !user
    ? !!program.data?.levels
        .flatMap((level) => level.modules.flatMap((module) => module.lessons))
        .find((item) => item.slug === lessonSlug && !item.isPreview)
    : data?.locked;
  const levelExam = data
    ? program.data?.levels.find((level) => level.level === data.module.level)?.exam
    : undefined;
  const lessonSequence =
    program.data?.levels.flatMap((level) => level.modules.flatMap((module) => module.lessons)) ?? [];
  const lessonPosition = lessonSequence.findIndex((lesson) => lesson.slug === lessonSlug) + 1;
  const video = videoEmbed(data?.videoUrl);
  return (
    <div className="lesson-page">
      <div className="lesson-topbar">
        <Link to={`/programs/${slug}`}>← {program.data?.title ?? 'Learning program'}</Link>
        <div>
          <Pill>{data ? LESSON_KIND_LABELS[data.kind] : 'Lesson'}</Pill>
          <span>{data ? `${data.durationMin} min` : 'Self-paced'}</span>
        </div>
      </div>
      <div className="lesson-layout">
        <aside className="lesson-sidebar" aria-label="Program curriculum">
          <div className="lesson-sidebar-head">
            <small>YOUR LEARNING SPACE</small>
            <strong>{program.data?.title ?? 'Curriculum'}</strong>
          </div>
          {program.isPending ? (
            <Loading rows={5} />
          ) : program.error ? (
            <QueryState error={program.error} retry={() => void program.refetch()} />
          ) : (
            <nav>
              {program.data?.levels.map((level) => (
                <div className="sidebar-level" key={level.id}>
                  <h2>
                    {LEVEL_LABELS[level.level]} <small>{level.modules.length} modules</small>
                  </h2>
                  {level.modules.map((module) => (
                    <details
                      key={module.id}
                      open={
                        module.lessons.some((item) => item.slug === lessonSlug) || level.level === 'beginner'
                      }
                    >
                      <summary>
                        {module.title}
                        <span aria-hidden="true">⌄</span>
                      </summary>
                      {module.lessons.map((item) => (
                        <Link
                          key={item.id}
                          className={item.slug === lessonSlug ? 'current' : ''}
                          to={`/programs/${slug}/lessons/${item.slug}`}
                          aria-current={item.slug === lessonSlug ? 'page' : undefined}
                        >
                          <span className="sidebar-lesson-icon" aria-hidden="true">
                            {data?.completed && item.id === data.id ? '✓' : '›'}
                          </span>
                          <span>
                            {item.title}
                            <small>
                              {item.durationMin} min {item.isPreview ? '· Preview' : ''}
                            </small>
                          </span>
                        </Link>
                      ))}
                      {module.lessons.length === 0 && <p className="small-note">Lessons coming soon</p>}
                    </details>
                  ))}
                </div>
              ))}
            </nav>
          )}
        </aside>
        <article className="lesson-content">
          <div className="breadcrumbs">
            <Link to="/dashboard">Dashboard</Link>
            <span aria-hidden="true">/</span>
            <Link to={`/programs/${slug}`}>{program.data?.category ?? 'Program'}</Link>
            <span aria-hidden="true">/</span>
            <span>{data?.module.title ?? 'Lesson'}</span>
          </div>
          {lesson.isPending ? (
            user ? (
              <Loading label="Opening your lesson…" rows={8} />
            ) : (
              <Loading label="Checking lesson access…" rows={5} />
            )
          ) : lesson.error ? (
            <QueryState error={lesson.error} retry={() => void lesson.refetch()} />
          ) : data ? (
            <>
              <div className="lesson-title-row">
                <div>
                  {lessonPosition === 1 && (
                    <p className="lesson-welcome">
                      Let's get started. Your next chapter begins with this lesson.
                    </p>
                  )}
                  <div className="card-meta">
                    <span>
                      Lesson {lessonPosition || 1} of {lessonSequence.length || '—'}
                    </span>
                    <span>{LEVEL_LABELS[data.module.level]}</span>
                    <span>{LESSON_KIND_LABELS[data.kind]}</span>
                    {data.reviewStatus === 'draft' && <Pill tone="orange">Draft · in review</Pill>}
                  </div>
                  <h1>{data.title}</h1>
                  <p>{data.summary}</p>
                </div>
                <span
                  className={`completion-ring ${data.completed || completed ? 'done' : ''}`}
                  aria-label={data.completed || completed ? 'Lesson completed' : 'Lesson not completed'}
                >
                  <span aria-hidden="true">{data.completed || completed ? '✓' : '○'}</span>
                </span>
              </div>
              {locked ? (
                <EmptyState
                  title="Unlock your next learning step."
                  icon="⌙"
                  action={
                    user ? (
                      <Link className="button button-primary" to={`/programs/${slug}`}>
                        Explore the program ↗
                      </Link>
                    ) : (
                      <Link
                        className="button button-primary"
                        to={`/login?next=${encodeURIComponent(location.pathname)}`}
                      >
                        Sign in to start ↗
                      </Link>
                    )
                  }
                >
                  <p>
                    This lesson is part of the enrolled curriculum. Preview lessons are open to everyone.
                    Return to the program page to enrol, or sign in if you already have access.
                  </p>
                </EmptyState>
              ) : (
                <>
                  <Markdown content={data.contentMd} className="lesson-markdown" />
                  {!data.contentMd && (
                    <div className="notice">
                      This lesson's learning content is being prepared. You can explore the resources and
                      module assessment while the curriculum is reviewed.
                    </div>
                  )}
                  {video && (
                    <div className="video-block">
                      <h2>Watch the lesson</h2>
                      <iframe
                        src={video}
                        title={`${data.title} video lesson`}
                        loading="lazy"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                        allowFullScreen
                      />
                    </div>
                  )}
                  {data.videoUrl && !video && (
                    <p className="small-note">
                      A video is attached to this lesson.{' '}
                      <a href={data.videoUrl} target="_blank" rel="noopener noreferrer">
                        Open the external video ↗
                      </a>
                    </p>
                  )}
                  {!!data.resources.length && (
                    <section className="lesson-resources">
                      <h2>
                        Keep exploring <span aria-hidden="true">↗</span>
                      </h2>
                      <p>Tools, guides and datasets for this lesson.</p>
                      <div>
                        {data.resources.map((resource) => (
                          <a key={resource.id} href={resource.url} target="_blank" rel="noopener noreferrer">
                            <span className="resource-kind" aria-hidden="true">
                              {resource.kind === 'code'
                                ? '</>'
                                : resource.kind === 'video'
                                  ? '▶'
                                  : resource.kind === 'dataset'
                                    ? '▤'
                                    : '↗'}
                            </span>
                            <span>
                              <strong>{resource.label}</strong>
                              <small>{titleCase(resource.kind)} · Opens in a new tab</small>
                            </span>
                            <span aria-hidden="true">↗</span>
                          </a>
                        ))}
                      </div>
                    </section>
                  )}
                  {data.quiz && <AssessmentCard quiz={data.quiz} from={slug + '/lessons/' + lessonSlug} />}
                  {levelExam && <AssessmentCard quiz={levelExam} from={slug + '/lessons/' + lessonSlug} />}
                  {(data.kind === 'project' || data.kind === 'assessment') && (
                    <section className="project-panel">
                      <div className="settings-title">
                        <div>
                          <Eyebrow>Show your work</Eyebrow>
                          <h2>Submit your {data.kind === 'project' ? 'project' : 'assessment work'}.</h2>
                          <p>Share a secure link to your project and add a few notes for the reviewer.</p>
                        </div>
                        {data.project && (
                          <Pill
                            tone={
                              data.project.status === 'approved'
                                ? 'lime'
                                : data.project.status === 'revision_requested'
                                  ? 'orange'
                                  : 'default'
                            }
                          >
                            {titleCase(data.project.status)}
                          </Pill>
                        )}
                      </div>
                      {data.project && (
                        <div className="submission-review">
                          <p>
                            <a href={data.project.url} target="_blank" rel="noopener noreferrer">
                              View submitted work ↗
                            </a>
                            <small>Submitted {date(data.project.submittedAt)}</small>
                          </p>
                          {data.project.reviewNotes && (
                            <div>
                              <strong>Reviewer feedback</strong>
                              <p>{data.project.reviewNotes}</p>
                            </div>
                          )}
                        </div>
                      )}
                      <ValidatedForm
                        schema={submitProjectSchema}
                        defaultValues={{ url: '', notes: '' }}
                        submitLabel={data.project ? 'Submit an updated project' : 'Submit project for review'}
                        submit={async (values) => {
                          await project.mutateAsync(values);
                        }}
                      >
                        {(form) => (
                          <>
                            <label className="field">
                              <span>
                                Project URL <small>(https only)</small>
                              </span>
                              <input
                                {...form.register('url')}
                                type="url"
                                placeholder="https://your-project.example.com"
                              />
                              <FieldError
                                id="project-url-error"
                                message={form.formState.errors.url?.message}
                              />
                            </label>
                            <label className="field">
                              <span>
                                Reviewer notes <small>(optional)</small>
                              </span>
                              <textarea
                                {...form.register('notes')}
                                rows={3}
                                maxLength={2000}
                                placeholder="What should the reviewer know about your approach?"
                              />
                              <FieldError
                                id="project-notes-error"
                                message={form.formState.errors.notes?.message}
                              />
                            </label>
                          </>
                        )}
                      </ValidatedForm>
                    </section>
                  )}
                  <div className="lesson-complete-panel">
                    <div>
                      <span className="complete-symbol" aria-hidden="true">
                        {data.completed || completed ? '✓' : '○'}
                      </span>
                      <div>
                        <h2>
                          {data.completed || completed ? 'Lesson complete.' : 'Ready for your next step?'}
                        </h2>
                        <p>
                          {data.completed || completed
                            ? 'You can revisit this lesson whenever you need a refresher.'
                            : 'Finished the lesson? Save it to your learning record, then move on whenever you are ready.'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="button button-primary"
                      disabled={complete.isPending || data.completed || completed || !user?.emailVerified}
                      onClick={() => complete.mutate()}
                    >
                      {data.completed || completed
                        ? 'Completed ✓'
                        : complete.isPending
                          ? 'Saving progress…'
                          : 'Mark lesson complete'}{' '}
                      <span aria-hidden="true">→</span>
                    </button>
                  </div>
                  {!user?.emailVerified && (
                    <p className="small-note">
                      Verify your email to save progress. <Link to="/dashboard">Open your dashboard →</Link>
                    </p>
                  )}
                </>
              )}
              <nav
                className={`lesson-nav lesson-next-bar ${data.previous ? '' : 'lesson-next-only'}`}
                aria-label="Lesson navigation"
              >
                <div>
                  {data.previous && (
                    <Link to={`/programs/${slug}/lessons/${data.previous.slug}`}>
                      <small>← Previous lesson</small>
                      <strong>{data.previous.title}</strong>
                    </Link>
                  )}
                </div>
                <div>
                  {data.next && (
                    <Link className="lesson-nav-next" to={`/programs/${slug}/lessons/${data.next.slug}`}>
                      <span>
                        <small>Next lesson</small>
                        <strong>{data.next.title}</strong>
                      </span>
                      <span className="next-lesson-arrow" aria-hidden="true">
                        <Icon name="arrow" size={20} />
                      </span>
                    </Link>
                  )}
                </div>
              </nav>
            </>
          ) : (
            <QueryState
              error={new ApiError(404, 'not_found', 'That lesson could not be found in this program.')}
            />
          )}
        </article>
      </div>
      <CoachWidget programSlug={slug} lessonSlug={lessonSlug} />
    </div>
  );
}
export function QuizPlayer() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const queryClient = useQueryClient();
  const { toast, apiError } = useToast();
  const query = useQuery({ queryKey: ['quiz', id], queryFn: () => api<QuizDto>(`/quizzes/${id}`) });
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [result, setResult] = useState<AttemptResultDto | null>(null);
  const [startedAt, setStartedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const submitLock = useRef(false);
  const quiz = query.data;
  const limit = quiz?.timeLimitMin
    ? Math.max(0, Math.ceil(quiz.timeLimitMin * 60 - (now - startedAt) / 1000))
    : null;
  const submit = useMutation({
    mutationFn: (payload: Record<string, string[]>) =>
      api<AttemptResultDto>(`/quizzes/${id}/attempts`, {
        method: 'POST',
        body: quizAttemptSchema.parse({ answers: payload }),
      }),
    onSuccess: (data) => {
      submitLock.current = false;
      setResult(data);
      toast(
        data.passed
          ? 'Assessment passed. Well earned.'
          : 'Attempt saved. Review the explanations and try again.',
        data.passed ? 'success' : 'info',
      );
      void queryClient.invalidateQueries({ queryKey: ['quiz', id] });
      void queryClient.invalidateQueries({ queryKey: ['program'] });
      void queryClient.invalidateQueries({ queryKey: ['learning'] });
    },
    onError: (error) => {
      submitLock.current = false;
      apiError(error);
    },
  });
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (limit === 0 && quiz && !result && !submitLock.current) {
      submitLock.current = true;
      submit.mutate(answers);
    }
  }, [limit, quiz, result, answers, submit]);
  const change = (questionId: string, optionId: string, multi: boolean) => {
    setAnswers((current) => {
      const selected = current[questionId] ?? [];
      return {
        ...current,
        [questionId]: multi
          ? selected.includes(optionId)
            ? selected.filter((id) => id !== optionId)
            : [...selected, optionId]
          : [optionId],
      };
    });
  };
  const back = `/programs/${params.get('from')?.split('/')[0] ?? ''}`;
  const canAttempt = quiz && !result && quiz.attemptsUsed < quiz.maxAttempts;
  const answered = quiz
    ? quiz.questions.filter((question) => (answers[question.id] ?? []).length > 0).length
    : 0;
  return (
    <div className="quiz-page">
      <PageTitle>{quiz?.title ?? 'Assessment'}</PageTitle>
      <Link to={back} className="auth-back">
        ← Back to your learning path
      </Link>
      {query.isPending ? (
        <Loading label="Preparing your assessment…" rows={5} />
      ) : query.error ? (
        <QueryState error={query.error} retry={() => void query.refetch()} />
      ) : quiz ? (
        <>
          {result ? (
            <section className="quiz-results" aria-live="polite">
              <div className={`result-hero ${result.passed ? 'passed' : 'failed'}`}>
                <span className="result-icon" aria-hidden="true">
                  {result.passed ? '✓' : '◎'}
                </span>
                <Eyebrow>{result.passed ? 'Assessment passed' : 'Keep building'}</Eyebrow>
                <h1>{result.passed ? 'Knowledge, put to work.' : 'A useful first attempt.'}</h1>
                <p>
                  {result.passed
                    ? 'You have met the assessment threshold. Your learning record is updated.'
                    : 'Review the explanations below and use another attempt when you are ready.'}
                </p>
                <div className="result-score">
                  <strong>{result.percent}%</strong>
                  <span>
                    {result.score} / {result.maxScore} points
                    <br />
                    Pass mark: {result.passPercent}%
                  </span>
                </div>
                <div className="result-meta">
                  <span>{result.attemptsUsed} attempts used</span>
                  <span>{result.attemptsLeft} attempts remaining</span>
                </div>
                <div className="result-actions">
                  <Link to={back} className="button button-primary">
                    Return to lesson ↗
                  </Link>
                  {result.attemptsLeft > 0 && (
                    <button
                      className="button button-outline"
                      type="button"
                      onClick={() => {
                        setResult(null);
                        setAnswers({});
                        setStartedAt(Date.now());
                        setNow(Date.now());
                        submitLock.current = false;
                      }}
                    >
                      Try again
                    </button>
                  )}
                </div>
              </div>
              <h2 className="result-review-title">Your answers, explained</h2>
              {quiz.questions.map((question, index) => {
                const detail = result.questions.find((item) => item.questionId === question.id);
                if (!detail) return null;
                return (
                  <article className="result-question" key={question.id}>
                    <div className="result-question-head">
                      <span
                        className={`result-answer-icon ${detail.correct ? 'correct' : 'incorrect'}`}
                        aria-hidden="true"
                      >
                        {detail.correct ? '✓' : '×'}
                      </span>
                      <div>
                        <small>
                          QUESTION {index + 1} · {detail.earned} / {detail.points} POINTS
                        </small>
                        <Markdown content={question.promptMd} />
                      </div>
                    </div>
                    <div className="result-options">
                      {question.options.map((option) => (
                        <div
                          className={`${detail.correctOptionIds.includes(option.id) ? 'correct-option' : ''} ${detail.selectedOptionIds.includes(option.id) ? 'selected-option' : ''}`}
                          key={option.id}
                        >
                          <span aria-hidden="true">
                            {detail.correctOptionIds.includes(option.id)
                              ? '✓'
                              : detail.selectedOptionIds.includes(option.id)
                                ? '×'
                                : '○'}
                          </span>
                          {option.label}
                          <small>
                            {detail.correctOptionIds.includes(option.id)
                              ? 'Correct answer'
                              : detail.selectedOptionIds.includes(option.id)
                                ? 'Your choice'
                                : ''}
                          </small>
                        </div>
                      ))}
                    </div>
                    {detail.explanationMd && (
                      <div className="result-explanation">
                        <strong>Why this works</strong>
                        <Markdown content={detail.explanationMd} />
                      </div>
                    )}
                  </article>
                );
              })}
            </section>
          ) : (
            <section className="quiz-paper">
              <div className="quiz-paper-head">
                <div>
                  <Eyebrow>{quiz.kind === 'exam' ? 'Level assessment' : 'Knowledge check'}</Eyebrow>
                  <h1>{quiz.title}</h1>
                  <p>
                    {quiz.questions.length} questions · {quiz.passPercent}% to pass ·{' '}
                    {Math.max(0, quiz.maxAttempts - quiz.attemptsUsed)} attempts remaining.
                  </p>
                </div>
                {limit !== null && (
                  <div
                    className={`quiz-timer ${limit < 60 ? 'urgent' : ''}`}
                    role="timer"
                    aria-label="Time remaining"
                  >
                    <small>TIME REMAINING</small>
                    <strong>
                      {Math.floor(limit / 60)}:{String(limit % 60).padStart(2, '0')}
                    </strong>
                  </div>
                )}
              </div>
              {!canAttempt ? (
                <EmptyState
                  title={
                    quiz.passed ? 'You have already passed this assessment.' : 'All attempts have been used.'
                  }
                  action={
                    <Link className="button button-outline" to={back}>
                      Return to the lesson ↗
                    </Link>
                  }
                >
                  {quiz.passed
                    ? 'Your achievement is saved in your learning record.'
                    : 'Review the lesson resources before requesting additional help from the academy team.'}
                </EmptyState>
              ) : (
                <>
                  <div className="quiz-progress">
                    <Progress value={Math.round((answered / Math.max(1, quiz.questions.length)) * 100)} />
                    <span>
                      {answered} of {quiz.questions.length} answered
                    </span>
                  </div>
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (answered === quiz.questions.length && !submitLock.current) {
                        submitLock.current = true;
                        submit.mutate(answers);
                      }
                    }}
                    className="quiz-form"
                  >
                    <ol>
                      {quiz.questions.map((question, index) => {
                        const multi = question.kind === 'multi_choice';
                        return (
                          <li className="quiz-question" key={question.id}>
                            <div className="question-number">{String(index + 1).padStart(2, '0')}</div>
                            <div className="question-body">
                              <div className="question-meta">
                                <span>{multi ? 'Select all that apply' : 'Choose one answer'}</span>
                                <span>{question.points} points</span>
                              </div>
                              <Markdown content={question.promptMd} />
                              <fieldset aria-describedby={`question-${index}-help`}>
                                <legend className="sr-only">
                                  Question {index + 1}: choose {multi ? 'all correct answers' : 'one answer'}
                                </legend>
                                <p id={`question-${index}-help`} className="sr-only">
                                  Question {index + 1}, {question.points} points.{' '}
                                  {multi ? 'Select all correct options.' : 'Choose one answer.'}
                                </p>
                                {question.options.map((option, optionIndex) => (
                                  <label
                                    className={`quiz-option ${(answers[question.id] ?? []).includes(option.id) ? 'selected' : ''}`}
                                    key={option.id}
                                  >
                                    <input
                                      type={multi ? 'checkbox' : 'radio'}
                                      name={`question-${question.id}`}
                                      value={option.id}
                                      checked={(answers[question.id] ?? []).includes(option.id)}
                                      onChange={() => change(question.id, option.id, multi)}
                                      required={!multi && !result}
                                    />
                                    <span className="custom-choice" aria-hidden="true" />
                                    <span>{option.label}</span>
                                    <span className="option-letter" aria-hidden="true">
                                      {String.fromCharCode(65 + optionIndex)}
                                    </span>
                                  </label>
                                ))}
                              </fieldset>
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                    {submit.error && (
                      <QueryState
                        error={submit.error}
                        retry={() => {
                          submitLock.current = true;
                          submit.mutate(answers);
                        }}
                      />
                    )}
                    <div className="quiz-submit">
                      <div>
                        <strong>Ready when you are.</strong>
                        <p>Answer every question, then submit your assessment.</p>
                      </div>
                      <button
                        className="button button-primary"
                        type="submit"
                        disabled={
                          submit.isPending || answered < quiz.questions.length || (!!limit && limit <= 0)
                        }
                      >
                        {submit.isPending ? 'Scoring your answers…' : 'Submit assessment'}{' '}
                        <span aria-hidden="true">→</span>
                      </button>
                    </div>
                    {answered < quiz.questions.length && (
                      <p className="small-note" role="status">
                        {quiz.questions.length - answered} questions still need an answer.
                      </p>
                    )}
                  </form>
                </>
              )}
            </section>
          )}
        </>
      ) : null}
    </div>
  );
}
