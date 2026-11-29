/** @file Composes learning application operations behind the feature boundary. */

import { defineService, useStore } from '@study/server';

import {
  AttemptStore,
  CardStore,
  GradingSnapshotStore,
  ReviewStore
} from '#server/features/learning/store/index';
import { PracticeStore } from '#server/features/learning/store/practice';
import { PracticeControlStore } from '#server/features/learning/store/practice-controls';
import { PracticeSlotStore } from '#server/features/learning/store/practice-slots';
import { Materials } from '#server/features/materials/index';
import { Settings } from '#server/features/settings/index';

import { answerPracticeQuestion } from './answer-practice-question.ts';
import { answerQuestion } from './answer-question.ts';
import { makeAttempts } from './attempts.ts';
import { makeDueCards } from './due-cards.ts';
import { failPracticeSlot } from './fail-practice-slot.ts';
import { finishQuiz } from './finish-quiz.ts';
import { gradeResponse } from './grade-response.ts';
import { makePracticeSlot } from './practice-slot.ts';
import { publishGrade } from './publish-grade.ts';
import { makePublishPracticeSlot } from './publish-practice-slot.ts';
import { retryPracticeQuestion } from './retry-practice-question.ts';
import { reviewCard } from './review-card.ts';
import { makeReviewHistory } from './review-history.ts';
import { startPractice } from './start-practice.ts';
import { startQuiz } from './start-quiz.ts';
import { makeStopPractice } from './stop-practice.ts';

export const Learning = defineService('study/Learning', function* () {
  const practice = yield* useStore(PracticeStore);
  const slots = yield* useStore(PracticeSlotStore);
  const controls = yield* useStore(PracticeControlStore);
  const materials = yield* Materials;
  const settings = yield* Settings;
  const grading = yield* useStore(GradingSnapshotStore);
  const attempts = yield* useStore(AttemptStore);
  const cards = yield* useStore(CardStore);
  const reviews = yield* useStore(ReviewStore);

  return {
    practice: practice.practice,
    practiceSlot: makePracticeSlot(slots),
    startPractice,
    stopPractice: makeStopPractice(controls, practice, materials),
    publishPracticeSlot: makePublishPracticeSlot(settings),
    retryPracticeQuestion,
    failPracticeSlot,
    answerPracticeQuestion,
    gradingSnapshot: grading.gradingSnapshot,
    attempt: attempts.attempt,
    findAttempt: attempts.findAttempt,
    answerQuestion,
    finishQuiz,
    gradeResponse,
    publishGrade,
    startQuiz,
    attempts: makeAttempts(attempts),
    card: cards.card,
    findCard: cards.findCard,
    reviewCard,
    dueCards: makeDueCards(cards, settings),
    reviewHistory: makeReviewHistory(reviews)
  };
});
