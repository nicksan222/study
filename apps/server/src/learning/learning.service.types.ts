import type { ErrorKind } from '../api/errors.ts';
import type { ProjectId, QuizAttemptId, QuizQuestionId } from '../api/ids.ts';

export interface SubmittedAnswer {
  readonly attemptId: QuizAttemptId;
  readonly questionId: QuizQuestionId;
  readonly answerHash: string;
}

export interface PracticeSlotFailure {
  readonly slotId: string;
  readonly projectId: ProjectId;
  readonly generationEventId: string;
  readonly errorKind: ErrorKind;
}
