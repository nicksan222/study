import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { StudyError } from '../../api/errors.ts';
import { workflowEventSchema } from '../../api/events.ts';
import type { WorkflowEventType } from '../../api/events.ts';
import type { Transaction } from '../database/database.service.ts';
import type { AgentRunOwner } from './agent-progress.service.ts';
import { WorkflowRetirementRepository } from './workflow-retirement.repository.ts';

const ownerSchema = z.object({
  instanceId: z.string().min(1),
  step: z.string().min(1),
  attempt: z.int().min(1)
});

const correlationsSchema = z.array(z.string().min(1));

const eventTypesSchema = z.array(
  z.enum(
    workflowEventSchema.options.map((option) => option.shape.type.value) as [
      WorkflowEventType,
      ...WorkflowEventType[]
    ]
  )
);

/**
 * Fences workflow output against retired correlations and superseded step attempts. Every method
 * runs in the caller's transaction, so a fence and the write it guards commit together.
 */
@Injectable()
export class WorkflowRetirementService {
  constructor(private readonly runs: WorkflowRetirementRepository) {}

  /**
   * Throws `cancelled` unless `owner` is still the live attempt of a running, uncancelled and
   * unretired run. Call it in the transaction that publishes the step's result, so a cancelled,
   * retried or retired attempt cannot commit output.
   */
  assertActive(tx: Transaction, owner: AgentRunOwner): void {
    const { instanceId, step, attempt } = ownerSchema.parse(owner);
    const state = this.runs.step(tx, instanceId, step);

    if (
      state?.status !== 'running' ||
      state.cancelRequested ||
      state.terminateRequested ||
      state.retired ||
      state.entry?.status !== 'pending' ||
      state.entry.attempts !== attempt ||
      state.entry.wakeAt != null
    )
      throw new StudyError('cancelled', 'Workflow publication attempt is inactive');
  }

  isRetired(tx: Transaction, instanceId: string): boolean {
    return this.runs.isRetired(tx, instanceId);
  }

  /**
   * Retires `eventTypes` of each correlation: delivery and acceptance stop for their events,
   * and the runs they started are fenced. Returns every retired run of the correlations, which
   * the caller terminates after commit with `WorkflowControlService.terminate`.
   */
  retire(
    tx: Transaction,
    correlationIds: readonly string[],
    eventTypes: readonly WorkflowEventType[]
  ): string[] {
    const ids = correlationsSchema.parse(correlationIds);
    const types = eventTypesSchema.parse(eventTypes);

    if (!ids.length) return [];

    for (const id of ids) this.runs.retire(tx, id, types);

    return this.runs.retiredRuns(tx, ids);
  }

  /**
   * Removes captured content of retired correlations: event payloads, run inputs, outputs,
   * journals and agent output. Terminate the runs `retire` returned and await their results
   * first, so a finishing run cannot write content back.
   */
  scrub(tx: Transaction, correlationIds: readonly string[]): void {
    const ids = correlationsSchema.parse(correlationIds);

    if (ids.length) this.runs.erase(tx, ids);
  }

  /** Like `scrub`, limited to the learner text carried by correction requests. */
  scrubCorrectionInputs(tx: Transaction, correlationIds: readonly string[]): void {
    const ids = correlationsSchema.parse(correlationIds);

    if (ids.length) this.runs.erase(tx, ids, ['SourceCorrectionRequested']);
  }
}
