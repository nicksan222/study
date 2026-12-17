/** @file Reads the workflow runs a material request owns. */

import { Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';

import type { Transaction } from '#core/database/database.service';
import { executionEventCorrelationId, executionEventId } from '#core/database/execution-event-sql';
import { workflow_instances } from '#core/database/index';

import type { CorrelatedRun } from './materials.repository.types.ts';

const correlationOf = executionEventCorrelationId(workflow_instances.input);

const eventIdOf = executionEventId(workflow_instances.input);

const finished = new Set(['completed', 'cancelled']);

@Injectable()
export class MaterialsRepository {
  async correlatedRuns(
    tx: Transaction,
    correlationId: string,
    eventId?: string
  ): Promise<CorrelatedRun[]> {
    return (
      await tx
        .select({
          id: workflow_instances.id,
          workflow: workflow_instances.workflow,
          status: workflow_instances.status,
          cancelRequested: workflow_instances.cancel_requested
        })
        .from(workflow_instances)
        .where(
          and(
            eq(correlationOf, correlationId),
            eventId === undefined ? undefined : eq(eventIdOf, eventId)
          )
        )
        .all()
    ).map((run) => ({ ...run, cancelRequested: Number(run.cancelRequested) !== 0 }));
  }

  /** Whether the runs of one `operationId/attempt` event exist and all completed or were cancelled. */
  async attemptTerminal(tx: Transaction, operationId: string, attempt: number): Promise<boolean> {
    const runs = await this.correlatedRuns(tx, operationId, `${operationId}/${attempt}`);

    return runs.length > 0 && runs.every((run) => finished.has(run.status));
  }
}
