/** @file The Workflows service: execution reads and controls, and retirement participants. */

import type { WorkflowEvent } from '@study/contracts';
import type { ExecutionId } from '@study/contracts';
import { StudyError, executionIdSchema } from '@study/contracts';
import {
  asyncOperation,
  defineService,
  isFailure,
  optional,
  WorkflowControl,
  WorkflowRetirementStore
} from '@study/server';
import type { Transaction } from '@study/server';
import { Schema } from 'effect';

import { WorkflowsStore } from '#server/features/workflows/store/index';

import { makeWorkflows } from './executions.ts';
import { attemptTerminal, correlatedExecutions } from './retirement.ts';

export const Workflows = defineService('study/Workflows', makeWorkflows, {
  attemptTerminal,
  correlatedExecutions,
  executionInTransaction: (tx: Transaction, id: ExecutionId) =>
    tx.store(WorkflowsStore).execution(id),
  retireCorrelations: (
    tx: Transaction,
    ids: readonly string[],
    eventTypes: readonly WorkflowEvent['type'][]
  ) => tx.store(WorkflowRetirementStore).fence(ids, eventTypes),
  scrubRetiredCorrelations: (tx: Transaction, ids: readonly string[]) =>
    tx.store(WorkflowRetirementStore).scrub(ids),
  scrubRetiredCorrectionInputs: (tx: Transaction, ids: readonly string[]) =>
    tx.store(WorkflowRetirementStore).scrubCorrectionInputs(ids),
  cancelCorrelatedExecutions: asyncOperation(
    { control: optional(WorkflowControl) },
    async ({ atomic, control }, requestId: string, workflow: string) => {
      const runs = atomic((tx) =>
        correlatedExecutions(tx, requestId).filter(
          (run) => run.workflow === workflow && run.canCancel
        )
      );

      if (!runs.length) return;

      if (!control)
        throw new StudyError('unsupported', 'Native cancellation control is unavailable');

      for (const run of runs) await control.cancel({ id: run.id, mode: 'safe' });
    }
  ),
  interruptRetiredExecutions: asyncOperation(
    { control: optional(WorkflowControl) },
    async ({ control }, ids: readonly string[]) => {
      if (!control) return;

      for (const id of ids) {
        const execution = Schema.decodeUnknownSync(executionIdSchema)(id);

        try {
          await control.cancel({ id: execution, mode: 'unsafe' });
        } catch (error) {
          if (!isFailure(error)) throw error;
        }
      }
    }
  )
});
