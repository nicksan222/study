/** Public failure kinds for domain, Nest and system exceptions. Unknown messages stay private. */

import { ForbiddenException, HttpException } from '@nestjs/common';
import { z } from 'zod';

import { encodeFailure, failureReasonSchema, StudyError } from '../../api/errors.ts';
import type { ErrorKind, Failure } from '../../api/errors.ts';

const messages = {
  not_found: 'Requested resource was not found',
  config: 'Required resource is not accessible',
  transient: 'Operation temporarily unavailable',
  invalid_input: 'Invalid operation input',
  internal: 'Operation failed'
} as const;

type ClassifiedKind = keyof typeof messages;

const kindByCode = new Map<string, ClassifiedKind>([
  ['ENOENT', 'not_found'],
  ['EACCES', 'config'],
  ['EPERM', 'config'],
  ['ETIMEDOUT', 'transient'],
  ['EINTR', 'transient'],
  ['ECONNRESET', 'transient'],
  ['ECONNREFUSED', 'transient'],
  ['EPIPE', 'transient'],
  ['ECONNABORTED', 'transient'],
  ['EINVAL', 'invalid_input'],
  ['ERR_INVALID_ARG_TYPE', 'invalid_input'],
  ['ERR_OUT_OF_RANGE', 'invalid_input']
]);

const kindByStatus: Partial<Record<number, ErrorKind>> = {
  400: 'invalid_input',
  401: 'auth',
  403: 'auth',
  404: 'not_found',
  409: 'invalid_input',
  429: 'rate_limited',
  503: 'transient'
};

/** Bun SQLite extended result codes; anything else falls back to its primary code. */
const kindBySqliteErrno = new Map<number, ClassifiedKind>([
  [5, 'transient'], // SQLITE_BUSY
  [6, 'transient'], // SQLITE_LOCKED
  [275, 'invalid_input'], // SQLITE_CONSTRAINT_CHECK
  [787, 'not_found'], // SQLITE_CONSTRAINT_FOREIGNKEY
  [1555, 'invalid_input'], // SQLITE_CONSTRAINT_PRIMARYKEY
  [2067, 'invalid_input'] // SQLITE_CONSTRAINT_UNIQUE
]);

const systemFailureSchema = z.object({
  code: z.string().optional().catch(undefined),
  errno: z.number().int().optional().catch(undefined),
  cause: z.unknown().optional()
});

/** A driver error can also arrive as the cause of a query wrapper. */
function systemFailure(error: unknown): { code?: string; errno?: number } {
  const failure = systemFailureSchema.safeParse(error).data;

  if (!failure || failure.code !== undefined) return failure ?? {};

  const cause = systemFailureSchema.safeParse(failure.cause).data;

  return cause?.code?.startsWith('SQLITE_') ? cause : failure;
}

const nestReasonSchema = z.object({ error: failureReasonSchema });

/** A built-in Nest exception whose description contains a public feature reason. */
export function featureHttpFailure(
  error: unknown
): { failure: Failure; status: number } | undefined {
  if (!(error instanceof HttpException)) return undefined;

  const status = error.getStatus();
  const parsed = nestReasonSchema.safeParse(error.getResponse());

  if (status < 400 || status >= 600 || !parsed.success) return undefined;

  const kind = kindByStatus[status] ?? 'internal';
  const message = status < 500 ? error.message : serverFailureMessage(kind);

  return { failure: { kind, reason: parsed.data.error, message, retryAfterMs: null }, status };
}

function serverFailureMessage(kind: ErrorKind): string {
  return kind === 'transient' ? messages.transient : messages.internal;
}

function classifyHttpException(error: HttpException): Failure {
  const declared = featureHttpFailure(error);

  if (declared) return declared.failure;

  if (error instanceof ForbiddenException)
    return { kind: 'auth', message: 'This action is not allowed', retryAfterMs: null };

  const status = error.getStatus();
  const kind = kindByStatus[status] ?? 'internal';
  const message = status < 500 ? error.message : serverFailureMessage(kind);

  return { kind, message, retryAfterMs: null };
}

export function classifyError(error: unknown): Failure {
  if (error instanceof StudyError) return encodeFailure(error);

  if (error instanceof HttpException) return classifyHttpException(error);

  const { code, errno } = systemFailure(error);
  const kind =
    (code?.startsWith('SQLITE_') && errno !== undefined
      ? (kindBySqliteErrno.get(errno) ?? kindBySqliteErrno.get(errno & 0xff))
      : kindByCode.get(code ?? '')) ?? 'internal';

  return { kind, message: messages[kind], retryAfterMs: null };
}

/** Preserve domain failures and normalize unknown exceptions at synchronous boundaries. */
export function normalizeError(error: unknown): StudyError {
  if (error instanceof StudyError) return error;

  const classified = classifyError(error);

  return new StudyError(classified.kind, classified.message, {
    cause: error,
    retryAfterMs: classified.retryAfterMs,
    resource: classified.resource,
    reason: classified.reason
  });
}

/** The `StudyError` for a typed failure: an instance is kept, a decoded plain `Failure` is rebuilt. */
export function asStudyError(failure: Failure): StudyError {
  if (failure instanceof StudyError) return failure;

  return new StudyError(failure.kind, failure.message, {
    retryAfterMs: failure.retryAfterMs,
    resource: failure.resource,
    reason: failure.reason
  });
}

/** A `catch` handler that keeps a thrown `StudyError` and wraps any other cause as `kind`. */
export function orStudyError(kind: ErrorKind, message: string) {
  return (cause: unknown): StudyError =>
    cause instanceof StudyError ? cause : new StudyError(kind, message, { cause });
}

const statusByKind: Partial<Record<ErrorKind, number>> = {
  auth: 401,
  invalid_input: 400,
  not_found: 404,
  rate_limited: 429,
  transient: 503
};

export function httpStatusOf(kind: ErrorKind): number {
  return statusByKind[kind] ?? 500;
}
