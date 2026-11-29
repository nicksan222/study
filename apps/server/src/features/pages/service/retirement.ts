/** @file Fences workflows and interrupts their work after retiring their bodies. */

import type { PageVersionId } from '@study/contracts';
import { StudyError, executionIdSchema } from '@study/contracts';
import { WorkflowControl } from '@study/server';
import type { Transaction } from '@study/server';
import { Effect, Option, Schema } from 'effect';

import { PageBodyRetirementStore } from '#server/features/pages/store/body-retirement';
import { retireCorrelations, scrubRetiredCorrelations } from '#server/features/workflows/index';

/** Canonical retirement and private native retirement share one rollback boundary. */
export function retireBodyWorkflows(tx: Transaction, ids: readonly PageVersionId[]) {
  const { ids: correlations } = tx.store(PageBodyRetirementStore).bodyRetirementCorrelation(ids);

  const executions = retireCorrelations(tx, correlations, [
    'PageGenerationRequested',
    'PageGenerationFailed'
  ]);

  scrubRetiredCorrelations(tx, correlations);

  return executions;
}

/** Await private execution cleanup after the retirement transaction has committed. */
export function afterBodyRetirement<A, E, R>(
  effect: Effect.Effect<{ readonly executions: readonly string[]; readonly result: A }, E, R>
) {
  return effect.pipe(
    Effect.tap(({ executions }) => finishBodyRetirement(executions)),
    Effect.map(({ result }) => result)
  );
}

function finishBodyRetirement(ids: readonly string[]) {
  return Effect.gen(function* () {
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
}
