import { Injectable } from '@nestjs/common';
import type {
  AnswerPracticeQuestionInput,
  AnswerQuestionInput,
  AttemptInput,
  AttemptsInput,
  AttemptsPage,
  DueCardsInput,
  DueCardsPage,
  ErrorKind,
  GradingSnapshot,
  MaterialId,
  MaterialProgress,
  MaterialProgressInput,
  MaterialVersionId,
  Practice,
  PracticeInput,
  PracticeSlot,
  ProjectId,
  PublishGradeInput,
  PublishPracticeSlotInput,
  QuizAttempt,
  QuizAttemptCompleted,
  QuizAttemptId,
  QuizAttemptInProgress,
  QuizQuestionId,
  RetryPracticeQuestionInput,
  ReviewCardInput,
  ReviewedCard,
  ReviewHistoryInput,
  ReviewHistoryPage,
  StartPracticeInput,
  StartQuizInput,
  StudySummary,
  StudySummaryInput
} from '@study/contracts';

import type { Transaction } from '../core/database/database.service.ts';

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

@Injectable()
export class LearningService {
  practice(_input: PracticeInput): Practice {
    throw new Error('Not implemented');
  }

  startPractice(_input: StartPracticeInput): Practice {
    throw new Error('Not implemented');
  }

  stopPractice(_input: PracticeInput): Practice {
    throw new Error('Not implemented');
  }

  answerPracticeQuestion(_input: AnswerPracticeQuestionInput): QuizAttempt {
    throw new Error('Not implemented');
  }

  retryPracticeQuestion(_input: RetryPracticeQuestionInput): PracticeSlot {
    throw new Error('Not implemented');
  }

  attempt(_input: AttemptInput): QuizAttempt {
    throw new Error('Not implemented');
  }

  answerQuestion(_input: AnswerQuestionInput): QuizAttemptInProgress {
    throw new Error('Not implemented');
  }

  finishQuiz(_input: AttemptInput): QuizAttemptCompleted {
    throw new Error('Not implemented');
  }

  startQuiz(_input: StartQuizInput): QuizAttemptInProgress {
    throw new Error('Not implemented');
  }

  reviewCard(_input: ReviewCardInput): ReviewedCard {
    throw new Error('Not implemented');
  }

  dueCards(_input: DueCardsInput): DueCardsPage {
    throw new Error('Not implemented');
  }

  studySummary(_input: StudySummaryInput): StudySummary {
    throw new Error('Not implemented');
  }

  attempts(_input: AttemptsInput): AttemptsPage {
    throw new Error('Not implemented');
  }

  materialProgress(_input: MaterialProgressInput): MaterialProgress[] {
    throw new Error('Not implemented');
  }

  reviewHistory(_input: ReviewHistoryInput): ReviewHistoryPage {
    throw new Error('Not implemented');
  }

  practiceSlot(_slotId: string): PracticeSlot | null {
    throw new Error('Not implemented');
  }

  gradingSnapshot(_event: SubmittedAnswer): GradingSnapshot {
    throw new Error('Not implemented');
  }

  publishGrade(_input: PublishGradeInput): QuizAttempt {
    throw new Error('Not implemented');
  }

  publishPracticeSlot(_input: PublishPracticeSlotInput): QuizAttempt | null {
    throw new Error('Not implemented');
  }

  failPracticeSlot(_input: PracticeSlotFailure): boolean {
    throw new Error('Not implemented');
  }

  inspectMaterialHistory(
    _tx: Transaction,
    _ids: readonly MaterialVersionId[]
  ): MaterialHistoryInspection {
    throw new Error('Not implemented');
  }

  prepareMaterialHistory(_tx: Transaction, _ids: readonly MaterialVersionId[]): readonly string[] {
    throw new Error('Not implemented');
  }

  scrubMaterialHistory(_tx: Transaction, _ids: readonly MaterialVersionId[]): void {
    throw new Error('Not implemented');
  }

  prepareMaterialDeletion(_tx: Transaction, _ids: readonly MaterialId[]): readonly string[] {
    throw new Error('Not implemented');
  }

  scrubMaterialDeletion(_tx: Transaction, _ids: readonly MaterialId[]): void {
    throw new Error('Not implemented');
  }
}
