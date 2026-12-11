import type * as s from '#core/database/index';

import type { ProjectId, QuizQuestionId } from '../../api/ids.ts';
import type { QuizAttempt } from '../entities/quiz-attempt.entity.ts';

export type QuestionRow = typeof s.material_quiz_questions.$inferSelect;

export type SlotRow = typeof s.learning_practice_slots.$inferSelect;

/** A committed practice answer, with the slot reserved to replace it when it was new. */
export interface PracticeAnswer {
  readonly attempt: QuizAttempt;
  readonly slotId: string | null;
  readonly projectId: ProjectId;
  readonly epoch: string;
  readonly questionId: QuizQuestionId;
}
