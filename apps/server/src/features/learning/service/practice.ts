/** @file Endless practice: starting, stopping, publishing, answering and retrying its slots. */

import type {
  ProjectId,
  answerPracticeQuestionInputSchema,
  practiceInputSchema,
  publishPracticeSlotInputSchema,
  retryPracticeQuestionInputSchema,
  startPracticeInputSchema
} from '@study/contracts';
import { atomic, publicationAtomic } from '@study/server';
import type { Transaction } from '@study/server';

import { emitAnswerSubmitted } from '#server/features/learning/service/answer-submitted';
import { LearningStore } from '#server/features/learning/store/index';
import type { PracticeSlotFailure } from '#server/features/learning/store/practice';
import { Materials } from '#server/features/materials/index';
import { Settings } from '#server/features/settings/index';

function requestSlot(
  tx: Transaction,
  slotId: string,
  projectId: ProjectId,
  epoch: string,
  generationAttempt = 0
) {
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
}

export const practice = atomic((tx, { projectId }: typeof practiceInputSchema.Type) =>
  tx.store(LearningStore).practice(projectId)
);

export const practiceSlot = atomic((tx, slotId: string) =>
  tx.store(LearningStore).activePracticeSlot(slotId)
);

export const startPractice = atomic((tx, input: typeof startPracticeInputSchema.Type) => {
  Materials.validateContentInputsInTransaction(tx, input.inputs, input.projectId, true);
  const store = tx.store(LearningStore);
  const ids = store.startPractice(input);
  const result = store.practice(input.projectId);

  for (const id of ids) requestSlot(tx, id, input.projectId, result.epoch!);

  return result;
});

export const stopPractice = atomic((tx, { projectId }: typeof practiceInputSchema.Type) => {
  const store = tx.store(LearningStore);
  const current = store.practiceControl(projectId);

  if (current?.enabled) {
    Materials.closeGenerationScopeInTransaction(tx, { scopeId: current.epoch, projectId });
    store.stopPractice(projectId, current.epoch);
  }

  return store.practice(projectId);
});

export const publishPracticeSlot = publicationAtomic(
  (tx, { slotId, versionId }: typeof publishPracticeSlotInputSchema.Type) =>
    tx
      .store(LearningStore)
      .publishPracticeSlot(slotId, versionId, Settings.quizSettingsInTransaction(tx).feedbackTiming)
);

export const retryPracticeQuestion = atomic(
  (tx, { slotId }: typeof retryPracticeQuestionInputSchema.Type) => {
    const { slot, requested } = tx.store(LearningStore).retryPracticeSlot(slotId);

    if (requested)
      requestSlot(tx, slot.slotId, slot.projectId, slot.epoch, Number(slot.generationAttempt));

    return slot;
  }
);

export const failPracticeSlot = publicationAtomic((tx, input: PracticeSlotFailure) =>
  tx.store(LearningStore).failPracticeSlot(input)
);

export const answerPracticeQuestion = atomic(
  (tx, { slotId, answer }: typeof answerPracticeQuestionInputSchema.Type) => {
    const result = tx.store(LearningStore).answerPracticeSlot(slotId, answer);

    if (result.slotId && answer.type === 'open')
      emitAnswerSubmitted(tx, result.attempt.id, result.questionId, answer.answer);

    if (result.slotId) requestSlot(tx, result.slotId, result.projectId, result.epoch);

    return result.attempt;
  }
);
