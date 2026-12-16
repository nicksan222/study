import { Injectable } from '@nestjs/common';
import { text } from '@study/localization';

import { BackupParticipant } from '#core/backups/backup-participant.decorator';
import type { BackupHooks } from '#core/backups/backup-participant.decorator';
import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';
import { OutboxService } from '#core/outbox/outbox.service';
import { jsonDigest } from '#core/workflows/schema-json.service';

import type { ProjectId, QuizAttemptId, QuizQuestionId } from '../api/ids.ts';
import { MaterialsService } from '../materials/materials.service.ts';
import { SettingsService } from '../settings/settings.service.ts';
import type { AttemptsInput, AttemptsPage } from './dto/attempts-page.dto.ts';
import type { ReviewCardInput } from './dto/card-inputs.dto.ts';
import type { DueCardsInput, DueCardsPage } from './dto/due-cards-page.dto.ts';
import type {
  AnswerPracticeQuestionInput,
  PracticeInput,
  PublishPracticeSlotInput,
  RetryPracticeQuestionInput,
  StartPracticeInput
} from './dto/practice-inputs.dto.ts';
import type {
  AnswerQuestionInput,
  AttemptInput,
  PublishGradeInput,
  StartQuizInput
} from './dto/quiz-inputs.dto.ts';
import type { ReviewHistoryInput, ReviewHistoryPage } from './dto/review-history-page.dto.ts';
import type { MaterialProgressInput, StudySummaryInput } from './dto/study-progress-inputs.dto.ts';
import type { ReviewedCard } from './entities/flashcard.entity.ts';
import type { Practice, PracticeSlot } from './entities/practice.entity.ts';
import type {
  GradingSnapshot,
  QuizAttempt,
  QuizAttemptCompleted,
  QuizAttemptInProgress
} from './entities/quiz-attempt.entity.ts';
import type { MaterialProgress, StudySummary } from './entities/study-progress.entity.ts';
import type { SubmittedAnswer, PracticeSlotFailure } from './learning.service.types.ts';
import { PracticeRepository } from './practice/practice.repository.ts';
import { LearningRepository } from './quizzes/learning.repository.ts';
import { LearningReviewRepository } from './review/learning-review.repository.ts';

const changes = ['learning'] as const;

/**
 * Quizzes, practice sessions and card reviews over published materials. Open answers and
 * practice slots queue durable work through the outbox in the transaction that commits them.
 */
@Injectable()
@BackupParticipant()
export class LearningService implements BackupHooks {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: LearningRepository,
    private readonly practiceSlots: PracticeRepository,
    private readonly reviews: LearningReviewRepository,
    private readonly outbox: OutboxService,
    private readonly materials: MaterialsService,
    private readonly settings: SettingsService
  ) {}

  async validateBackup(tx: Transaction): Promise<boolean> {
    await this.practiceSlots.validateSlots(tx);

    return true;
  }

  // Practice

  async practice(input: PracticeInput): Promise<Practice> {
    return this.database.read(async (tx) => this.practiceSlots.practice(tx, input.projectId));
  }

  async startPractice(input: StartPracticeInput): Promise<Practice> {
    return this.database.transaction(changes, async (tx) => {
      await this.materials.validateContentInputsInTransaction(
        tx,
        input.inputs,
        input.projectId,
        true
      );
      const ids = await this.practiceSlots.startPractice(tx, input.projectId, input.inputs);
      const result = await this.practiceSlots.practice(tx, input.projectId);

      if (result.epoch !== null)
        for (const id of ids) await this.requestSlot(tx, id, input.projectId, result.epoch);

      return result;
    });
  }

  async stopPractice(input: PracticeInput): Promise<Practice> {
    return this.database.transaction(changes, async (tx) => {
      const current = await this.practiceSlots.control(tx, input.projectId);

      if (current?.enabled) {
        await this.materials.closeGenerationScopeInTransaction(tx, {
          scopeId: current.epoch,
          projectId: input.projectId
        });
        await this.practiceSlots.stopPractice(tx, input.projectId, current.epoch);
      }

      return this.practiceSlots.practice(tx, input.projectId);
    });
  }

  async answerPracticeQuestion(input: AnswerPracticeQuestionInput): Promise<QuizAttempt> {
    return this.database.transaction(changes, async (tx) => {
      const result = await this.practiceSlots.answerPractice(tx, input.slotId, input.answer);

      if (result.slotId !== null) {
        if (input.answer.type === 'open')
          await this.emitAnswerSubmitted(
            tx,
            result.attempt.id,
            result.questionId,
            input.answer.answer
          );

        await this.requestSlot(tx, result.slotId, result.projectId, result.epoch);
      }

      return result.attempt;
    });
  }

  async retryPracticeQuestion(input: RetryPracticeQuestionInput): Promise<PracticeSlot> {
    return this.database.transaction(changes, async (tx) => {
      const { slot, requested } = await this.practiceSlots.retryPractice(tx, input.slotId);

      if (requested)
        await this.requestSlot(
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
  async practiceQuestionTitle(): Promise<string> {
    return this.database.read(async (tx) =>
      text(await this.settings.appLanguage(tx), 'PracticeQuestionTitle')
    );
  }

  /** The slot while its practice session runs. */
  async practiceSlot(slotId: string): Promise<PracticeSlot | null> {
    return this.database.read(async (tx) => this.practiceSlots.activeSlot(tx, slotId));
  }

  /** Starts the attempt for a slot's published question; null when the slot is gone or stopped. */
  async publishPracticeSlot(input: PublishPracticeSlotInput): Promise<QuizAttempt | null> {
    return this.database.transaction(changes, async (tx) =>
      this.practiceSlots.publishPractice(
        tx,
        input.slotId,
        input.versionId,
        (await this.settings.quizSettingsInTransaction(tx)).feedbackTiming
      )
    );
  }

  /** Records a failed generation attempt on its slot; false for an inactive attempt. */
  async failPracticeSlot(input: PracticeSlotFailure): Promise<boolean> {
    return this.database.transaction(changes, async (tx) =>
      this.practiceSlots.failPractice(tx, input)
    );
  }

  // Quizzes

  async attempt(input: AttemptInput): Promise<QuizAttempt> {
    return this.database.read(async (tx) => this.repository.attemptView(tx, input.attemptId));
  }

  async answerQuestion(input: AnswerQuestionInput): Promise<QuizAttemptInProgress> {
    return this.database.transaction(changes, async (tx) => {
      const result = await this.repository.answerQuestion(tx, input);

      if (input.answer.type === 'open')
        await this.emitAnswerSubmitted(tx, input.attemptId, input.questionId, input.answer.answer);

      return result;
    });
  }

  async finishQuiz(input: AttemptInput): Promise<QuizAttemptCompleted> {
    return this.database.transaction(changes, async (tx) =>
      this.repository.finishQuiz(tx, input.attemptId)
    );
  }

  async startQuiz(input: StartQuizInput): Promise<QuizAttemptInProgress> {
    return this.database.transaction(changes, async (tx) => this.repository.startQuiz(tx, input));
  }

  async attempts(input: AttemptsInput): Promise<AttemptsPage> {
    return this.database.read(async (tx) => this.repository.attempts(tx, input));
  }

  /** What grading needs for the submission, while it is the question's latest answer. */
  async gradingSnapshot(event: SubmittedAnswer): Promise<GradingSnapshot> {
    return this.database.read(async (tx) => this.repository.gradingSnapshot(tx, event));
  }

  async publishGrade(input: PublishGradeInput): Promise<QuizAttempt> {
    return this.database.transaction(changes, async (tx) =>
      this.repository.publishGrade(tx, input)
    );
  }

  // Reviews

  async reviewCard(input: ReviewCardInput): Promise<ReviewedCard> {
    return this.database.transaction(changes, async (tx) =>
      this.reviews.reviewCard(tx, input.versionId, input.cardId, input.rating)
    );
  }

  async dueCards(input: DueCardsInput): Promise<DueCardsPage> {
    return this.database.read(async (tx) =>
      this.reviews.dueCards(tx, {
        ...input,
        ...(await this.settings.reviewSettingsInTransaction(tx))
      })
    );
  }

  async studySummary(input: StudySummaryInput): Promise<StudySummary> {
    return this.database.read(async (tx) =>
      this.reviews.studySummary(
        tx,
        input.projectId,
        (await this.settings.reviewSettingsInTransaction(tx)).newCardsPerDay
      )
    );
  }

  async materialProgress(input: MaterialProgressInput): Promise<MaterialProgress[]> {
    return this.database.read(async (tx) => {
      const { newCardsPerDay } = await this.settings.reviewSettingsInTransaction(tx);

      return await Array.fromAsync(input.materialIds, async (id) =>
        this.reviews.materialProgress(tx, id, newCardsPerDay)
      );
    });
  }

  async reviewHistory(input: ReviewHistoryInput): Promise<ReviewHistoryPage> {
    return this.database.read(async (tx) => this.reviews.reviewHistory(tx, input));
  }

  private async requestSlot(
    tx: Transaction,
    slotId: string,
    projectId: ProjectId,
    epoch: string,
    generationAttempt = 0
  ): Promise<void> {
    await this.outbox.emit(tx, {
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
  private async emitAnswerSubmitted(
    tx: Transaction,
    attemptId: QuizAttemptId,
    questionId: QuizQuestionId,
    answer: string
  ): Promise<void> {
    const eventId = crypto.randomUUID();

    await this.outbox.emit(tx, {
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
