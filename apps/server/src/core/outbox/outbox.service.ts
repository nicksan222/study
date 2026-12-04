import { Injectable } from '@nestjs/common';
import { StudyError } from '@study/contracts';
import type { WorkflowEvent } from '@study/contracts';
import { and, eq, workflowEvents, workflow_retired_correlations } from '@study/db';

import { Clock } from '../clock/clock.service.ts';
import type { Transaction } from '../database/database.service.ts';
import { encodeEvent } from './event-codec.ts';

/**
 * Records workflow events in the caller's transaction. The row commits with the state change that
 * caused it; `OutboxDispatcher` delivers it after commit, and again at startup if delivery was missed.
 */
@Injectable()
export class OutboxService {
  constructor(private readonly clock: Clock) {}

  emit(tx: Transaction, event: WorkflowEvent): void {
    const encoded = encodeEvent(event);

    if (
      tx.orm
        .select({ id: workflow_retired_correlations.correlation_id })
        .from(workflow_retired_correlations)
        .where(
          and(
            eq(workflow_retired_correlations.correlation_id, event.correlationId),
            eq(workflow_retired_correlations.event_type, event.type)
          )
        )
        .get()
    )
      throw new StudyError('cancelled', 'Workflow correlation has been retired');

    tx.transaction(['workflows'], (inner) => {
      inner.orm
        .insert(workflowEvents)
        .values({
          eventId: event.eventId,
          type: event.type,
          causationId: event.causationId,
          correlationId: event.correlationId,
          inputVersion: event.inputVersion,
          depth: event.depth,
          payload: JSON.stringify(encoded),
          createdAt: this.clock.now()
        })
        .run();
    });
  }
}
