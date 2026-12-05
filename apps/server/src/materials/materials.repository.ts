/** @file Reads the workflow runs a material request owns. */

import { Injectable } from '@nestjs/common';

import type { Transaction } from '../core/database/database.service.ts';
import { and, eq, sql, workflow_instances } from '../core/database/index.ts';

/** One workflow run started by an event of a correlation. */
export interface CorrelatedRun {
  readonly id: string;
  readonly workflow: string;
  readonly status: string;
  readonly cancelRequested: boolean;
}

const correlationOf = sql<string>`json_extract(${workflow_instances.input}, '$.event.correlationId')`;

const eventIdOf = sql<string>`json_extract(${workflow_instances.input}, '$.event.eventId')`;

const finished = new Set(['completed', 'cancelled']);

@Injectable()
export class MaterialsRepository {
  correlatedRuns(tx: Transaction, correlationId: string, eventId?: string): CorrelatedRun[] {
    return tx.orm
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
      .map((run) => ({ ...run, cancelRequested: Number(run.cancelRequested) !== 0 }));
  }

  /** Whether the runs of one `operationId/attempt` event exist and all completed or were cancelled. */
  attemptTerminal(tx: Transaction, operationId: string, attempt: number): boolean {
    const runs = this.correlatedRuns(tx, operationId, `${operationId}/${attempt}`);

    return runs.length > 0 && runs.every((run) => finished.has(run.status));
  }
}
