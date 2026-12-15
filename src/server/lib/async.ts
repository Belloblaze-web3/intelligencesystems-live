import { setTimeout as sleep } from 'node:timers/promises';

export { sleep };

/** Runs an async function with bounded retries and exponential backoff (used for DB startup and outbox). */
export async function withRetry<T>(
  fn: () => Promise<T>,
  options: { attempts?: number; baseMs?: number; onError?: (error: unknown, attempt: number) => void } = {},
): Promise<T> {
  const attempts = options.attempts ?? 5;
  const baseMs = options.baseMs ?? 500;
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      options.onError?.(error, attempt);
      if (attempt < attempts) await sleep(Math.min(baseMs * 2 ** (attempt - 1), 8000));
    }
  }
  throw lastError;
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let index = 0; index < items.length; index += size) out.push(items.slice(index, index + size));
  return out;
}
