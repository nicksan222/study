/** @file Publishes a generated slot with the configured feedback timing. */

import type { publishPracticeSlotInputSchema } from '@study/contracts';
import { publicationTransaction } from '@study/server';
import { Effect } from 'effect';

import { PracticeStore } from '#server/features/learning/store/practice';
import type { Settings } from '#server/features/settings/index';

export function makePublishPracticeSlot(
  settings: Pick<(typeof Settings)['Service'], 'quizSettings'>
) {
  return Effect.fnUntraced(function* (input: typeof publishPracticeSlotInputSchema.Type) {
    const configuration = yield* settings.quizSettings();

    return yield* publicationTransaction((tx) =>
      tx.store(PracticeStore).publish({ ...input, feedbackTiming: configuration.feedbackTiming })
    );
  });
}
