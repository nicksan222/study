/** @file Owns practice within this feature. */

import type {
  ErrorKind,
  answerPracticeQuestionInputSchema,
  practiceInputSchema,
  publishPracticeSlotInputSchema,
  retryPracticeQuestionInputSchema,
  startPracticeInputSchema
} from '@study/contracts';
import { atomic, publicationAtomic } from '@study/server';
import type { Transaction } from '@study/server';
import { CryptoHasher } from 'bun';
import { Option } from 'effect';

import { PracticeStore } from '#server/features/learning/store/practice';
import { PracticeControlStore } from '#server/features/learning/store/practice-controls';
import { PracticeSlotStore } from '#server/features/learning/store/practice-slots';
import { Materials } from '#server/features/materials/index';
import { Settings } from '#server/features/settings/index';

export function learningPracticeOperations() {
  const requestSlot = (
    tx: Transaction,
    slotId: string,
    projectId: typeof practiceInputSchema.Type.projectId,
    epoch: string,
    generationAttempt = 0
  ) => {
    tx.emit({
      type: 'PracticeSlotRequested',
      eventId: crypto.randomUUID(),
      causationId: null,
      correlationId: slotId,
      inputVersion: 1,
      depth: 0,
      slotId,
      projectId,
      epoch,
      generationAttempt
    });
  };

  return {
    practice: atomic((tx, input: typeof practiceInputSchema.Type) =>
      tx.store(PracticeStore).practice(input)
    ),
    practiceSlot: atomic((tx, slotId: string) =>
      Option.getOrNull(tx.store(PracticeSlotStore).findPracticeSlot({ slotId }))
    ),
    startPractice: atomic((tx, input: typeof startPracticeInputSchema.Type) => {
      Materials.validateContentInputsInTransaction(tx, input.inputs, input.projectId, true);
      const ids = tx.store(PracticeStore).start(input);

      const result = tx.store(PracticeStore).practice({ projectId: input.projectId });

      for (const id of ids) requestSlot(tx, id, input.projectId, result.epoch!);

      return result;
    }),
    stopPractice: atomic((tx, input: typeof practiceInputSchema.Type) => {
      const current = tx.store(PracticeControlStore).findPracticeControl(input);

      if (Option.isSome(current) && current.value.enabled) {
        Materials.closeGenerationScopeInTransaction(tx, {
          scopeId: current.value.epoch,
          projectId: input.projectId
        });
        tx.store(PracticeStore).stop({ ...input, epoch: current.value.epoch });
      }

      return tx.store(PracticeStore).practice(input);
    }),
    publishPracticeSlot: publicationAtomic(
      (tx, input: typeof publishPracticeSlotInputSchema.Type) =>
        tx.store(PracticeStore).publish({
          ...input,
          feedbackTiming: Settings.quizSettingsInTransaction(tx).feedbackTiming
        })
    ),
    retryPracticeQuestion: atomic((tx, input: typeof retryPracticeQuestionInputSchema.Type) => {
      const result = tx.store(PracticeStore).retry(input);

      if (result.requested)
        requestSlot(
          tx,
          result.slot.slotId,
          result.slot.projectId,
          result.slot.epoch,
          Number(result.slot.generationAttempt)
        );

      return result.slot;
    }),
    failPracticeSlot: publicationAtomic(
      (
        tx,
        input: {
          slotId: string;
          projectId: typeof practiceInputSchema.Type.projectId;
          generationEventId: string;
          errorKind: ErrorKind;
        }
      ) => tx.store(PracticeStore).fail(input)
    ),
    answerPracticeQuestion: atomic((tx, input: typeof answerPracticeQuestionInputSchema.Type) => {
      const result = tx.store(PracticeStore).answer(input);

      if (result.slotId && input.answer.type === 'open') {
        const eventId = crypto.randomUUID();

        tx.emit({
          type: 'QuizAnswerSubmitted',
          eventId,
          correlationId: eventId,
          causationId: null,
          inputVersion: 1,
          depth: 0,
          attemptId: result.attempt.id,
          questionId: result.questionId,
          answerHash: new CryptoHasher('sha256')
            .update(JSON.stringify([input.answer.answer, eventId]))
            .digest('hex')
        });
      }

      if (result.slotId) requestSlot(tx, result.slotId, result.projectId, result.epoch);

      return result.attempt;
    })
  };
}
