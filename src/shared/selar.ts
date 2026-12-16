/**
 * Selar storefront helpers shared by the API, the web client and tests.
 * Pure functions only so the browser bundle can import this file safely.
 */

export const SELAR_PRODUCT_KINDS = ['course', 'download'] as const;
export type SelarProductKind = (typeof SELAR_PRODUCT_KINDS)[number];

/** Access-code alphabet without look-alike characters (0/O, 1/I/L). */
export const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const ACCESS_CODE_PATTERN = /^[23456789A-HJKMNPQRSTUVWXYZ]{4}(?:-[23456789A-HJKMNPQRSTUVWXYZ]{4}){2}$/;

const FOLD: Record<string, string> = { O: '0', I: '1', L: '1' };

/** Accepts codes typed in any case, with or without dashes, and folds look-alike characters. */
export function normalizeAccessCode(value: string): string {
  const compact = Array.from(value.toUpperCase())
    .map((char) => FOLD[char] ?? char)
    .filter((char) => /[A-Z0-9]/.test(char))
    .join('');
  if (compact.length !== 12) return compact;
  return `${compact.slice(0, 4)}-${compact.slice(4, 8)}-${compact.slice(8)}`;
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ParsedBuyer {
  email: string;
  orderReference: string | null;
}

export interface BuyerCsvParseResult {
  buyers: ParsedBuyer[];
  skipped: number;
  duplicates: number;
}

/** Splits one CSV/TSV line, respecting double-quoted cells. */
export function splitCsvLine(line: string, delimiter = ','): string[] {
  const cells: string[] = [];
  let current = '';
  let quoted = false;
  for (let index = 0; index < line.length; index++) {
    const char = line[index]!;
    if (quoted) {
      if (char === '"' && line[index + 1] === '"') {
        current += '"';
        index++;
      } else if (char === '"') quoted = false;
      else current += char;
    } else if (char === '"') quoted = true;
    else if (char === delimiter) {
      cells.push(current);
      current = '';
    } else current += char;
  }
  cells.push(current);
  return cells.map((cell) => cell.trim());
}

/**
 * Parses a Selar orders export (CSV/TSV) or a plain list of e-mail addresses (one per line, optionally
 * `email, order reference`). Recognises common Selar header names case-insensitively.
 */
export function parseBuyerCsv(text: string): BuyerCsvParseResult {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const buyers: ParsedBuyer[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  let duplicates = 0;
  if (!lines.length) return { buyers, skipped, duplicates };
  const first = lines[0]!;
  const delimiter = first.includes('\t') && !first.includes(',') ? '\t' : ',';
  let emailIndex = 0;
  // Without a header, a second column is treated as the order reference.
  let referenceIndex = 1;
  const header = splitCsvLine(first, delimiter).map((cell) => cell.toLowerCase());
  if (header.some((cell) => /e-?mail|buyer|customer|order|transaction/.test(cell))) {
    emailIndex = header.findIndex((cell) => /e-?mail/.test(cell));
    referenceIndex = header.findIndex((cell) => /order|transaction|reference|invoice/.test(cell));
    if (emailIndex < 0) emailIndex = 0;
    lines.shift();
  }
  for (const line of lines) {
    const cells = splitCsvLine(line, delimiter);
    const email = normalizeEmail(cells[emailIndex] ?? '');
    if (!EMAIL_PATTERN.test(email) || email.length > 254) {
      skipped++;
      continue;
    }
    if (seen.has(email)) {
      duplicates++;
      continue;
    }
    seen.add(email);
    const reference = referenceIndex >= 0 ? (cells[referenceIndex] ?? '').trim() : '';
    buyers.push({ email, orderReference: reference ? reference.slice(0, 120) : null });
  }
  return { buyers, skipped, duplicates };
}

/** Formats an integer amount of kobo (₦1 = 100 kobo) as `₦2,500` or `₦2,500.50`. */
export function formatNaira(kobo: number): string {
  const naira = kobo / 100;
  return `₦${naira.toLocaleString('en-NG', {
    minimumFractionDigits: Number.isInteger(naira) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

/** True when the URL is an https Selar product/store link (selar.co or selar.com). */
export function isSelarUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && /(^|\.)selar\.(co|com)$/.test(url.hostname);
  } catch {
    return false;
  }
}
