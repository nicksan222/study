/** @file Closes the active generation scope before stopping practice. */

import type { practiceInputSchema } from '@study/contracts';
import { transaction } from '@study/server';
import type { useStore } from '@study/server';
import { Effect, Option } from 'effect';

import { PracticeStore } from '#server/features/learning/store/practice';
import type { PracticeControlStore } from '#server/features/learning/store/practice-controls';
import type { Materials } from '#server/features/materials/index';

export function makeStopPractice(
  readPracticeControlStore: Effect.Success<
    ReturnType<typeof useStore<typeof PracticeControlStore>>
  >,
  readPracticeStore: Effect.Success<ReturnType<typeof useStore<typeof PracticeStore>>>,
  materials: Pick<(typeof Materials)['Service'], 'closeGenerationScope'>
) {
  return Effect.fnUntraced(function* (input: typeof practiceInputSchema.Type) {
    const current = yield* readPracticeControlStore.findPracticeControl(input);

    if (Option.isSome(current) && current.value.enabled) {
      yield* materials.closeGenerationScope({
        scopeId: current.value.epoch,
        projectId: input.projectId
      });
      yield* transaction((tx) =>
        tx.store(PracticeStore).stop({ ...input, epoch: current.value.epoch })
      );
    }

    return yield* readPracticeStore.practice(input);
  });
}
