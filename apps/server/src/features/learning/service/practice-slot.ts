/** @file Reads a workflow-owned practice slot. */

import type { useStore } from '@study/server';
import { Effect, Option } from 'effect';

import type { PracticeSlotStore } from '#server/features/learning/store/practice-slots';

export function makePracticeSlot(
  readPracticeSlotStore: Effect.Success<ReturnType<typeof useStore<typeof PracticeSlotStore>>>
) {
  return (slotId: string) =>
    readPracticeSlotStore.findPracticeSlot({ slotId }).pipe(Effect.map(Option.getOrNull));
}
