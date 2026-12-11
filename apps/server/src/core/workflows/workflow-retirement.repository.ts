import { Injectable } from '@nestjs/common';

import type { WorkflowEventType } from '../../api/events.ts';
import type { Transaction } from '../database/database.service.ts';
import {
  executionEventCorrelationId,
  executionEventType
} from '../database/execution-event-sql.ts';
import {
  and,
  eq,
  inArray,
  sql,
  workflowEvents,
  workflow_agent_runs,
  workflow_instances,
  workflow_journal,
  workflow_retired_correlations,
  workflow_retired_executions
} from '../database/index.ts';
import { readRecord, workflowJournalEntrySchema } from './workflow-records.ts';
import type { StepState } from './workflow-retirement.repository.types.ts';

export type { StepState } from './workflow-retirement.repository.types.ts';

const eventTypeOf = executionEventType(workflow_instances.input);

const correlationOf = executionEventCorrelationId(workflow_instances.input);

/** Retired correlations, the runs they fenced and the content they captured. */
@Injectable()
export class WorkflowRetirementRepository {
  step(tx: Transaction, instanceId: string, step: string): StepState | undefined {
    const row = tx.orm
      .select({
        status: workflow_instances.status,
        cancelRequested: workflow_instances.cancel_requested,
        terminateRequested: workflow_instances.terminate_requested,
        entry: workflow_journal.entry,
        retiredExecutionId: workflow_retired_executions.execution_id
      })
      .from(workflow_instances)
      .leftJoin(
        workflow_journal,
        and(
          eq(workflow_journal.instance_id, workflow_instances.id),
          eq(workflow_journal.name, step)
        )
      )
      .leftJoin(
        workflow_retired_executions,
        eq(workflow_retired_executions.execution_id, workflow_instances.id)
      )
      .where(eq(workflow_instances.id, instanceId))
      .get();

    if (!row) return undefined;

    return {
      status: row.status,
      cancelRequested: Number(row.cancelRequested) !== 0,
      terminateRequested: Number(row.terminateRequested) !== 0,
      retired: row.retiredExecutionId !== null,
      entry: row.entry === null ? undefined : readRecord(workflowJournalEntrySchema, row.entry)
    };
  }

  /** Records the retirement and fences each run started by one of the retired event types. */
  retire(tx: Transaction, correlationId: string, eventTypes: readonly WorkflowEventType[]): void {
    if (!eventTypes.length) return;

    tx.orm
      .insert(workflow_retired_correlations)
      .values(eventTypes.map((type) => ({ correlation_id: correlationId, event_type: type })))
      .onConflictDoNothing()
      .run();

    tx.orm
      .insert(workflow_retired_executions)
      .select(
        tx.orm
          .select({
            execution_id: workflow_instances.id,
            correlation_id: sql<string>`${correlationId}`.as('correlation_id')
          })
          .from(workflow_instances)
          .where(and(eq(correlationOf, correlationId), inArray(eventTypeOf, [...eventTypes])))
      )
      .onConflictDoNothing()
      .run();
  }

  retiredRuns(tx: Transaction, correlationIds: readonly string[]): string[] {
    return tx.orm
      .select({ id: workflow_retired_executions.execution_id })
      .from(workflow_retired_executions)
      .where(inArray(workflow_retired_executions.correlation_id, [...correlationIds]))
      .all()
      .map((row) => row.id);
  }

  /**
   * Deletes the journals and agent output of the correlations' retired runs and blanks their
   * inputs, outputs and errors and the payloads of their retired events, optionally limited to
   * `eventTypes`.
   */
  erase(
    tx: Transaction,
    correlationIds: readonly string[],
    eventTypes?: readonly WorkflowEventType[]
  ): void {
    const runs = tx.orm
      .select({ id: workflow_retired_executions.execution_id })
      .from(workflow_retired_executions)
      .innerJoin(
        workflow_instances,
        eq(workflow_instances.id, workflow_retired_executions.execution_id)
      )
      .where(
        and(
          inArray(workflow_retired_executions.correlation_id, [...correlationIds]),
          eventTypes === undefined ? undefined : inArray(eventTypeOf, [...eventTypes])
        )
      )
      .all()
      .map((row) => row.id);

    if (runs.length) {
      tx.orm
        .delete(workflow_agent_runs)
        .where(inArray(workflow_agent_runs.instance_id, runs))
        .run();
      tx.orm.delete(workflow_journal).where(inArray(workflow_journal.instance_id, runs)).run();
      tx.orm
        .update(workflow_instances)
        .set({ input: null, output: null, error: null })
        .where(inArray(workflow_instances.id, runs))
        .run();
    }

    tx.orm
      .update(workflowEvents)
      .set({ payload: '{}' })
      .where(
        and(
          inArray(workflowEvents.correlationId, [...correlationIds]),
          eventTypes === undefined ? undefined : inArray(workflowEvents.type, [...eventTypes]),
          sql`EXISTS (SELECT 1 FROM ${workflow_retired_correlations} r WHERE r.correlation_id = ${workflowEvents.correlationId} AND r.event_type = ${workflowEvents.type})`
        )
      )
      .run();
  }
}
