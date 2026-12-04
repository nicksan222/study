import { Injectable } from '@nestjs/common';
import { StudyError } from '@study/contracts';
import type { WorkflowEventType } from '@study/contracts';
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
} from '@study/db';
import { z } from 'zod';

import type { Transaction } from '../database/database.service.ts';
import type { AgentRunOwner } from './agent-progress.service.ts';
import { readRecord, workflowJournalEntrySchema } from './workflow-records.ts';

const unfinished = ['pending', 'running', 'suspended', 'compensating'] as const;

const ownerSchema = z.object({
  instanceId: z.string().min(1),
  step: z.string().min(1),
  attempt: z.int().min(1)
});

const correlationsSchema = z.array(z.string().min(1));

/**
 * Fences workflow output against retired correlations and superseded step attempts. Every method
 * runs in the caller's transaction, so a fence and the write it guards commit together.
 */
@Injectable()
export class WorkflowRetirementService {
  /**
   * Throws `cancelled` unless `owner` is still the live attempt of a running, uncancelled and
   * unretired run. Call it in the transaction that publishes the step's result, so a cancelled,
   * retried or retired attempt cannot commit output.
   */
  assertActive(tx: Transaction, owner: AgentRunOwner): void {
    const { instanceId, step, attempt } = ownerSchema.parse(owner);
    const instance = tx.orm
      .select({
        status: workflow_instances.status,
        cancelRequested: workflow_instances.cancel_requested,
        terminateRequested: workflow_instances.terminate_requested
      })
      .from(workflow_instances)
      .where(eq(workflow_instances.id, instanceId))
      .get();
    const row = tx.orm
      .select({ entry: workflow_journal.entry })
      .from(workflow_journal)
      .where(and(eq(workflow_journal.instance_id, instanceId), eq(workflow_journal.name, step)))
      .get();
    const entry = row ? readRecord(workflowJournalEntrySchema, row.entry) : undefined;

    if (
      instance?.status !== 'running' ||
      Number(instance.cancelRequested) !== 0 ||
      Number(instance.terminateRequested) !== 0 ||
      entry?.status !== 'pending' ||
      entry.attempts !== attempt ||
      entry.wakeAt != null ||
      this.isRetired(tx, instanceId)
    )
      throw new StudyError('cancelled', 'Workflow publication is no longer active');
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

  /**
   * Retires `eventTypes` of each correlation: their events are no longer delivered or accepted,
   * and the runs they started are fenced. Returns every retired run of the correlations, which
   * the caller terminates after commit with `WorkflowControlService.terminate`.
   */
  retire(
    tx: Transaction,
    correlationIds: readonly string[],
    eventTypes: readonly WorkflowEventType[]
  ): string[] {
    const ids = correlationsSchema.parse(correlationIds);

    if (!ids.length) return [];

    for (const id of ids) {
      for (const type of eventTypes)
        tx.orm
          .insert(workflow_retired_correlations)
          .values({ correlation_id: id, event_type: type })
          .onConflictDoNothing()
          .run();

      if (!eventTypes.length) continue;

      for (const run of tx.orm
        .select({ id: workflow_instances.id })
        .from(workflow_instances)
        .where(
          and(
            eq(sql`json_extract(${workflow_instances.input}, '$.event.correlationId')`, id),
            inArray(sql<string>`json_extract(${workflow_instances.input}, '$.event.type')`, [
              ...eventTypes
            ])
          )
        )
        .all())
        tx.orm
          .insert(workflow_retired_executions)
          .values({ execution_id: run.id, correlation_id: id })
          .onConflictDoNothing()
          .run();
    }

    return this.retired(tx, ids);
  }

  /**
   * Removes captured content of retired correlations: event payloads, run inputs, outputs,
   * journals and agent output. Unfinished runs are marked for termination without compensation.
   */
  scrub(tx: Transaction, correlationIds: readonly string[]): void {
    this.erase(tx, correlationsSchema.parse(correlationIds));
  }

  /** Like `scrub`, limited to the learner text carried by correction requests. */
  scrubCorrectionInputs(tx: Transaction, correlationIds: readonly string[]): void {
    this.erase(tx, correlationsSchema.parse(correlationIds), ['SourceCorrectionRequested']);
  }

  private retired(tx: Transaction, ids: readonly string[]): string[] {
    return tx.orm
      .select({ id: workflow_retired_executions.execution_id })
      .from(workflow_retired_executions)
      .where(inArray(workflow_retired_executions.correlation_id, [...ids]))
      .all()
      .map((row) => row.id);
  }

  private erase(
    tx: Transaction,
    ids: readonly string[],
    eventTypes?: readonly WorkflowEventType[]
  ): void {
    if (!ids.length) return;

    const runs = tx.orm
      .select({ id: workflow_retired_executions.execution_id })
      .from(workflow_retired_executions)
      .innerJoin(
        workflow_instances,
        eq(workflow_instances.id, workflow_retired_executions.execution_id)
      )
      .where(
        and(
          inArray(workflow_retired_executions.correlation_id, [...ids]),
          eventTypes === undefined
            ? undefined
            : inArray(sql<string>`json_extract(${workflow_instances.input}, '$.event.type')`, [
                ...eventTypes
              ])
        )
      )
      .all()
      .map((row) => row.id);

    if (runs.length) {
      tx.orm.delete(workflow_agent_runs).where(inArray(workflow_agent_runs.instance_id, runs)).run();
      tx.orm.delete(workflow_journal).where(inArray(workflow_journal.instance_id, runs)).run();
      tx.orm
        .update(workflow_instances)
        .set({ cancel_requested: 1, terminate_requested: 1 })
        .where(and(inArray(workflow_instances.id, runs), inArray(workflow_instances.status, [...unfinished])))
        .run();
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
          inArray(workflowEvents.correlationId, [...ids]),
          eventTypes === undefined ? undefined : inArray(workflowEvents.type, [...eventTypes]),
          sql`EXISTS (SELECT 1 FROM ${workflow_retired_correlations} r WHERE r.correlation_id = ${workflowEvents.correlationId} AND r.event_type = ${workflowEvents.type})`
        )
      )
      .run();
  }
}
