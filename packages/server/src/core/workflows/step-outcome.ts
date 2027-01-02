import { StepFailedError } from '@nestjs/workflows';

import { errorKindSchema, isRetryable, StudyError } from '#api/errors';
import type { ErrorKind } from '#api/errors';

/** A journaled step outcome: a domain failure is recorded once instead of being retried. */
export type StepOutcome<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly kind: ErrorKind; readonly message: string };

/** Kinds that report note content that is gone or superseded rather than a failed attempt. */
const unavailableKinds: readonly ErrorKind[] = ['invalid_input', 'not_found', 'cancelled'];

/**
 * Runs `work`, returning a non-retryable `StudyError` as a failed outcome; anything else retries.
 * The journal keeps only an error's kind, so Study's own full AI queue is thrown as a transient
 * failure that cannot be read as the provider's limit.
 */
export async function outcome<T>(
  work: () => T | Promise<T>,
  signal?: AbortSignal
): Promise<StepOutcome<T>> {
  try {
    const value = await work();

    signal?.throwIfAborted();

    return { ok: true, value };
  } catch (error) {
    signal?.throwIfAborted();

    if (!(error instanceof StudyError)) throw error;

    if (error.resource === 'ai_capacity')
      throw new StudyError('transient', error.message, { cause: error });

    if (isRetryable(error.kind)) throw error;

    return { ok: false, kind: errorKindSchema.parse(error.kind), message: error.message };
  }
}

/** A step whose retries ran out, as a failed outcome. A provider's limit keeps its own kind. */
export function exhausted(error: unknown): StepOutcome<never> {
  if (!(error instanceof StepFailedError)) throw error;

  const kind = error.cause?.name === 'rate_limited' ? 'rate_limited' : 'transient';

  return { ok: false, kind, message: error.cause.message };
}

/** The value of a successful outcome; a failed one fails the run with its kind. */
export function settled<T>(result: StepOutcome<T>): T {
  if (result.ok) return result.value;

  throw new StudyError(result.kind, result.message);
}

/** Whether a failed outcome only reports that the note content it worked on is gone. */
export function unavailable(result: StepOutcome<unknown>): boolean {
  return !result.ok && unavailableKinds.includes(result.kind);
}
