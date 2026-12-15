import { Injectable } from '@nestjs/common';

import { Clock } from '#core/clock/clock.service';
import type { Transaction } from '#core/database/database.service';
import { OutboxService } from '#core/outbox/outbox.service';
import { stringify } from '#core/workflows/schema-json.service';
import { WorkflowRetirementService } from '#core/workflows/workflow-retirement.service';

import { StudyError } from '../../api/errors.ts';
import type { MessageId, NoteId } from '../../api/ids.ts';
import { SettingsService } from '../../settings/settings.service.ts';
import { SourceConversionService } from '../../sources/sources.service.ts';
import { WorkflowsService } from '../../workflows/workflows.service.ts';
import { NoteContextService } from '../context/note-context.service.ts';
import type {
  ConvertMessageInput,
  QuestionVersionInput,
  ReplyVersionInput,
  RewriteMessageInput,
  SetMessageKindInput
} from '../dto/message-inputs.dto.ts';
import type {
  AskInput,
  PublishReplyInput,
  ReplyRequestInput,
  ReplySnapshotInput
} from '../dto/reply-inputs.dto.ts';
import type { ChatMessage } from '../entities/chat-message.entity.ts';
import type { NoteContextIntent, RunSelectionContext } from '../entities/note-context.entity.ts';
import { NoteMode } from '../entities/note-mode.entity.ts';
import { replyRequestSchema } from '../entities/reply.entity.ts';
import type {
  AskResult,
  ReplyGeneration,
  ReplyRequest,
  ReplyVersion,
  ReplySnapshot
} from '../entities/reply.entity.ts';
import * as featureErrors from '../errors.ts';
import { NoteAuthoringRepository } from '../library/note-authoring.repository.ts';
import { NoteTitlesService } from '../metadata/note-titles.service.ts';
import { generationRetired } from '../notes.repository.ts';
import { noteDeleting } from '../notes.repository.ts';
import { NotesRepository } from '../notes.repository.ts';
import { canConvertMessage } from '../support/can-convert-message.shared.ts';
import { ReplyAttachmentsRepository } from './reply-attachments.repository.ts';
import { ReplyCaptureRepository } from './reply-capture.repository.ts';
import { generationMatches } from './reply-identity.repository.ts';
import { ReplyPublicationRepository } from './reply-publication.repository.ts';
import { ReplyStateRepository } from './reply-state.repository.ts';

function askIntent(input: AskInput): NoteContextIntent {
  const preferences = {
    language: input.preferences?.language,
    detail: input.preferences?.detail
  };
  const normalized = {
    noteId: input.noteId,
    threadRoot: input.threadRoot ?? null,
    intentKey: input.intentKey,
    expectedSelectionRevision: input.expectedSelectionRevision,
    text: input.text.trim(),
    sourceIds: input.sourceIds ?? [],
    instruction: input.instruction ?? '',
    preferences
  };
  const askDigest = new Bun.CryptoHasher('sha256').update(stringify(normalized)).digest('hex');

  return {
    noteId: input.noteId,
    threadRoot: input.threadRoot,
    intentKey: input.intentKey,
    instruction: normalized.instruction,
    preferences,
    askDigest
  };
}

function automaticConversionInput(message: ChatMessage) {
  const version = message.versions.find((v) => v.id === message.activeVersionId);

  if (
    version?.origin !== 'typed' ||
    !(version.text.includes('\n') || message.parts.some((p) => p.sourceKind === 'pdf'))
  )
    return null;

  return version;
}

@Injectable()
export class NoteRepliesService {
  constructor(
    private readonly repository: NotesRepository,
    private readonly captures: ReplyCaptureRepository,
    private readonly attachments: ReplyAttachmentsRepository,
    private readonly state: ReplyStateRepository,
    private readonly publication: ReplyPublicationRepository,
    private readonly authoring: NoteAuthoringRepository,
    private readonly context: NoteContextService,
    private readonly clock: Clock,
    private readonly outbox: OutboxService,
    private readonly retirement: WorkflowRetirementService,
    private readonly workflows: WorkflowsService,
    private readonly conversion: SourceConversionService,
    private readonly titles: NoteTitlesService,
    private readonly settings: SettingsService
  ) {}

  private message(tx: Transaction, id: MessageId) {
    const message = this.repository.message(tx, id);

    if (!message || noteDeleting(tx, message.noteId))
      throw featureErrors.notFound('Message is unavailable');

    return message;
  }

  private prepare(tx: Transaction, noteId: NoteId) {
    for (const { message, version } of this.state.pendingVersions(tx, noteId)) {
      const requestId = version.generation_request_id;

      if (requestId && this.canRetire(tx, requestId, message.role)) {
        this.retire(tx, message, version);
        continue;
      }

      throw featureErrors.invalidInput('Note already has a pending version');
    }
  }

  private canRetire(tx: Transaction, requestId: string, role: ChatMessage['role']) {
    try {
      this.snapshot(tx, { requestId });

      return role === 'assistant' && this.retryable(tx, requestId);
    } catch (error) {
      if (error instanceof StudyError && ['invalid_input', 'not_found'].includes(error.kind))
        return true;

      throw error;
    }
  }

  private retryable(tx: Transaction, requestId: string): boolean {
    const runs = this.workflows.correlatedExecutions(tx, requestId);

    return (
      runs.length > 0 &&
      runs.every(
        (run) =>
          run.status === 'cancelled' || (run.status === 'completed' && run.outcome === 'failure')
      )
    );
  }

  private retire(
    tx: Transaction,
    message: Parameters<ReplyStateRepository['discardPending']>[1],
    version: Parameters<ReplyStateRepository['discardPending']>[2],
    preserveShell = false
  ) {
    if (version.generation_request_id)
      this.retirement.retire(tx, [version.generation_request_id], ['NoteGenerationRequested']);

    this.state.discardPending(tx, message, version, preserveShell);
  }

  private emit(tx: Transaction, receipt: ReplyRequest, operation: 'reply' | 'rewrite') {
    this.outbox.emit(tx, {
      ...receipt,
      type: 'NoteGenerationRequested',
      eventId: crypto.randomUUID(),
      correlationId: receipt.requestId,
      causationId: null,
      inputVersion: 1,
      depth: 0,
      operation
    });
  }

  private create(
    tx: Transaction,
    input: ReplyRequestInput & { requestId: string; context?: RunSelectionContext },
    target?: ReplyGeneration & { messageId: MessageId }
  ) {
    const snapshot = this.captures.capture(tx, input, target);
    const receipt = replyRequestSchema.parse(snapshot);

    this.emit(tx, receipt, target && target.origin !== 'answer' ? 'rewrite' : 'reply');

    return receipt;
  }

  private replay(tx: Transaction, requestId: string) {
    this.context.readCapturedContext(tx, requestId);
    const { result } = this.state.replyContext(tx, requestId);

    this.attachments.assertSnapshotAttachments(tx, result, true);

    return replyRequestSchema.parse(result);
  }

  private explicit(tx: Transaction, input: ReplyRequestInput, intent: NoteContextIntent) {
    const context = this.context.captureContext(tx, intent, crypto.randomUUID(), true);
    const receipt = this.create(tx, { ...input, requestId: context.requestId, context });
    const last = context.messages.at(-1);

    if (last?.role === 'user' && this.message(tx, last.messageId).format === 'text')
      this.state.retainQuestionAnswer(tx, last.versionId, receipt, false);

    return receipt;
  }

  requestReply(tx: Transaction, input: ReplyRequestInput) {
    const intent = {
      noteId: input.noteId,
      threadRoot: input.threadRoot,
      intentKey: input.intentKey ?? crypto.randomUUID(),
      instruction: input.instruction ?? '',
      preferences: input.preferences ?? {}
    };
    const previous = this.context.findIntent(tx, intent);

    if (previous) return this.replay(tx, previous.requestId);

    this.prepare(tx, input.noteId);

    return this.explicit(tx, input, intent);
  }

  ask(tx: Transaction, input: AskInput, post: () => ChatMessage): AskResult {
    const intent = askIntent(input);
    const previous = this.context.findIntent(tx, intent);

    if (previous) {
      const question = previous.messages.find((m) => m.messageId === previous.throughMessageId);

      if (question?.role !== 'user') throw featureErrors.notFound('Captured Ask is unavailable');

      return {
        ...this.replay(tx, previous.requestId),
        userMessageId: question.messageId,
        userVersionId: question.versionId
      };
    }

    const selection = this.repository.selection(tx, input.noteId);

    if (!selection) throw featureErrors.notFound('Note is unavailable');

    if (selection.revision !== input.expectedSelectionRevision)
      throw featureErrors.invalidInput('Note selection changed');

    this.prepare(tx, input.noteId);
    const question = post();
    const receipt = this.explicit(tx, input, { ...intent, throughMessageId: question.id });

    this.automaticConversion(tx, question);

    return { ...receipt, userMessageId: question.id, userVersionId: question.activeVersionId! };
  }

  setMessageKind(tx: Transaction, input: SetMessageKindInput) {
    if (!this.authoring.questionVersion(tx, input))
      throw featureErrors.invalidInput('Question version is unavailable');

    this.authoring.classifyQuestion(tx, input, 'manual');

    if (input.kind === 'question') this.answerQuestion(tx, input);

    return this.message(tx, input.messageId);
  }

  answerQuestion(tx: Transaction, input: QuestionVersionInput) {
    const current = this.authoring.questionVersion(tx, input);

    if (
      current?.row.question_kind !== 'question' ||
      current.row.question_version_id !== input.expectedActiveVersionId
    )
      throw featureErrors.invalidInput('Message is not a question');

    const retained = this.state.answerForVersion(tx, input.expectedActiveVersionId);

    if (retained) {
      const answer = this.state.replyContext(tx, retained.request_id);

      if (answer.version?.status === 'complete' || !this.retryable(tx, retained.request_id))
        return replyRequestSchema.parse(answer.result);

      if (answer.version && answer.target) this.retire(tx, answer.target, answer.version);
    }

    const requestId = crypto.randomUUID();
    const context = this.context.captureContext(
      tx,
      {
        noteId: current.row.note_id,
        threadRoot: current.row.thread_root ?? undefined,
        throughMessageId: input.messageId,
        intentKey: requestId,
        instruction: '',
        preferences: {}
      },
      requestId,
      true
    );
    const receipt = this.requestQuestionReply(tx, context, input);

    this.state.retainQuestionAnswer(tx, input.expectedActiveVersionId, receipt, true);

    return receipt;
  }

  private requestQuestionReply(
    tx: Transaction,
    context: RunSelectionContext,
    input: QuestionVersionInput
  ) {
    const question = context.messages.at(-1);

    if (
      question?.role !== 'user' ||
      question.messageId !== input.messageId ||
      question.versionId !== input.expectedActiveVersionId
    )
      throw featureErrors.invalidInput('Question context changed');

    return this.create(
      tx,
      { noteId: context.noteId, requestId: context.requestId, context },
      {
        messageId: question.messageId,
        origin: 'answer',
        instruction: null,
        questionVersionId: question.versionId
      }
    );
  }

  private retireTarget(tx: Transaction, message: ChatMessage) {
    for (const pending of this.state.pendingVersions(tx, message.noteId, message.id))
      this.retire(tx, pending.message, pending.version, true);
  }

  target(tx: Transaction, input: RewriteMessageInput | { origin: 'answer'; messageId: MessageId }) {
    const message = this.message(tx, input.messageId);

    this.retireTarget(tx, message);
    const requestId = crypto.randomUUID();
    const instruction = input.origin === 'answer' ? null : input.instruction?.trim() || null;

    if (input.origin === 'instruction' && !instruction)
      throw featureErrors.invalidInput('Invalid instruction');

    const context = this.context.captureContext(
      tx,
      {
        noteId: message.noteId,
        threadRoot: message.threadRoot ?? undefined,
        throughMessageId: input.origin === 'answer' ? (message.replyTo ?? undefined) : message.id,
        intentKey: requestId,
        instruction: instruction ?? '',
        preferences: {}
      },
      requestId,
      true
    );

    return this.create(
      tx,
      { noteId: message.noteId, requestId, context },
      { messageId: message.id, origin: input.origin, instruction }
    );
  }

  convert(tx: Transaction, input: ConvertMessageInput) {
    const message = this.message(tx, input.messageId);
    const strategy = this.conversion.conversionStrategy(input.strategyId);

    if (!canConvertMessage(message, input.expectedActiveVersionId, strategy.supportedInputs))
      throw featureErrors.invalidInput('No convertible content');

    const saved = this.state.retainedConversion(tx, input);

    if (saved && saved.status !== 'failed') return saved.receipt;

    if (
      message.activeVersionId !== input.expectedActiveVersionId ||
      message.versions.some((v) => v.status === 'pending' || v.status === 'writing')
    )
      throw featureErrors.invalidInput('Conversion target changed');

    if (saved) {
      this.state.setConversionStatus(tx, saved.receipt.versionId, 'pending');
      this.emit(tx, saved.receipt, 'rewrite');

      return saved.receipt;
    }

    return this.create(
      tx,
      { noteId: message.noteId, requestId: crypto.randomUUID() },
      {
        messageId: message.id,
        origin: 'convert',
        instruction: null,
        conversion: { strategyId: strategy.id, baseVersionId: input.expectedActiveVersionId }
      }
    );
  }

  automaticConversion(tx: Transaction, message: ChatMessage) {
    const prefs = this.settings.workspacePreferencesInTransaction(tx);

    if (
      prefs.textConversionMode !== 'automatic' ||
      this.repository.mode(tx, message.noteId) === NoteMode.Assistant
    )
      return;

    const version = automaticConversionInput(message);

    if (!version) return;

    try {
      if (
        canConvertMessage(
          message,
          version.id,
          this.conversion.conversionStrategy(prefs.textConversionStrategy).supportedInputs
        )
      )
        this.convert(tx, {
          messageId: message.id,
          expectedActiveVersionId: version.id,
          strategyId: prefs.textConversionStrategy
        });
    } catch (error) {
      if (!(error instanceof StudyError && error.kind === 'unsupported')) throw error;
    }
  }

  replyVersion(tx: Transaction, input: ReplyVersionInput): ReplyVersion {
    const version = this.state.versionForTarget(tx, input);

    if (!version) throw featureErrors.notFound('Message version is unavailable');

    if (['typed', 'edited'].includes(version.origin)) return { state: 'manual' };

    const requestId = version.generation_request_id;

    if (!requestId) return { state: 'unavailable', requestId };

    if (generationRetired(tx, requestId)) return { state: 'retired', requestId };

    return this.provenance(
      tx,
      requestId,
      this.state.requestForVersion(tx, input.versionId),
      input.noteId
    );
  }

  private provenance(
    tx: Transaction,
    requestId: string,
    receipt: ReturnType<ReplyStateRepository['requestForVersion']>,
    noteId: NoteId
  ): ReplyVersion {
    if (receipt?.request_id !== requestId || receipt.note_id !== noteId)
      return { state: 'unavailable', requestId };

    try {
      this.replay(tx, requestId);

      return { state: 'available', requestId };
    } catch (error) {
      if (error instanceof StudyError && ['invalid_input', 'not_found'].includes(error.kind))
        return { state: 'unavailable', requestId };

      throw error;
    }
  }

  failConversion(tx: Transaction, input: ReplyRequest): boolean {
    const version = this.state.versionForTarget(tx, input);

    if (
      !version ||
      version.generation_request_id !== input.requestId ||
      version.origin !== 'convert' ||
      version.status === 'complete'
    )
      return false;

    this.state.setConversionStatus(tx, input.versionId, 'failed');

    return true;
  }

  abandonReply(tx: Transaction, input: ReplyRequest): boolean {
    const receipt = this.state.requestById(tx, input.requestId);

    if (receipt?.note_id !== input.noteId || receipt.version_id !== input.versionId) return false;

    const { target, version, result } = this.state.replyContext(tx, input.requestId);

    if (!version || version.status === 'complete') return false;

    if (
      !target ||
      target.id !== input.messageId ||
      !generationMatches(version, result, target.role)
    )
      throw featureErrors.invalidInput('Invalid reply target');

    this.state.discardPending(tx, target, version);

    return true;
  }

  private assertInputs(tx: Transaction, requestId: string) {
    const captured = this.context.findContext(tx, requestId);

    if (captured) this.context.readCapturedContext(tx, requestId);

    const guard = this.state.answerForRequest(tx, requestId);

    if (guard?.question_guard) {
      const current = this.authoring.questionVersion(tx, {
        messageId: guard.answer_message_id,
        expectedActiveVersionId: guard.version_id
      });

      if (current?.row.question_kind !== 'question')
        throw featureErrors.invalidInput('Question classification changed');
    }
  }

  snapshot(tx: Transaction, input: ReplySnapshotInput): ReplySnapshot {
    this.assertInputs(tx, input.requestId);

    return this.state.readReplySnapshot(tx, input);
  }

  publish(tx: Transaction, input: PublishReplyInput) {
    this.assertInputs(tx, input.requestId);
    const versionId = this.publication.publish(tx, this.clock.unixSeconds(), {
      ...input,
      language: this.settings.appLanguage(tx)
    });

    if (this.settings.workspacePreferencesInTransaction(tx).autoTitleNotes)
      this.titles.scheduleAutomaticTitle(
        tx,
        this.state.replyContext(tx, input.requestId).row.note_id
      );

    return versionId;
  }
}
