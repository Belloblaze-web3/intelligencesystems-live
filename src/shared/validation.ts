import { z } from 'zod';
import {
  APPLICATION_STATUSES,
  BLOOM_LEVELS,
  DIFFICULTIES,
  LEVELS,
  LESSON_KINDS,
  QUESTION_KINDS,
  RESOURCE_KINDS,
  ROLES,
  WORK_TYPES,
} from './constants';

/** Turns a zod error into a field -> message map for API error responses. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.length ? issue.path.map(String).join('.') : '_';
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

export const slugSchema = z
  .string()
  .trim()
  .min(2, 'Must be at least 2 characters.')
  .max(80, 'Must be 80 characters or fewer.')
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and single hyphens.');

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'Email is too long.')
  .pipe(z.email('Enter a valid email address.'));

export const nameSchema = z
  .string()
  .trim()
  .min(2, 'Name must be at least 2 characters.')
  .max(120, 'Name must be 120 characters or fewer.')
  .regex(/^[^\p{Cc}<>]+$/u, 'Name contains invalid characters.');

export const handleSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{1,29}$/, 'Use 2–30 lowercase letters, numbers or hyphens.');

const COMMON_PASSWORDS = new Set([
  'password1234',
  'password12345',
  '123456789012',
  'qwertyuiop12',
  'qwerty123456',
  'iloveyou1234',
  'admin1234567',
  'letmein12345',
  'welcome12345',
  'changeme1234',
  'passwordpassword',
  '123123123123',
]);

export const passwordSchema = z
  .string()
  .min(12, 'Use at least 12 characters.')
  .max(128, 'Use 128 characters or fewer.')
  .refine(
    (value) => !COMMON_PASSWORDS.has(value.toLowerCase()),
    'That password is too common. Choose another.',
  )
  .refine((value) => new Set(value).size >= 6, 'Use at least 6 different characters.')
  .refine((value) => !/\s{2,}/.test(value), 'Do not repeat spaces.');

/** Basic password strength score 0–4, used by the web client to show a meter. */
export function passwordStrength(value: string): number {
  if (!value) return 0;
  let score = 0;
  if (value.length >= 12) score += 1;
  if (value.length >= 16) score += 1;
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score += 1;
  if (/[0-9]/.test(value) && /[^A-Za-z0-9]/.test(value)) score += 1;
  if (COMMON_PASSWORDS.has(value.toLowerCase())) return 0;
  return Math.min(score, 4);
}

export const httpsUrlSchema = z
  .string()
  .trim()
  .max(2048, 'URL is too long.')
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && Boolean(url.hostname);
    } catch {
      return false;
    }
  }, 'Use a valid https:// URL.');

export const optionalUrlSchema = z.union([z.literal(''), httpsUrlSchema]).optional();

export const hexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex colour such as #8e7dff.');

export const bloomSchema = z.enum(BLOOM_LEVELS);
export const outcomeSchema = z.object({ text: z.string().trim().min(3).max(400), bloom: bloomSchema });
export const standardsSchema = z.array(
  z.object({
    name: z.string().trim().min(2).max(160),
    note: z.string().trim().max(400).optional(),
    url: httpsUrlSchema.optional(),
  }),
);
export const levelSchema = z.enum(LEVELS);
export const roleSchema = z.enum(ROLES);
export const lessonKindSchema = z.enum(LESSON_KINDS);
export const resourceKindSchema = z.enum(RESOURCE_KINDS);
export const questionKindSchema = z.enum(QUESTION_KINDS);
export const difficultySchema = z.enum(DIFFICULTIES);
export const applicationStatusSchema = z.enum(APPLICATION_STATUSES);
export const workTypeSchema = z.enum(WORK_TYPES);

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export function pageOffset(page: number, pageSize: number): number {
  return (page - 1) * pageSize;
}

/**
 * Returns a safe same-site relative path for post-login redirects, or `/dashboard`.
 * Rejects absolute URLs, protocol-relative URLs, backslash tricks (`/\evil.com`),
 * control characters and anything that is not a plain path.
 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || next.length > 500) return '/dashboard';
  if (!next.startsWith('/')) return '/dashboard';
  if (/^\/[/\\]/.test(next)) return '/dashboard';
  if (
    [...next].some((character) => {
      const code = character.charCodeAt(0);
      return code <= 31 || code === 127 || character === '\\';
    })
  )
    return '/dashboard';
  return next;
}
