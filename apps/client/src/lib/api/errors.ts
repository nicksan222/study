import { asStudyError, isFailure, StudyError } from '@study/server/api';

/** Any rejection from a client call as a `StudyError`; transport failures become `transient`. */
export function toStudyError(cause: unknown): StudyError {
  if (isFailure(cause)) return asStudyError(cause, cause);

  return new StudyError('transient', 'Browser transport failed', { cause });
}
