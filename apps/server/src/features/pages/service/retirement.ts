/** @file Owns retirement within this feature. */

import type * as r from '@study/contracts';
import type { PageVersionId } from '@study/contracts';
import { StudyError, executionIdSchema } from '@study/contracts';
import { WorkflowControl } from '@study/server';
import type { Transaction, Waiting } from '@study/server';
import { Effect, Option, Schema } from 'effect';

import { PageBodyRetirementStore } from '#server/features/pages/store/body-retirement';
import {
  PageDeletionStore,
  PageHistoryStore,
  PagesStore
} from '#server/features/pages/store/index';
import { Workflows } from '#server/features/workflows/index';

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

/** Cancel retired executions through the calling runtime's native control. */
const finishBodyRetirement = Effect.fnUntraced(function* (ids: readonly string[]) {
  if (!ids.length) return;

  const control = yield* Effect.serviceOption(WorkflowControl);

  if (Option.isNone(control))
    return yield* Effect.fail(
      new StudyError('unsupported', 'Native retirement control is unavailable')
    );

  for (const id of ids)
    yield* control.value.cancel({
      id: Schema.decodeUnknownSync(executionIdSchema)(id),
      mode: 'unsafe'
    });
});

/** Execution cleanup that runs after the retirement transaction has committed. */
export const bodyRetirement = Effect.succeed({ finish: finishBodyRetirement });

export function pageRetirementOperations(
  waiting: Waiting<{ retirement: typeof bodyRetirement }>
) {
  return {
    retireHistory: waiting(async ({ atomic, retirement }, v: typeof r.retireSchema.Type) => {
      const { executions, result } = atomic((tx) => {
        const preview = tx.store(PageHistoryStore).previewHistory(v);

        return {
          executions: retireBodyWorkflows(tx, preview.versionIds),
          result: tx.store(PagesStore).retireHistory(v)
        };
      });

      await retirement.finish(executions);

      return result;
    }),
    delete: waiting(async ({ atomic, retirement }, v: typeof r.deleteSchema.Type) => {
      const { executions, result } = atomic((tx) => {
        const preview = tx.store(PageDeletionStore).previewDeletion({ id: v.pageId });

        return {
          executions: retireBodyWorkflows(tx, preview.versionIds),
          result: tx.store(PagesStore).delete(v)
        };
      });

      await retirement.finish(executions);

      return result;
    })
  };
}
