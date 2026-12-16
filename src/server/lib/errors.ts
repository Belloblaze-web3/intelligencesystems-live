import type { FastifyInstance, FastifyReply } from 'fastify';
import { ZodError } from 'zod';
import { fieldErrors } from '../../shared/validation';

export class HttpError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
    public fields?: Record<string, string>,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export const badRequest = (message = 'The request is invalid.', fields?: Record<string, string>) =>
  new HttpError(400, 'bad_request', message, fields);
export const unauthorized = (message = 'Please sign in.') => new HttpError(401, 'unauthorized', message);
export const forbidden = (message = 'You do not have access to this resource.') =>
  new HttpError(403, 'forbidden', message);
export const notFound = (message = 'Not found.') => new HttpError(404, 'not_found', message);
export const conflict = (message = 'That resource already exists.', fields?: Record<string, string>) =>
  new HttpError(409, 'conflict', message, fields);
export const tooMany = (message = 'Too many requests. Please wait and try again.') =>
  new HttpError(429, 'rate_limited', message);
export const serviceUnavailable = (message = 'This service is temporarily unavailable.') =>
  new HttpError(503, 'unavailable', message);

export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  const pg = error as { code?: string; constraint?: string };
  return Boolean(
    pg && typeof pg === 'object' && pg.code === '23505' && (!constraint || pg.constraint === constraint),
  );
}

export function isPgCode(error: unknown, code: string): boolean {
  return Boolean(error && typeof error === 'object' && (error as { code?: string }).code === code);
}

export function sendError(reply: FastifyReply, error: HttpError) {
  reply
    .code(error.statusCode)
    .header('cache-control', 'no-store')
    .send({
      error: { code: error.code, message: error.message, ...(error.fields ? { fields: error.fields } : {}) },
    });
}

/** Fastify error handler: converts zod and HttpError into the shared error envelope. */
export function registerErrorHandler(app: FastifyInstance, options: { notFound?: boolean } = {}) {
  // When the SPA static handler is active it registers its own not-found handler (index.html fallback).
  if (options.notFound !== false) {
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/')) {
        return sendError(reply, notFound('That API route does not exist.'));
      }
      // The SPA owns all other routes; index.html is served by the static handler.
      return reply.code(404).send({ error: { code: 'not_found', message: 'Not found.' } });
    });
  }
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof HttpError) return sendError(reply, error);
    if (error instanceof ZodError)
      return sendError(reply, badRequest('Please correct the highlighted fields.', fieldErrors(error)));
    if (
      (error as { statusCode?: number }).statusCode === 429 ||
      (error as { error?: { code?: string } })?.error?.code === 'rate_limited'
    ) {
      return sendError(reply, tooMany());
    }
    if ((error as { code?: string }).code === '22P02') {
      // Invalid text representation for a uuid/number path parameter.
      return sendError(reply, badRequest('That identifier is not valid.'));
    }
    if ((error as { code?: string }).code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
      return sendError(reply, badRequest('Request body is too large.'));
    }
    if ((error as { statusCode?: number }).statusCode === 400) {
      return sendError(reply, badRequest((error as Error).message || 'The request is invalid.'));
    }
    request.log.error({ err: error, reqId: request.id }, 'Unhandled request error');
    return sendError(reply, new HttpError(500, 'internal_error', 'Something went wrong. Please try again.'));
  });
}
