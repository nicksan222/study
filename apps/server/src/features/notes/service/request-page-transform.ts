/** @file Requests a page transform from a captured note context. */

import type { transformRequestSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { requestTransformInTransaction } from '#server/features/pages/index';

import { readCapturedContext } from './context.ts';

export function requestPageTransform(value: typeof transformRequestSchema.Type) {
  return transaction((tx) =>
    requestTransformInTransaction(tx, readCapturedContext(tx, value.contextRequestId), value)
  );
}
