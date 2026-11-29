/** @file Publishes a generated page transform under an activity guard. */

import type { transformPublicationSchema } from '@study/contracts';
import { publicationTransaction } from '@study/server';

import {
  transformInTransaction,
  publishTransformInTransaction
} from '#server/features/pages/index';

import { readCapturedContext } from './context.ts';

export function publishPageTransform(value: typeof transformPublicationSchema.Type) {
  return publicationTransaction((tx) => {
    const request = transformInTransaction(tx, value);
    const context =
      request.resultVersionId === null
        ? readCapturedContext(tx, request.contextRequestId)
        : undefined;

    return publishTransformInTransaction(tx, context, value);
  });
}
