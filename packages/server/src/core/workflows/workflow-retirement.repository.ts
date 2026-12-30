import { Injectable } from '@nestjs/common';
import { and, eq, inArray, or, sql } from 'drizzle-orm';

import type { WorkflowEventType } from '#api/events';
import { executionEventCorrelationId, executionEventType } from '#core/database';
import type { Transaction } from '#core/database';
import {
  workflowEvents,
  workflow_agent_runs,
  workflow_instances,
  workflow_journal,
  workflowReceipts,
  workflow_retired_correlations,
  workflow_retired_executions
} from '#schema';

import { readRecord, workflowJournalEntrySchema } from './workflow-records.ts';
import type { StepState } from './workflow-retirement.repository.types.ts';

export type { StepState } from './workflow-retirement.repository.types.ts';

const eventTypeOf = executionEventType(workflow_instances.input);

const correlationOf = executionEventCorrelationId(workflow_instances.input);

/** Retired correlations, the runs they fenced and the content they captured. */
@Injectable()
export class WorkflowRetirementRepository {
  async step(tx: Transaction, instanceId: string, step: string): Promise<StepState | undefined> {
    const row = await tx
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
  async retire(
    tx: Transaction,
    correlationId: string,
    eventTypes: readonly WorkflowEventType[]
  ): Promise<void> {
    if (!eventTypes.length) return;

    await tx
      .insert(workflow_retired_correlations)
      .values(eventTypes.map((type) => ({ correlation_id: correlationId, event_type: type })))
      .onConflictDoNothing()
      .run();

    await tx
      .insert(workflow_retired_executions)
      .select(
        tx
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

  async retiredRuns(tx: Transaction, correlationIds: readonly string[]): Promise<string[]> {
    return (
      await tx
        .select({ id: workflow_retired_executions.execution_id })
        .from(workflow_retired_executions)
        .where(inArray(workflow_retired_executions.correlation_id, [...correlationIds]))
        .all()
    ).map((row) => row.id);
  }

  /** Deletes the events of `eventTypes`, the runs they started, scrubbed or not, and all receipts. */
  async forget(tx: Transaction, eventTypes: readonly WorkflowEventType[]): Promise<void> {
    const types = [...eventTypes];
    const events = tx
      .select({ id: workflowEvents.eventId })
      .from(workflowEvents)
      .where(inArray(workflowEvents.type, types));
    const retired = tx
      .select({ id: workflow_retired_correlations.correlation_id })
      .from(workflow_retired_correlations)
      .where(inArray(workflow_retired_correlations.event_type, types));
    const retiredRuns = tx
      .select({ id: workflow_retired_executions.execution_id })
      .from(workflow_retired_executions)
      .where(inArray(workflow_retired_executions.correlation_id, retired));

    await tx
      .delete(workflow_instances)
      .where(or(inArray(eventTypeOf, types), inArray(workflow_instances.id, retiredRuns)))
      .run();
    await tx.delete(workflowReceipts).where(inArray(workflowReceipts.eventId, events)).run();
    await tx.delete(workflowEvents).where(inArray(workflowEvents.type, types)).run();
  }

  /**
   * Deletes the journals and agent output of the correlations' retired runs and blanks their
   * inputs, outputs and errors and the payloads of their retired events, optionally limited to
   * `eventTypes`.
   */
  async erase(
    tx: Transaction,
    correlationIds: readonly string[],
    eventTypes?: readonly WorkflowEventType[]
  ): Promise<void> {
    const runs = (
      await tx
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
    ).map((row) => row.id);

    if (runs.length) {
      await tx
        .delete(workflow_agent_runs)
        .where(inArray(workflow_agent_runs.instance_id, runs))
        .run();
      await tx.delete(workflow_journal).where(inArray(workflow_journal.instance_id, runs)).run();
      await tx
        .update(workflow_instances)
        .set({ input: null, output: null, error: null })
        .where(inArray(workflow_instances.id, runs))
        .run();
    }

    await tx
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
