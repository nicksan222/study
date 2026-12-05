import { Injectable } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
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
import { text } from '@study/localization';

import { BackupParticipant } from '../core/backups/backup-participant.decorator.ts';
import type { BackupHooks } from '../core/backups/backup-participant.decorator.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import type { Transaction } from '../core/database/database.service.ts';
import { OutboxService } from '../core/outbox/outbox.service.ts';
import { jsonDigest } from '../core/workflows/schema-json.service.ts';
import { MaterialRetirementService } from '../materials/materials.module.ts';
import type { MaterialLearningParticipant } from '../materials/materials.module.ts';
import { MaterialsService } from '../materials/materials.service.ts';
import { SettingsService } from '../settings/settings.service.ts';
import { LearningReviewRepository } from './learning-review.repository.ts';
import { LearningRepository } from './learning.repository.ts';
import { PracticeRepository } from './practice.repository.ts';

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

const changes = ['learning'] as const;

/**
 * Quizzes, practice sessions and card reviews over published materials. Open answers and
 * practice slots queue durable work through the outbox in the transaction that commits them.
 */
@Injectable()
@BackupParticipant()
export class LearningService implements OnModuleInit, BackupHooks, MaterialLearningParticipant {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: LearningRepository,
    private readonly practiceSlots: PracticeRepository,
    private readonly reviews: LearningReviewRepository,
    private readonly outbox: OutboxService,
    private readonly materials: MaterialsService,
    private readonly retirement: MaterialRetirementService,
    private readonly settings: SettingsService
  ) {}

  onModuleInit(): void {
    this.retirement.registerLearningParticipant(this);
  }

  validateBackup(tx: Transaction): boolean {
    this.practiceSlots.validateSlots(tx);

    return true;
  }

  // Practice

  practice(input: PracticeInput): Practice {
    return this.database.read((tx) => this.practiceSlots.practice(tx, input.projectId));
  }

  startPractice(input: StartPracticeInput): Practice {
    return this.database.transaction(changes, (tx) => {
      this.materials.validateContentInputsInTransaction(tx, input.inputs, input.projectId, true);
      const ids = this.practiceSlots.startPractice(tx, input.projectId, input.inputs);
      const result = this.practiceSlots.practice(tx, input.projectId);

      if (result.epoch !== null)
        for (const id of ids) this.requestSlot(tx, id, input.projectId, result.epoch);

      return result;
    });
  }

  stopPractice(input: PracticeInput): Practice {
    return this.database.transaction(changes, (tx) => {
      const current = this.practiceSlots.control(tx, input.projectId);

      if (current?.enabled) {
        this.materials.closeGenerationScopeInTransaction(tx, {
          scopeId: current.epoch,
          projectId: input.projectId
        });
        this.practiceSlots.stopPractice(tx, input.projectId, current.epoch);
      }

      return this.practiceSlots.practice(tx, input.projectId);
    });
  }

  answerPracticeQuestion(input: AnswerPracticeQuestionInput): QuizAttempt {
    return this.database.transaction(changes, (tx) => {
      const result = this.practiceSlots.answerPractice(tx, input.slotId, input.answer);

      if (result.slotId !== null) {
        if (input.answer.type === 'open')
          this.emitAnswerSubmitted(tx, result.attempt.id, result.questionId, input.answer.answer);

        this.requestSlot(tx, result.slotId, result.projectId, result.epoch);
      }

      return result.attempt;
    });
  }

  retryPracticeQuestion(input: RetryPracticeQuestionInput): PracticeSlot {
    return this.database.transaction(changes, (tx) => {
      const { slot, requested } = this.practiceSlots.retryPractice(tx, input.slotId);

      if (requested)
        this.requestSlot(
          tx,
          slot.slotId,
          slot.projectId,
          slot.epoch,
          Number(slot.generationAttempt)
        );

      return slot;
    });
  }

  /** The title of a generated practice question, in the app language. */
  practiceQuestionTitle(): string {
    return this.database.read((tx) => text(this.settings.appLanguage(tx), 'PracticeQuestionTitle'));
  }

  /** The slot while its practice session runs. */
  practiceSlot(slotId: string): PracticeSlot | null {
    return this.database.read((tx) => this.practiceSlots.activeSlot(tx, slotId));
  }

  /** Starts the attempt for a slot's published question; null when the slot is gone or stopped. */
  publishPracticeSlot(input: PublishPracticeSlotInput): QuizAttempt | null {
    return this.database.transaction(changes, (tx) =>
      this.practiceSlots.publishPractice(
        tx,
        input.slotId,
        input.versionId,
        this.settings.quizSettingsInTransaction(tx).feedbackTiming
      )
    );
  }

  /** Records a failed generation attempt on its slot; false for an inactive attempt. */
  failPracticeSlot(input: PracticeSlotFailure): boolean {
    return this.database.transaction(changes, (tx) => this.practiceSlots.failPractice(tx, input));
  }

  // Quizzes

  attempt(input: AttemptInput): QuizAttempt {
    return this.database.read((tx) => this.repository.attemptView(tx, input.attemptId));
  }

  answerQuestion(input: AnswerQuestionInput): QuizAttemptInProgress {
    return this.database.transaction(changes, (tx) => {
      const result = this.repository.answerQuestion(tx, input);

      if (input.answer.type === 'open')
        this.emitAnswerSubmitted(tx, input.attemptId, input.questionId, input.answer.answer);

      return result;
    });
  }

  finishQuiz(input: AttemptInput): QuizAttemptCompleted {
    return this.database.transaction(changes, (tx) =>
      this.repository.finishQuiz(tx, input.attemptId)
    );
  }

  startQuiz(input: StartQuizInput): QuizAttemptInProgress {
    return this.database.transaction(changes, (tx) => this.repository.startQuiz(tx, input));
  }

  attempts(input: AttemptsInput): AttemptsPage {
    return this.database.read((tx) => this.repository.attempts(tx, input));
  }

  /** What grading needs for the submission, while it is the question's latest answer. */
  gradingSnapshot(event: SubmittedAnswer): GradingSnapshot {
    return this.database.read((tx) => this.repository.gradingSnapshot(tx, event));
  }

  publishGrade(input: PublishGradeInput): QuizAttempt {
    return this.database.transaction(changes, (tx) => this.repository.publishGrade(tx, input));
  }

  // Reviews

  reviewCard(input: ReviewCardInput): ReviewedCard {
    return this.database.transaction(changes, (tx) =>
      this.reviews.reviewCard(tx, input.versionId, input.cardId, input.rating)
    );
  }

  dueCards(input: DueCardsInput): DueCardsPage {
    return this.database.read((tx) =>
      this.reviews.dueCards(tx, { ...input, ...this.settings.reviewSettingsInTransaction(tx) })
    );
  }

  studySummary(input: StudySummaryInput): StudySummary {
    return this.database.read((tx) =>
      this.reviews.studySummary(
        tx,
        input.projectId,
        this.settings.reviewSettingsInTransaction(tx).newCardsPerDay
      )
    );
  }

  materialProgress(input: MaterialProgressInput): MaterialProgress[] {
    return this.database.read((tx) => {
      const { newCardsPerDay } = this.settings.reviewSettingsInTransaction(tx);

      return input.materialIds.map((id) => this.reviews.materialProgress(tx, id, newCardsPerDay));
    });
  }

  reviewHistory(input: ReviewHistoryInput): ReviewHistoryPage {
    return this.database.read((tx) => this.reviews.reviewHistory(tx, input));
  }

  // Material retirement

  inspectMaterialHistory(
    tx: Transaction,
    ids: readonly MaterialVersionId[]
  ): MaterialHistoryInspection {
    return this.repository.inspectHistory(tx, ids);
  }

  prepareMaterialHistory(tx: Transaction, ids: readonly MaterialVersionId[]): readonly string[] {
    return this.repository.cancelSlots(tx, ids);
  }

  scrubMaterialHistory(tx: Transaction, ids: readonly MaterialVersionId[]): void {
    this.repository.scrubVersions(tx, ids);
  }

  prepareMaterialDeletion(tx: Transaction, ids: readonly MaterialId[]): readonly string[] {
    return this.repository.cancelSlots(tx, this.repository.materialVersionIds(tx, ids));
  }

  scrubMaterialDeletion(tx: Transaction, ids: readonly MaterialId[]): void {
    this.repository.scrubVersions(tx, this.repository.materialVersionIds(tx, ids));
    this.repository.deleteSchedules(tx, ids);
  }

  private requestSlot(
    tx: Transaction,
    slotId: string,
    projectId: ProjectId,
    epoch: string,
    generationAttempt = 0
  ): void {
    this.outbox.emit(tx, {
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

  /** Queues durable grading for an open answer committed in the same transaction. */
  private emitAnswerSubmitted(
    tx: Transaction,
    attemptId: QuizAttemptId,
    questionId: QuizQuestionId,
    answer: string
  ): void {
    const eventId = crypto.randomUUID();

    this.outbox.emit(tx, {
      type: 'QuizAnswerSubmitted',
      eventId,
      correlationId: eventId,
      causationId: null,
      inputVersion: 1,
      depth: 0,
      attemptId,
      questionId,
      answerHash: jsonDigest([answer, eventId])
    });
  }
}
