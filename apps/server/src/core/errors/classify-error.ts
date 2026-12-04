/** Public failure kinds for database and system exceptions; unknown messages stay private while the cause is retained. */

import { encodeFailure, StudyError } from '@study/contracts';
import type { ErrorKind, Failure } from '@study/contracts';
import { DrizzleQueryError } from '@study/db';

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
  ['ECONNABORTED', 'transient'],
  ['EINVAL', 'invalid_input'],
  ['ERR_INVALID_ARG_TYPE', 'invalid_input'],
  ['ERR_OUT_OF_RANGE', 'invalid_input']
]);

/** Bun SQLite extended result codes; anything else falls back to its primary code. */
const kindBySqliteErrno = new Map<number, ClassifiedKind>([
  [5, 'transient'], // SQLITE_BUSY
  [6, 'transient'], // SQLITE_LOCKED
  [275, 'invalid_input'], // SQLITE_CONSTRAINT_CHECK
  [787, 'not_found'], // SQLITE_CONSTRAINT_FOREIGNKEY
  [1555, 'invalid_input'], // SQLITE_CONSTRAINT_PRIMARYKEY
  [2067, 'invalid_input'] // SQLITE_CONSTRAINT_UNIQUE
]);

export function classifyError(error: unknown): Failure {
  if (error instanceof DrizzleQueryError) return classifyError(error.cause);

  if (error instanceof StudyError) return encodeFailure(error);

  const { code, errno } = (error ?? {}) as { code?: string; errno?: number };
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
    retryAfterMs: classified.retryAfterMs
  });
}

/** The `StudyError` for a typed failure: an instance is kept, a decoded plain `Failure` is rebuilt. */
export function asStudyError(failure: Failure): StudyError {
  if (failure instanceof StudyError) return failure;

  return new StudyError(failure.kind, failure.message, {
    retryAfterMs: failure.retryAfterMs,
    resource: failure.resource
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
