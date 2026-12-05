import type {
  MatchingDefinitionId,
  QuizAnswerSubmitted,
  QuizAttemptInProgress,
  matchingAssociationsSchema
} from '@study/contracts';
import type { z } from 'zod';

import type * as s from '../../core/database/index.ts';

export type QuestionRow = typeof s.material_quiz_questions.$inferSelect;

export type ResponseRow = typeof s.material_quiz_responses.$inferSelect;

export type ChoiceRow = typeof s.material_quiz_choices.$inferSelect;

export type MatchingPairs = NonNullable<QuestionRow['matching_pairs']>;

export type MatchingAssociations = z.infer<typeof matchingAssociationsSchema>;

export type SnapshotQuestion = QuestionRow & { matching_order: MatchingDefinitionId[] | null };

export type InProgressQuestion = QuizAttemptInProgress['questions'][number];

export type SubmittedAnswer = Pick<QuizAnswerSubmitted, 'attemptId' | 'questionId' | 'answerHash'>;

/** What learning history an exact set of material versions owns. */
export interface MaterialHistory {
  readonly token: string;
  readonly requestIds: readonly string[];
}
