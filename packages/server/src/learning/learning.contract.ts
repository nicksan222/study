import { z } from 'zod';

import { allDependencies, mutation, query } from '../api/protocol.ts';
import { attemptsInputSchema, attemptsPageSchema } from './dto/attempts-page.dto.ts';
import { reviewCardInputSchema } from './dto/card-inputs.dto.ts';
import { dueCardsInputSchema, dueCardsPageSchema } from './dto/due-cards-page.dto.ts';
import {
  answerPracticeQuestionInputSchema,
  practiceInputSchema,
  retryPracticeQuestionInputSchema,
  startPracticeInputSchema
} from './dto/practice-inputs.dto.ts';
import {
  answerQuestionInputSchema,
  attemptInputSchema,
  startQuizInputSchema
} from './dto/quiz-inputs.dto.ts';
import {
  reviewHistoryInputSchema,
  reviewHistoryPageSchema
} from './dto/review-history-page.dto.ts';
import {
  materialProgressInputSchema,
  studySummaryInputSchema
} from './dto/study-progress-inputs.dto.ts';
import { reviewedCardSchema } from './entities/flashcard.entity.ts';
import { practiceSchema, practiceSlotSchema } from './entities/practice.entity.ts';
import {
  quizAttemptCompletedSchema,
  quizAttemptInProgressSchema,
  quizAttemptSchema
} from './entities/quiz-attempt.entity.ts';
import { materialProgressSchema, studySummarySchema } from './entities/study-progress.entity.ts';

const reads = { dependencies: allDependencies, refresh: 'database' } as const;

const writes = { changes: ['learning'] } as const;

export const learningContract = {
  practice: query(practiceInputSchema, practiceSchema, reads),
  startPractice: mutation(startPracticeInputSchema, practiceSchema, writes),
  stopPractice: mutation(practiceInputSchema, practiceSchema, writes),
  answerPracticeQuestion: mutation(answerPracticeQuestionInputSchema, quizAttemptSchema, writes),
  retryPracticeQuestion: mutation(retryPracticeQuestionInputSchema, practiceSlotSchema, writes),
  attempt: query(attemptInputSchema, quizAttemptSchema, reads),
  answerQuestion: mutation(answerQuestionInputSchema, quizAttemptInProgressSchema, writes),
  finishQuiz: mutation(attemptInputSchema, quizAttemptCompletedSchema, writes),
  startQuiz: mutation(startQuizInputSchema, quizAttemptInProgressSchema, writes),
  reviewCard: mutation(reviewCardInputSchema, reviewedCardSchema, writes),
  dueCards: query(dueCardsInputSchema, dueCardsPageSchema, reads),
  studySummary: query(studySummaryInputSchema, studySummarySchema, reads),
  attempts: query(attemptsInputSchema, attemptsPageSchema, reads),
  materialProgress: query(materialProgressInputSchema, z.array(materialProgressSchema), reads),
  reviewHistory: query(reviewHistoryInputSchema, reviewHistoryPageSchema, reads)
};
