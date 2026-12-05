import { Injectable } from '@nestjs/common';
import type { WorkflowJournalEntry } from '@nestjs/workflows';
import type { WorkflowEventType } from '@study/contracts';

import type { Transaction } from '../database/database.service.ts';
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

/** What the publication fence reads about one step of one run. */
export interface StepState {
  readonly status: string;
  readonly cancelRequested: boolean;
  readonly terminateRequested: boolean;
  readonly retired: boolean;
  readonly entry: WorkflowJournalEntry | undefined;
}

const eventTypeOf = sql<string>`json_extract(${workflow_instances.input}, '$.event.type')`;

const correlationOf = sql<string>`json_extract(${workflow_instances.input}, '$.event.correlationId')`;

/** Retired correlations, the runs they fenced and the content they captured. */
@Injectable()
export class WorkflowRetirementRepository {
  step(tx: Transaction, instanceId: string, step: string): StepState | undefined {
    const instance = tx.orm
      .select({
        status: workflow_instances.status,
        cancelRequested: workflow_instances.cancel_requested,
        terminateRequested: workflow_instances.terminate_requested
      })
      .from(workflow_instances)
      .where(eq(workflow_instances.id, instanceId))
      .get();

    if (!instance) return undefined;

    const row = tx.orm
      .select({ entry: workflow_journal.entry })
      .from(workflow_journal)
      .where(and(eq(workflow_journal.instance_id, instanceId), eq(workflow_journal.name, step)))
      .get();

    return {
      status: instance.status,
      cancelRequested: Number(instance.cancelRequested) !== 0,
      terminateRequested: Number(instance.terminateRequested) !== 0,
      retired: this.isRetired(tx, instanceId),
      entry: row ? readRecord(workflowJournalEntrySchema, row.entry) : undefined
    };
  }

  isRetired(tx: Transaction, instanceId: string): boolean {
    return (
      tx.orm
        .select({ id: workflow_retired_executions.execution_id })
        .from(workflow_retired_executions)
        .where(eq(workflow_retired_executions.execution_id, instanceId))
        .get() !== undefined
    );
  }

  /** Records the retirement and fences each run started by one of the retired event types. */
  retire(tx: Transaction, correlationId: string, eventTypes: readonly WorkflowEventType[]): void {
    if (!eventTypes.length) return;

    tx.orm
      .insert(workflow_retired_correlations)
      .values(eventTypes.map((type) => ({ correlation_id: correlationId, event_type: type })))
      .onConflictDoNothing()
      .run();

    const runs = tx.orm
      .select({ id: workflow_instances.id })
      .from(workflow_instances)
      .where(and(eq(correlationOf, correlationId), inArray(eventTypeOf, [...eventTypes])))
      .all();

    if (runs.length)
      tx.orm
        .insert(workflow_retired_executions)
        .values(runs.map((run) => ({ execution_id: run.id, correlation_id: correlationId })))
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
