/** @file Requests processing for the expected source revision. */

import type { SourceId } from '@study/contracts';
import { transaction } from '@study/server';

import { SourceStore } from '#server/features/sources/store/index';

import { requested } from './processing-events.ts';

export function requestSourceProcessing(input: { id: SourceId; expectedRevision: number }) {
  return transaction((tx) => {
    const requestId = crypto.randomUUID();

    const result = tx.store(SourceStore).requestSourceProcessing({ ...input, requestId });

    requested(tx, input.id, result.revision, requestId);

    return result;
  });
}
