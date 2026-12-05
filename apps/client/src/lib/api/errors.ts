import { ORPCError } from '@orpc/client';
import { asStudyError, isFailure, StudyError } from '@study/server/api';

/** Any rejection from a client call as a `StudyError`; transport failures become `transient`. */
export function toStudyError(cause: unknown): StudyError {
  if (cause instanceof StudyError) return cause;

  if (isFailure(cause)) return asStudyError(cause, cause);

  if (cause instanceof ORPCError && isFailure(cause.data)) return asStudyError(cause.data, cause);

  if (cause instanceof DOMException && cause.name === 'AbortError')
    return new StudyError('cancelled', 'Request cancelled', { cause });

  return new StudyError('transient', 'Browser transport failed', { cause });
}
