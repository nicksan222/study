/** @file Requests a correction against the current source block. */

import type { correctBlockInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { SourceStore } from '#server/features/sources/store/index';

export function correctBlock(input: typeof correctBlockInputSchema.Type) {
  return transaction((tx) => {
    const requestId = crypto.randomUUID();

    const result = tx.store(SourceStore).requestCorrection({ ...input, requestId });

    tx.emit({
      type: 'SourceCorrectionRequested',
      eventId: crypto.randomUUID(),
      causationId: null,
      correlationId: requestId,
      inputVersion: result.revision,
      depth: 0,
      sourceId: input.id,
      requestId,
      documentId: input.documentId,
      ordinal: input.ordinal,
      before: input.before,
      after: input.after
    });

    return result;
  });
}
