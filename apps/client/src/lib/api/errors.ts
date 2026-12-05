import { isFailure, StudyError } from '@study/server/api';

/** Any rejection from a client call as a `StudyError`; transport failures become `transient`. */
export function toStudyError(cause: unknown): StudyError {
  if (cause instanceof StudyError) return cause;

  if (isFailure(cause))
    return new StudyError(cause.kind, cause.message, {
      cause,
      retryAfterMs: cause.retryAfterMs,
      reason: cause.reason,
      ...(cause.resource ? { resource: cause.resource } : {})
    });

  return new StudyError('transient', 'Browser transport failed', { cause });
}
