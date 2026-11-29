/** @file Retries a page transform from its retained generation inputs. */

import { transaction } from '@study/server';

import { transformInTransaction, retryTransformInTransaction } from '#server/features/pages/index';

import { readCapturedContext } from './context.ts';

export function retryPageTransform(value: { requestId: string; retryId: string }) {
  return transaction((tx) => {
    const request = transformInTransaction(tx, value);

    if (request.resultVersionId === null) readCapturedContext(tx, request.contextRequestId);

    return retryTransformInTransaction(tx, value);
  });
}
