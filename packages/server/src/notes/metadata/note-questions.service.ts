import { Injectable } from '@nestjs/common';

import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';
import { OutboxService } from '#core/outbox/outbox.service';

import type { VersionId } from '../../api/ids.ts';
import { SettingsService } from '../../settings/settings.service.ts';
import type { QuestionVersionInput } from '../dto/message-inputs.dto.ts';
import type { ChatMessage, QuestionClassification } from '../entities/chat-message.entity.ts';
import { NoteMode } from '../entities/note-mode.entity.ts';
import * as featureErrors from '../errors.ts';
import { NoteAuthoringRepository } from '../library/note-authoring.repository.ts';
import type { QuestionVersion } from '../library/note-authoring.types.ts';
import type { QuestionSnapshot } from '../notes.types.ts';

const changes = ['notes'] as const;

const correlationOf = (messageId: ChatMessage['id'], versionId: VersionId) =>
  `question/${messageId}/${versionId}`;

/** Attachment-only and manually classified notes never consume background detection work. */
function questionEligible(message: ChatMessage): boolean {
  const text =
    message.versions.find((version) => version.id === message.activeVersionId)?.text ?? '';

  return (
    message.role === 'user' &&
    message.format !== 'document' &&
    message.question?.origin !== 'manual' &&
    !!text.trim()
  );
}

/** Detects whether a student's note asks a question, keyed to the exact version it classified. */
@Injectable()
export class NoteQuestionsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: NoteAuthoringRepository,
    private readonly outbox: OutboxService,
    private readonly settings: SettingsService
  ) {}

  async questionSnapshot(input: QuestionVersionInput): Promise<QuestionSnapshot> {
    return this.database.read(async (tx) => {
      const { row, version } = await this.current(tx, input);

      return {
        text: version.text,
        manual: row.question_origin === 'manual',
        kind: row.question_kind,
        scheduled: await this.repository.eventExists(
          tx,
          correlationOf(input.messageId, input.expectedActiveVersionId)
        )
      };
    });
  }

  /**
   * Records an automatic classification unless the student classified the note. Answers it
   * when it is a question and the workspace answers questions automatically.
   */
  async publishQuestion(input: QuestionVersionInput & QuestionClassification): Promise<boolean> {
    const published = await this.database.transaction(changes, async (tx) => {
      const { row } = await this.current(tx, input);

      if (row.question_origin === 'manual') return false;

      await this.repository.classifyQuestion(tx, input, 'automatic');

      return true;
    });

    return (
      published &&
      input.kind === 'question' &&
      (await this.database.read((tx) => this.settings.workspacePreferencesInTransaction(tx)))
        .autoAnswerQuestions
    );
  }

  /** Schedules replay-safe detection only when the saved note is eligible. */
  async scheduleQuestion(tx: Transaction, message: ChatMessage, reclassify = false): Promise<void> {
    if ((await this.repository.note(tx, message.noteId))?.mode === NoteMode.Assistant) return;

    const versionId = message.activeVersionId;

    if (!versionId || !questionEligible(message)) return;

    const correlationId = correlationOf(message.id, versionId);

    if (!reclassify && (await this.repository.eventExists(tx, correlationId))) return;

    await this.outbox.emit(tx, {
      type: 'NoteQuestionRequested',
      eventId: reclassify ? crypto.randomUUID() : correlationId,
      causationId: null,
      correlationId,
      inputVersion: 1,
      depth: 0,
      noteId: message.noteId,
      messageId: message.id,
      versionId
    });
  }

  private async current(tx: Transaction, input: QuestionVersionInput): Promise<QuestionVersion> {
    const found = await this.repository.questionVersion(tx, input);

    if (!found) throw featureErrors.invalidInput('Question version is unavailable');

    return found;
  }
}
