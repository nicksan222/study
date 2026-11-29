/** @file Emits the durable event shared by transform creation and retry. */

import type * as t from '@study/contracts';
import type { Transaction } from '@study/server';

export function emitRequested(tx: Transaction, request: typeof t.transformSnapshotSchema.Type) {
  tx.emit({
    type: 'PageGenerationRequested',
    eventId: request.eventId,
    causationId: null,
    correlationId: request.id,
    inputVersion: 1,
    depth: 0,
    requestId: request.id
  });
}
