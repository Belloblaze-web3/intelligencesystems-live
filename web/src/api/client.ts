import { API_PREFIX } from '@shared/constants';
import type { ApiErrorBody, SessionDto } from '@shared/api';

let csrfToken: string | null = sessionStorage.getItem('isa-csrf');
let unauthorizedHandler: (() => void) | undefined;

export function setCsrfToken(token: string | null) {
  csrfToken = token;
  if (token) sessionStorage.setItem('isa-csrf', token);
  else sessionStorage.removeItem('isa-csrf');
}
export function onUnauthorized(handler: () => void) {
  unauthorizedHandler = handler;
}
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields?: Record<string, string>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}
async function responseError(response: Response): Promise<ApiError> {
  let body: ApiErrorBody | null = null;
  try {
    body = (await response.json()) as ApiErrorBody;
  } catch {
    /* A proxy or network service may return non-JSON. */
  }
  return new ApiError(
    response.status,
    body?.error?.code ?? 'request_failed',
    body?.error?.message ??
      (response.status >= 500
        ? 'The academy is temporarily unavailable. Please try again.'
        : 'The request could not be completed.'),
    body?.error?.fields,
  );
}
export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET' && method !== 'HEAD' && csrfToken) headers['x-csrf-token'] = csrfToken;
  let response: Response;
  try {
    response = await fetch(`${API_PREFIX}${path}`, {
      method,
      credentials: 'include',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(
      0,
      'network_error',
      'Could not reach the academy. Check your connection and try again.',
    );
  }
  if (path === '/auth/session') {
    const session = (await response
      .clone()
      .json()
      .catch(() => null)) as SessionDto | null;
    setCsrfToken(session?.csrfToken ?? null);
  }
  if (!response.ok) {
    const failure = await responseError(response);
    if (response.status === 401) {
      setCsrfToken(null);
      unauthorizedHandler?.();
    }
    throw failure;
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}
export async function downloadApi(path: string, filename: string): Promise<void> {
  const headers: Record<string, string> = { Accept: 'application/json, text/csv, application/octet-stream' };
  if (csrfToken) headers['x-csrf-token'] = csrfToken;
  const response = await fetch(`${API_PREFIX}${path}`, { credentials: 'include', headers });
  if (!response.ok) {
    const failure = await responseError(response);
    if (response.status === 401) {
      setCsrfToken(null);
      unauthorizedHandler?.();
    }
    throw failure;
  }
  const disposition = response.headers.get('content-disposition') ?? '';
  const match = /filename="([^"]+)"/.exec(disposition);
  const name = match?.[1] ?? filename;
  const url = URL.createObjectURL(await response.blob());
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
