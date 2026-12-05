import { ForbiddenException } from '@nestjs/common';
import { ORPCError } from '@orpc/client';
import { encodeFailure, isFailure } from '@study/contracts';
import type { Failure } from '@study/contracts';

import { classifyError, httpStatusOf } from '../errors/classify-error.ts';

/** The public failure of anything thrown while serving a procedure. */
function failureOf(error: unknown): Failure {
  if (error instanceof ForbiddenException)
    return { kind: 'auth', message: 'This action is not allowed', retryAfterMs: null };

  if (error instanceof ORPCError) {
    if (isFailure(error.data)) return encodeFailure(error.data);

    if (error.code === 'BAD_REQUEST')
      return { kind: 'invalid_input', message: 'Invalid operation input', retryAfterMs: null };

    return classifyError(error.cause);
  }

  return classifyError(error);
}

export function toORPCError(error: unknown): ORPCError<string, Failure> {
  const failure = failureOf(error);

  return new ORPCError(failure.kind, {
    status: httpStatusOf(failure.kind),
    message: failure.message,
    data: failure,
    cause: error
  });
}
