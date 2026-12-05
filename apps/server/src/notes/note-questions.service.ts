import { Injectable } from '@nestjs/common';
import { NoteMode, StudyError } from '@study/contracts';
import type {
  ChatMessage,
  QuestionClassification,
  QuestionVersionInput,
  ReplyRequest,
  SetMessageKindInput,
  VersionId
} from '@study/contracts';

import { DatabaseService } from '../core/database/database.service.ts';
import type { Transaction } from '../core/database/database.service.ts';
import { OutboxService } from '../core/outbox/outbox.service.ts';
import { SettingsService } from '../settings/settings.service.ts';
import { NoteAuthoringRepository } from './note-authoring.repository.ts';
import type { QuestionVersion } from './note-authoring.repository.ts';
import { NoteContextService } from './note-context.service.ts';
import { NoteRepliesService } from './note-replies.service.ts';
import type { QuestionSnapshot } from './notes.service.ts';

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
    private readonly settings: SettingsService,
    private readonly context: NoteContextService,
    private readonly replies: NoteRepliesService
  ) {}

  questionSnapshot(input: QuestionVersionInput): QuestionSnapshot {
    return this.database.read((tx) => {
      const { row, version } = this.current(tx, input);

      return {
        text: version.text,
        manual: row.question_origin === 'manual',
        kind: row.question_kind,
        scheduled: this.repository.eventExists(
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
  publishQuestion(input: QuestionVersionInput & QuestionClassification): boolean {
    const published = this.database.transaction(changes, (tx) => {
      const { row } = this.current(tx, input);

      if (row.question_origin === 'manual') return false;

      this.repository.classifyQuestion(tx, input, 'automatic');

      return true;
    });

    return (
      published &&
      input.kind === 'question' &&
      this.database.read((tx) => this.settings.workspacePreferencesInTransaction(tx))
        .autoAnswerQuestions
    );
  }

  /** Schedules replay-safe detection only when the saved note is eligible. */
  scheduleQuestion(tx: Transaction, message: ChatMessage, reclassify = false): void {
    if (this.repository.note(tx, message.noteId)?.mode === NoteMode.Assistant) return;

    const versionId = message.activeVersionId;

    if (!versionId || !questionEligible(message)) return;

    const correlationId = correlationOf(message.id, versionId);

    if (!reclassify && this.repository.eventExists(tx, correlationId)) return;

    this.outbox.emit(tx, {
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

  setKind(tx: Transaction, input: SetMessageKindInput): void {
    this.current(tx, input);
    this.repository.classifyQuestion(tx, input, 'manual');

    if (input.kind === 'question') this.answer(tx, input);
  }

  answer(tx: Transaction, input: QuestionVersionInput): ReplyRequest {
    const { row, version } = this.current(tx, input);

    if (row.question_kind !== 'question' || row.question_version_id !== version.id)
      throw new StudyError('invalid_input', 'Message is not a question');

    const receipt = this.repository.questionAnswer(tx, version.id);

    if (receipt) {
      const answer = {
        requestId: receipt.request_id,
        noteId: row.note_id,
        messageId: receipt.answer_message_id,
        versionId: receipt.answer_version_id
      };

      if (!this.replies.retryable(tx, answer)) return answer;

      this.replies.settle(tx, answer, false);
    }

    const requestId = crypto.randomUUID();
    const context = this.context.captureContext(
      tx,
      {
        noteId: row.note_id,
        threadRoot: row.thread_root ?? undefined,
        throughMessageId: row.id,
        intentKey: requestId,
        instruction: '',
        preferences: {}
      },
      requestId,
      true
    );

    if (context.messages.at(-1)?.versionId !== version.id)
      throw new StudyError('invalid_input', 'Question context changed');

    const answer = this.replies.capture(
      tx,
      {
        noteId: row.note_id,
        requestId,
        history: context.messages,
        context
      },
      { messageId: row.id, origin: 'answer', instruction: null, questionVersionId: version.id }
    );

    this.repository.retainQuestionAnswer(tx, version.id, answer, true);
    this.replies.emit(tx, answer, 'reply');

    return answer;
  }

  retainExplicitAnswer(tx: Transaction, message: ChatMessage, answer: ReplyRequest): void {
    if (message.role === 'user' && message.format === 'text' && message.activeVersionId)
      this.repository.retainQuestionAnswer(tx, message.activeVersionId, answer, false);
  }

  private current(tx: Transaction, input: QuestionVersionInput): QuestionVersion {
    const found = this.repository.questionVersion(tx, input);

    if (!found) throw new StudyError('invalid_input', 'Question version is unavailable');

    return found;
  }
}
