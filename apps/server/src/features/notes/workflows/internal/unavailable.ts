/** @file Treats superseded note content as a completed no-op while retaining retryable generation failures. */

import { isFailure } from '@study/server';

/** Whether `error` reports note content that is gone or superseded rather than a failed attempt. */
export const isUnavailableNoteContent = (error: unknown) =>
  isFailure(error) && ['invalid_input', 'not_found', 'cancelled'].includes(error.kind);
