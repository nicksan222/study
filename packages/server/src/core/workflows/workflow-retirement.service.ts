import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { StudyError } from '#api/errors';
import { workflowEventSchema } from '#api/events';
import type { WorkflowEventType } from '#api/events';
import type { Transaction } from '#core/database';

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
  async assertActive(tx: Transaction, owner: AgentRunOwner): Promise<void> {
    const { instanceId, step, attempt } = ownerSchema.parse(owner);
    const state = await this.runs.step(tx, instanceId, step);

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

  /**
   * Retires `eventTypes` of each correlation: delivery and acceptance stop for their events,
   * and the runs they started are fenced. Returns every retired run of the correlations, which
   * the caller terminates after commit with `WorkflowControlService.terminate`.
   */
  async retire(
    tx: Transaction,
    correlationIds: readonly string[],
    eventTypes: readonly WorkflowEventType[]
  ): Promise<string[]> {
    const ids = correlationsSchema.parse(correlationIds);
    const types = eventTypesSchema.parse(eventTypes);

    if (!ids.length) return [];

    for (const id of ids) await this.runs.retire(tx, id, types);

    return this.runs.retiredRuns(tx, ids);
  }

  /**
   * Removes captured content of retired correlations: event payloads, run inputs, outputs,
   * journals and agent output. Terminate the runs `retire` returned and await their results
   * first, so a finishing run cannot write content back.
   */
  async scrub(tx: Transaction, correlationIds: readonly string[]): Promise<void> {
    const ids = correlationsSchema.parse(correlationIds);

    if (ids.length) await this.runs.erase(tx, ids);
  }

  /**
   * Removes the events of `eventTypes` and the runs these started with all they wrote down. It is
   * for a copy of the library, where none of them runs. Retirements stay: they only hold ids.
   */
  async forget(tx: Transaction, eventTypes: readonly WorkflowEventType[]): Promise<void> {
    await this.runs.forget(tx, eventTypesSchema.parse(eventTypes));
  }

  /** Like `scrub`, limited to the learner text carried by correction requests. */
  async scrubCorrectionInputs(tx: Transaction, correlationIds: readonly string[]): Promise<void> {
    const ids = correlationsSchema.parse(correlationIds);

    if (ids.length) await this.runs.erase(tx, ids, ['SourceCorrectionRequested']);
  }
}
