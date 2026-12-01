/** @file Owns retirement within this feature. */

import type * as r from '@study/contracts';
import type { PageVersionId } from '@study/contracts';
import { StudyError, executionIdSchema } from '@study/contracts';
import { WorkflowControl } from '@study/server';
import type { Promisified, Transaction, Waiting } from '@study/server';
import { Effect, Option, Schema } from 'effect';

import { PageBodyRetirementStore } from '#server/features/pages/store/body-retirement';
import {
  PageDeletionStore,
  PageHistoryStore,
  PagesStore
} from '#server/features/pages/store/index';
import { Workflows } from '#server/features/workflows/index';

/** Native workflow control when the runtime provides one. */
export const retirementControl = Effect.map(
  Effect.serviceOption(WorkflowControl),
  Option.getOrUndefined
);

/** Canonical retirement and private native retirement share one rollback boundary. */
function retireBodyWorkflows(tx: Transaction, ids: readonly PageVersionId[]) {
  const { ids: correlations } = tx.store(PageBodyRetirementStore).bodyRetirementCorrelation(ids);

  const executions = Workflows.retireCorrelations(tx, correlations, [
    'PageGenerationRequested',
    'PageGenerationFailed'
  ]);

  Workflows.scrubRetiredCorrelations(tx, correlations);

  return executions;
}

/** Await private execution cleanup after the retirement transaction has committed. */
async function finishBodyRetirement(
  control: Promisified<WorkflowControl['Service']> | undefined,
  ids: readonly string[]
) {
  if (!ids.length) return;

  if (!control) throw new StudyError('unsupported', 'Native retirement control is unavailable');

  for (const id of ids)
    await control.cancel({ id: Schema.decodeUnknownSync(executionIdSchema)(id), mode: 'unsafe' });
}

export function pageRetirementOperations(
  waiting: Waiting<{ control: typeof retirementControl }>
) {
  return {
    retireHistory: waiting(async ({ atomic, control }, v: typeof r.retireSchema.Type) => {
      const { executions, result } = atomic((tx) => {
        const preview = tx.store(PageHistoryStore).previewHistory(v);

        return {
          executions: retireBodyWorkflows(tx, preview.versionIds),
          result: tx.store(PagesStore).retireHistory(v)
        };
      });

      await finishBodyRetirement(control, executions);

      return result;
    }),
    delete: waiting(async ({ atomic, control }, v: typeof r.deleteSchema.Type) => {
      const { executions, result } = atomic((tx) => {
        const preview = tx.store(PageDeletionStore).previewDeletion({ id: v.pageId });

        return {
          executions: retireBodyWorkflows(tx, preview.versionIds),
          result: tx.store(PagesStore).delete(v)
        };
      });

      await finishBodyRetirement(control, executions);

      return result;
    })
  };
}
