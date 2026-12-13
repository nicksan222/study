/** @file Provides transaction helpers for composing atomic material store operations. */

import { ZodError } from 'zod';

import { DrizzleQueryError } from '#core/database/index';

import * as featureErrors from '../errors.ts';

/** SQLite owns the last word on snapshot integrity; classify by code, never trigger text. */
export async function materialIntegrity<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ZodError)
      throw featureErrors.invalidInput('Invalid material input', { cause: error });

    let cause: unknown = error;

    while (cause instanceof DrizzleQueryError) cause = cause.cause;

    if (
      cause instanceof Error &&
      'errcode' in cause &&
      typeof cause.errcode === 'number' &&
      (cause.errcode & 255) === 19
    )
      throw featureErrors.invalidInput('Material integrity constraint failed', {
        cause: error
      });

    throw error;
  }
}
