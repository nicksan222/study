import type { ErrorKind, ProjectId, QuizAttemptId, QuizQuestionId } from '@study/contracts';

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

export interface MaterialHistoryInspection {
  readonly token: string;
  readonly requestIds: readonly string[];
}
