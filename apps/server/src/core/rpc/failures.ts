import { ORPCError } from '@orpc/client';

import { encodeFailure, isFailure } from '../../api/errors.ts';
import type { Failure } from '../../api/errors.ts';
import { classifyError, featureHttpFailure, httpStatusOf } from '../errors/classify-error.ts';

/** The public failure of anything thrown while serving a procedure. */
export function failureOf(error: unknown): Failure {
  if (error instanceof ORPCError) {
    if (isFailure(error.data)) return encodeFailure(error.data);

    if (error.code === 'BAD_REQUEST')
      return { kind: 'invalid_input', message: 'Invalid operation input', retryAfterMs: null };

    return classifyError(error.cause);
  }

  return classifyError(error);
}

export function throwRpcFailure(error: unknown): never {
  const declared = featureHttpFailure(error instanceof ORPCError ? error.cause : error);
  const failure = declared?.failure ?? failureOf(error);

  throw new ORPCError(failure.kind, {
    status: declared?.status ?? httpStatusOf(failure.kind),
    message: failure.message,
    data: failure,
    cause: error
  });
}
