import type { BadgeDto, CertificateDto, LearningCourseDto, ProgramSummaryDto } from '@shared/api';
import { LEVEL_LABELS, type CredentialTier, type LevelKey, type Role } from '@shared/constants';

export interface PublicProfileDto {
  name: string;
  handle: string;
  badges: BadgeDto[];
  certificates: CertificateDto[];
}
export interface UserSession {
  items: {
    current: boolean;
    createdAt: string;
    expiresAt: string;
    lastSeenAt: string;
    userAgent: string | null;
  }[];
}
export interface OrderDto {
  id: string;
  programSlug: string;
  programTitle: string;
  amountCents: number;
  currency: string;
  status: string;
  createdAt: string;
  paidAt: string | null;
}
export interface AdminProgramListItem {
  id: string;
  slug: string;
  title: string;
  status: string;
  category: string;
  priceCents: number;
  updatedAt: string;
  counts: { levels: number; modules: number; lessons: number };
}
export interface AdminCertificateDto {
  serial: string;
  kind: 'level' | 'program';
  title: string;
  recipient: string;
  email: string;
  issuedAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
}
export interface AdminFeedbackDto {
  id: string;
  rating: number;
  comments: string;
  createdAt: string;
  programTitle: string;
  userName: string;
}
export interface AdminProjectDto {
  id: string;
  url: string;
  notes: string;
  status: string;
  submittedAt: string;
  lessonTitle: string;
  priority?: boolean;
  user: { name: string; email: string };
}
export interface NewBadgeDto {
  newBadges?: BadgeDto[];
  badges?: BadgeDto[];
}
export const STAFF = ['instructor', 'admin', 'owner'];
export const ADMIN = ['admin', 'owner'];
export const staff = (role?: Role) => (role ? STAFF.includes(role) : false);
export const administrator = (role?: Role) => (role ? ADMIN.includes(role) : false);
export const money = (cents: number, currency = 'USD') =>
  new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(cents / 100);
export const price = (program: Pick<ProgramSummaryDto, 'priceCents' | 'currency'>) =>
  program.priceCents === 0 ? 'Free access' : money(program.priceCents, program.currency);
export const date = (value?: string | null, withTime = false) =>
  value
    ? new Intl.DateTimeFormat(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
      }).format(new Date(value))
    : '—';
export const relative = (value: string) => {
  const days = Math.round((Date.now() - new Date(value).getTime()) / 86400000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return date(value);
};
export const lessonOrder = (courses: LearningCourseDto[]) =>
  courses.flatMap((course) =>
    course.program.levels.flatMap((level) =>
      level.modules.flatMap((module) => module.lessons.map((lesson) => ({ course, level, module, lesson }))),
    ),
  );
export const continueLesson = (course: LearningCourseDto) => {
  const all = lessonOrder([course]);
  return all.find((item) => !item.lesson.id) ?? all[0];
};
export const coverImages: Record<string, { src: string; alt: string }> = {
  'python-programming': {
    src: '/course-illustrations/python-programming.webp',
    alt: 'A young programmer typing Python on a laptop in a bright classroom',
  },
  'artificial-intelligence': {
    src: '/course-illustrations/artificial-intelligence.webp',
    alt: 'An AI engineer reviewing data visualisations at a research lab',
  },
  'machine-learning': {
    src: '/course-illustrations/machine-learning.webp',
    alt: 'Students and a mentor discussing machine-learning charts on a whiteboard',
  },
  'data-science-analytics': {
    src: '/course-illustrations/data-science.webp',
    alt: 'A data analyst studying charts on her laptop',
  },
  'data-science': {
    src: '/course-illustrations/data-science.webp',
    alt: 'A data analyst studying charts on her laptop',
  },
  'digital-marketing-growth': {
    src: '/course-illustrations/digital-marketing.webp',
    alt: 'A digital marketer reviewing social media analytics',
  },
  'generative-ai': {
    src: '/course-illustrations/generative-ai.webp',
    alt: 'Students chatting with an AI assistant while a mentor looks on',
  },
  'web-development': {
    src: '/course-illustrations/web-development.webp',
    alt: 'Two web developers collaborating on a website design',
  },
  'cybersecurity-foundations': {
    src: '/course-illustrations/cybersecurity-foundations.webp',
    alt: 'A cybersecurity analyst working in a security operations centre',
  },
  'cloud-devops': {
    src: '/course-illustrations/cloud-devops.webp',
    alt: 'A cloud engineer at a multi-monitor workstation',
  },
  'data-engineering-sql': {
    src: '/course-illustrations/data-engineering-sql.webp',
    alt: 'A data engineer holding a tablet beside server racks',
  },
  'microsoft-solutions-architect': {
    src: '/course-illustrations/microsoft-solutions-architect.webp',
    alt: 'A solutions architect explaining a cloud architecture diagram on a whiteboard',
  },
  'nvidia-llm-agents-production': {
    src: '/course-illustrations/nvidia-llm-agents.webp',
    alt: 'An AI engineer reviewing an agent evaluation dashboard',
  },
  'cisco-ccna-networking': {
    src: '/course-illustrations/cisco-ccna.webp',
    alt: 'Two network engineers configuring routers and switches in a lab',
  },
  'microsoft-azure-fundamentals': {
    src: '/course-illustrations/microsoft-azure-fundamentals.webp',
    alt: 'A cloud engineer exploring a cloud portal on a large monitor',
  },
  'nvidia-ai-accelerated-computing': {
    src: '/course-illustrations/nvidia-ai-foundations.webp',
    alt: 'A machine learning student training a model in a computer lab',
  },
  'cisco-ccnp-cybersecurity': {
    src: '/course-illustrations/cisco-ccnp-cybersecurity.webp',
    alt: 'A security analyst investigating an incident in a security operations centre',
  },
  'ibm-watsonx-ai-architecture': {
    src: '/course-illustrations/ibm-watsonx.webp',
    alt: 'An AI solutions engineer presenting a generative AI architecture',
  },
  'microsoft-azure-administrator': {
    src: '/course-illustrations/microsoft-azure-administrator.webp',
    alt: 'A system administrator working in a server room with a laptop',
  },
  'nvidia-ai-infrastructure-operations': {
    src: '/course-illustrations/nvidia-ai-infrastructure.webp',
    alt: 'An infrastructure engineer inspecting a GPU server rack',
  },
  'ibm-data-science-foundations': {
    src: '/course-illustrations/ibm-data-science.webp',
    alt: 'A data analyst studying a pandas dataframe and bar chart',
  },
  'cisco-ccst-networking': {
    src: '/course-illustrations/cisco-ccst-networking.webp',
    alt: 'An IT technician patching cables in a network rack',
  },
  'ibm-ai-literacy': {
    src: '/course-illustrations/ibm-ai-literacy.webp',
    alt: 'Professionals and students in an AI literacy training session',
  },
};
export const cover = (program: Pick<ProgramSummaryDto, 'slug' | 'coverPath'>) =>
  program.coverPath
    ? { src: program.coverPath, alt: `${program.slug} course photograph` }
    : coverImages[program.slug];
export const levelTitle = (level: LevelKey) => LEVEL_LABELS[level];
export const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong. Please try again.';
export const titleCase = (text: string) =>
  text.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((word) => word[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
export const videoEmbed = (url?: string | null): string | null => {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.hostname === 'youtu.be')
      return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(parsed.pathname.slice(1))}`;
    if (
      ['www.youtube.com', 'youtube.com', 'www.youtube-nocookie.com', 'youtube-nocookie.com'].includes(
        parsed.hostname,
      )
    ) {
      const id = parsed.hostname.includes('nocookie')
        ? parsed.pathname.split('/').pop()
        : (parsed.searchParams.get('v') ?? parsed.pathname.split('/').pop());
      return id && /^[a-zA-Z0-9_-]+$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null;
    }
    if (['player.vimeo.com', 'vimeo.com', 'www.vimeo.com'].includes(parsed.hostname)) {
      const id = parsed.pathname.split('/').filter(Boolean).pop();
      return id && /^\d+$/.test(id) ? `https://player.vimeo.com/video/${id}` : null;
    }
  } catch {
    return null;
  }
  return null;
};
export const badgeArt = (badge: Pick<BadgeDto, 'name' | 'kind'>) => {
  const letters: Record<string, string> = {
    module: '01',
    skill: '+',
    level: '03',
    program: '★',
    special: '✦',
  };
  return letters[badge.kind] ?? badge.name.slice(0, 1);
};

/** Credential track shown on every program card (colour, icon, ribbon shape and CTA differ by tier). */
export const credentialTierMeta: Record<
  CredentialTier,
  { label: string; short: string; blurb: string; icon: string; cta: string }
> = {
  badge: {
    label: 'Skill badges',
    short: 'Badges',
    blurb: 'Collect a skill badge for every module you finish, then the certificate of completion.',
    icon: '◆',
    cta: 'Start earning badges',
  },
  certificate: {
    label: 'Certificate of completion',
    short: 'Certificates',
    blurb: 'Earn the academy certificate of completion when you finish all three levels.',
    icon: '✦',
    cta: 'Earn your certificate',
  },
  associate: {
    label: 'Associate certificate',
    short: 'Associate',
    blurb: 'Earn the associate certificate after the intermediate level, plus the program certificate.',
    icon: '⛨',
    cta: 'Earn your associate certificate',
  },
  expert: {
    label: 'Expert certificate',
    short: 'Expert',
    blurb:
      'Associate and program certificates, plus the premium Expert Certificate that proves expert-level skill.',
    icon: '★',
    cta: 'Unlock the expert certificate',
  },
};
export const tierOf = (program: Pick<ProgramSummaryDto, 'credentialTier'>) =>
  credentialTierMeta[program.credentialTier] ?? credentialTierMeta.certificate;
