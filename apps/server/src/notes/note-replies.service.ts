import { Injectable } from '@nestjs/common';
import { canConvertMessage, NoteMode, selectionReferenceKey, StudyError } from '@study/contracts';
import type {
  ChatMessage,
  ConvertMessageInput,
  ErrorKind,
  MessageCitation,
  MessageId,
  NoteId,
  NoteMessageSnapshot,
  PendingReplyAttachment,
  PublishReplyInput,
  ReplyRequest,
  ReplySnapshot,
  ReplyVersion,
  ReplyVersionInput,
  RunSelectionContext,
  VersionId
} from '@study/contracts';

import { Clock } from '../core/clock/clock.service.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import type { Transaction } from '../core/database/database.service.ts';
import { OutboxService } from '../core/outbox/outbox.service.ts';
import type { AgentRunOwner } from '../core/workflows/agent-progress.service.ts';
import { stringify } from '../core/workflows/schema-json.service.ts';
import { WorkflowRetirementService } from '../core/workflows/workflow-retirement.service.ts';
import { SettingsService } from '../settings/settings.service.ts';
import { SourcesService } from '../sources/sources.service.ts';
import { WorkflowsService } from '../workflows/workflows.service.ts';
import { NoteAuthoringRepository } from './note-authoring.repository.ts';
import { NoteContextService } from './note-context.service.ts';
import { NoteReplyRepository } from './note-reply.repository.ts';
import type { ReplyAttachment } from './note-reply.repository.ts';
import { NoteTitlesService } from './note-titles.service.ts';
import { NotesRepository } from './notes.repository.ts';
import {
  allowsLiteralReferences,
  answerPublicationText,
  generationMatches,
  isAnswerTarget,
  keepsOriginalSelection,
  matchesRequest,
  replyContextMatches,
  replySelectionMatches,
  replyVersionSelection
} from './support/reply-identity.ts';

export const noteReplySubscription = 'notes/reply';

type Generation = NonNullable<ReplySnapshot['generation']>;

type Target = Generation & { messageId: MessageId };

export type ReplyExecution = AgentRunOwner & { eventId: string };

type ReplyCaptureKey = { requestId: string; eventId?: string };

const invalidReplyInputs = new Set<ErrorKind>(['invalid_input', 'not_found', 'unsupported']);

type CaptureReply = {
  noteId: NoteId;
  requestId: string;
  history: NoteMessageSnapshot[];
  context?: RunSelectionContext;
};

type ReplyCitation = PublishReplyInput['citations'][number];

type ReplyTarget = NonNullable<ReturnType<NoteReplyRepository['target']>>;

type ReplyVersionRow = NonNullable<ReturnType<NoteAuthoringRepository['messageVersion']>>;

function automaticConversionVersion(message: ChatMessage) {
  const version = message.versions.find((item) => item.id === message.activeVersionId);

  if (
    version?.origin === 'typed' &&
    (version.text.includes('\n') || message.parts.some((part) => part.sourceKind === 'pdf'))
  )
    return version;
}

function historyBoundary(context: RunSelectionContext): ReplySnapshot['historyBoundary'] {
  return {
    includedMessages: context.messages.length,
    excludedMessages: context.excludedMessages,
    reason: 'note-boundary'
  };
}

function checkCitation(citation: ReplyCitation): void {
  if (
    !Number.isInteger(citation.marker) ||
    citation.marker < 1 ||
    citation.marker > 0xffff_ffff ||
    !Number.isSafeInteger(citation.blockOrdinal) ||
    citation.blockOrdinal < 0 ||
    !citation.quote.trim()
  )
    invalidPublication();
}

function unavailable(error: unknown): boolean {
  return (
    error instanceof StudyError &&
    (error.kind === 'not_found' || error.kind === 'invalid_input' || error.kind === 'cancelled')
  );
}

function invalidPublication(): never {
  throw new StudyError('invalid_input', 'Invalid reply publication');
}

@Injectable()
export class NoteRepliesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly replies: NoteReplyRepository,
    private readonly notes: NotesRepository,
    private readonly authoring: NoteAuthoringRepository,
    private readonly context: NoteContextService,
    private readonly sources: SourcesService,
    private readonly settings: SettingsService,
    private readonly titles: NoteTitlesService,
    private readonly outbox: OutboxService,
    private readonly workflows: WorkflowsService,
    private readonly retirement: WorkflowRetirementService,
    private readonly clock: Clock
  ) {}

  emit(tx: Transaction, request: ReplyRequest, operation: 'reply' | 'rewrite'): void {
    this.outbox.emit(tx, {
      type: 'NoteGenerationRequested',
      eventId: crypto.randomUUID(),
      causationId: null,
      correlationId: request.requestId,
      inputVersion: 1,
      depth: 0,
      ...request,
      operation
    });
  }

  prepare(tx: Transaction, noteId: NoteId): void {
    const pending = this.replies.pending(tx, noteId);

    if (pending.length > 100) throw new StudyError('invalid_input', 'Too many pending versions');

    for (const { message, version } of pending) {
      const row = this.replies.byVersion(tx, version.id);

      if (!row) throw new StudyError('invalid_input', 'Note already has pending work');

      try {
        this.snapshot(tx, { requestId: row.request_id });
      } catch (error) {
        if (!unavailable(error)) throw error;

        this.retirement.retire(tx, [row.request_id], ['NoteGenerationRequested']);
        this.replies.discard(tx, message, version);

        continue;
      }

      if (message.role === 'assistant' && this.retryable(tx, this.replies.read(row))) {
        this.retirement.retire(tx, [row.request_id], ['NoteGenerationRequested']);
        this.replies.discard(tx, message, version);

        continue;
      }

      throw new StudyError('invalid_input', 'Note already has pending work');
    }
  }

  retireTarget(tx: Transaction, noteId: NoteId, messageId: MessageId): void {
    for (const { message, version } of this.replies.pending(tx, noteId, messageId)) {
      if (version.generation_request_id)
        this.retirement.retire(tx, [version.generation_request_id], ['NoteGenerationRequested']);

      this.replies.discard(tx, message, version, true);
    }
  }

  retryable(tx: Transaction, receipt: ReplyRequest): boolean {
    const version = this.authoring.messageVersion(tx, receipt.versionId);

    if (version?.status === 'complete') return false;

    const runs = this.workflows.correlatedExecutions(tx, receipt.requestId);

    return (
      runs.length > 0 &&
      runs.every(
        (run) =>
          run.status === 'cancelled' || (run.status === 'completed' && run.outcome === 'failure')
      )
    );
  }

  replay(tx: Transaction, context: RunSelectionContext): ReplySnapshot {
    const row = this.replies.byRequest(tx, context.requestId);

    if (!row) throw new StudyError('not_found', 'Captured reply is unavailable');

    const snapshot = this.replies.read(row);

    this.assertAttachments(tx, snapshot, true);

    for (const target of context.inputs) this.context.assertCapturedTarget(tx, target);

    return snapshot;
  }

  capture(tx: Transaction, input: CaptureReply, target?: Target): ReplyRequest {
    const note = this.authoring.note(tx, input.noteId);

    if (!note || this.authoring.isDeleting(tx, input.noteId))
      throw new StudyError('not_found', 'Note is unavailable');

    const existing = target && this.captureTarget(tx, input.noteId, target);
    const threadRoot = this.captureThread(tx, input, existing);
    const attachments = this.captureAttachments(
      tx,
      input.history,
      target?.conversion ? null : threadRoot
    );
    const now = this.clock.unixSeconds();
    const messageId = existing?.id ?? this.createAnswerMessage(tx, input, threadRoot, now);
    const versionId = this.createVersion(tx, {
      messageId,
      requestId: input.requestId,
      existing,
      target,
      now
    });
    const request = { requestId: input.requestId, noteId: note.id, messageId, versionId };

    this.replies.insert(tx, {
      ...request,
      ...attachments,
      contextRevision: note.context_revision,
      context: input.context,
      historyBoundary: input.context && historyBoundary(input.context),
      generation: target
    });
    this.notes.touch(tx, note.id, now);

    return request;
  }

  private captureTarget(tx: Transaction, noteId: NoteId, target: Target): ReplyTarget {
    const existing = this.replies.target(tx, target.messageId);

    if (existing?.note_id !== noteId) throw new StudyError('not_found', 'Message is unavailable');

    if (target.origin === 'answer' && !isAnswerTarget(existing, target.questionVersionId))
      throw new StudyError('invalid_input', 'Answer target is unavailable');

    if (this.replies.pending(tx, noteId, target.messageId).length)
      throw new StudyError('invalid_input', 'Message already has pending work');

    return existing;
  }

  private captureThread(
    tx: Transaction,
    input: CaptureReply,
    target?: ReplyTarget
  ): ChatMessage['threadRoot'] {
    const threadRoot = target?.thread_root ?? input.context?.threadRoot ?? null;

    if (threadRoot === null) return null;

    if (!this.notes.isThreadRoot(tx, input.noteId, threadRoot))
      throw new StudyError('invalid_input', 'Invalid thread root');

    if (!target && input.history.at(-1)?.role !== 'user')
      throw new StudyError('invalid_input', 'Reply target must be a user message');

    return threadRoot;
  }

  private createAnswerMessage(
    tx: Transaction,
    input: CaptureReply,
    threadRoot: ChatMessage['threadRoot'],
    now: bigint
  ): MessageId {
    const last = input.history.at(-1);

    return this.notes.insertMessage(tx, {
      note_id: input.noteId,
      role: 'assistant',
      thread_root: threadRoot,
      reply_to: last?.role === 'user' ? last.messageId : null,
      created_at: now
    });
  }

  private createVersion(
    tx: Transaction,
    input: {
      messageId: MessageId;
      requestId: string;
      existing?: ReplyTarget;
      target?: Target;
      now: bigint;
    }
  ): VersionId {
    const { messageId, requestId, existing, target, now } = input;
    const insert = {
      message_id: messageId,
      number: this.notes.latestVersionNumber(tx, messageId) + 1n,
      origin: target?.origin ?? 'answer',
      instruction: target?.origin === 'instruction' ? target.instruction : null,
      based_on: existing?.active_version_id ?? null,
      generation_request_id: requestId,
      status: 'pending' as const,
      text: '',
      created_at: now
    };

    return keepsOriginalSelection(target)
      ? this.notes.insertVersion(tx, insert)
      : this.notes.insertSelectedVersion(tx, insert);
  }

  conversion(tx: Transaction, input: ConvertMessageInput, message: ChatMessage): ReplyRequest {
    const strategy = this.sources.conversionStrategy(input.strategyId);

    if (!canConvertMessage(message, input.expectedActiveVersionId, strategy.supportedInputs))
      throw new StudyError('invalid_input', 'No convertible content');

    const existing = this.replies
      .conversions(tx, message.id, input.expectedActiveVersionId)
      .find(({ row }) => this.replies.read(row).generation?.conversion?.strategyId === strategy.id);
    const snapshot = existing && this.replies.read(existing.row);

    if (existing && snapshot && existing.version.status !== 'failed') return requestOf(snapshot);

    if (
      message.activeVersionId !== input.expectedActiveVersionId ||
      this.replies.pending(tx, message.noteId, message.id).length
    )
      throw new StudyError('invalid_input', 'Conversion target changed or has pending work');

    if (snapshot) {
      this.assertAttachments(tx, snapshot);
      this.replies.setVersion(tx, snapshot.versionId, 'pending');
      this.emit(tx, requestOf(snapshot), 'rewrite');

      return requestOf(snapshot);
    }

    const version = message.versions.find((item) => item.id === message.activeVersionId);

    if (!version) throw new StudyError('invalid_input', 'Conversion version is unavailable');

    const result = this.capture(
      tx,
      {
        noteId: message.noteId,
        requestId: crypto.randomUUID(),
        history: [
          { messageId: message.id, versionId: version.id, role: message.role, text: version.text }
        ]
      },
      {
        messageId: message.id,
        origin: 'convert',
        instruction: null,
        conversion: { strategyId: strategy.id, baseVersionId: version.id }
      }
    );

    this.emit(tx, result, 'rewrite');

    return result;
  }

  scheduleConversion(tx: Transaction, message: ChatMessage, strategyId: string): void {
    if (this.authoring.note(tx, message.noteId)?.mode === 'assistant') return;

    const version = automaticConversionVersion(message);

    if (!version) return;

    try {
      const strategy = this.sources.conversionStrategy(strategyId);

      if (canConvertMessage(message, version.id, strategy.supportedInputs))
        this.conversion(
          tx,
          { messageId: message.id, expectedActiveVersionId: version.id, strategyId },
          message
        );
    } catch (error) {
      if (!(error instanceof StudyError) || error.kind !== 'unsupported') throw error;
    }
  }

  snapshot(tx: Transaction, input: ReplyCaptureKey): ReplySnapshot {
    this.assertGenerationEvent(tx, input);
    const { snapshot, note, target, version } = this.details(tx, input.requestId);

    if (!replyContextMatches(snapshot, note) || !replySelectionMatches(target, version, snapshot))
      throw new StudyError('invalid_input', 'Reply request is stale');

    this.assertAttachments(tx, snapshot);

    return replySnapshot(snapshot);
  }

  readiness(tx: Transaction, input: ReplyCaptureKey): PendingReplyAttachment[] {
    return (this.snapshot(tx, input).pendingAttachments ?? []).filter(
      (part) => !this.readyPart(tx, part)
    );
  }

  seal(tx: Transaction, input: ReplyCaptureKey): ReplySnapshot {
    const snapshot = this.snapshot(tx, input);

    if (!snapshot.pendingAttachments?.length) return snapshot;

    const { pendingAttachments, ...rest } = snapshot;
    const ready = pendingAttachments.map((part) => {
      const attachment = this.readyPart(tx, part);

      if (!attachment) throw new StudyError('invalid_input', 'Attachment document is not ready');

      return { messageId: part.messageId, attachment };
    });
    const sealed = {
      ...rest,
      messages: snapshot.messages.map((message) => ({
        ...message,
        attachments: [
          ...message.attachments,
          ...ready
            .filter((item) => item.messageId === message.messageId)
            .map((item) => item.attachment)
        ].sort((a, b) => (a.partId < b.partId ? -1 : 1))
      }))
    };

    this.replies.save(tx, sealed);
    this.replies.retainSources(tx, sealed);

    return sealed;
  }

  settle(tx: Transaction, input: ReplyRequest, conversion: boolean): boolean {
    const row = this.replies.byRequest(tx, input.requestId);

    if (!row || row.note_id !== input.noteId || row.version_id !== input.versionId) return false;

    const owned = this.ownedVersion(tx, input);

    if (!owned || owned.version.status === 'complete') return false;

    const { target, version } = owned;

    if (!generationMatches(version, this.replies.read(row), target.role)) return false;

    if (conversion) {
      if (version.origin !== 'convert') return false;

      this.replies.setVersion(tx, version.id, 'failed');
    } else this.replies.discard(tx, target, version);

    return true;
  }

  settleFailure(
    input: ReplyRequest & { eventId: string },
    kind: ErrorKind,
    owner: AgentRunOwner
  ): void {
    this.database.transaction(['notes'], (tx) => {
      if (this.replies.currentEventId(tx, input.requestId) !== input.eventId) return;

      this.retirement.assertActive(tx, owner);

      if (this.settle(tx, input, true)) return;

      if (this.notes.mode(tx, input.noteId) !== NoteMode.Assistant && invalidReplyInputs.has(kind))
        this.settle(tx, input, false);
    });
  }

  private assertGenerationEvent(tx: Transaction, input: ReplyCaptureKey): void {
    if (
      input.eventId !== undefined &&
      this.replies.currentEventId(tx, input.requestId) !== input.eventId
    )
      throw new StudyError('cancelled', 'Reply request has a newer generation event');
  }

  private ownedVersion(tx: Transaction, input: ReplyVersionInput) {
    const target = this.replies.target(tx, input.messageId);
    const version = this.authoring.messageVersion(tx, input.versionId);

    if (target?.note_id === input.noteId && version?.message_id === input.messageId)
      return { target, version };
  }

  provenance(tx: Transaction, input: ReplyVersionInput): ReplyVersion {
    const owned = this.ownedVersion(tx, input);

    if (!owned) throw new StudyError('not_found', 'Message version is unavailable');

    const version = owned.version;

    if (version.origin === 'typed' || version.origin === 'edited') return { state: 'manual' };

    return this.capturedProvenance(tx, input, version);
  }

  private capturedProvenance(
    tx: Transaction,
    input: ReplyVersionInput,
    version: ReplyVersionRow
  ): ReplyVersion {
    const row = this.replies.byVersion(tx, input.versionId);
    const requestId = version.generation_request_id ?? row?.request_id ?? null;

    if (!requestId) return { state: 'unavailable', requestId };

    if (this.authoring.generationRetired(tx, requestId)) return { state: 'retired', requestId };

    const available = row && this.provenanceAvailable(tx, row, { noteId: input.noteId, requestId });

    return { state: available ? 'available' : 'unavailable', requestId };
  }

  private provenanceAvailable(
    tx: Transaction,
    row: NonNullable<ReturnType<NoteReplyRepository['byVersion']>>,
    input: Pick<ReplyRequest, 'noteId' | 'requestId'>
  ): boolean {
    if (row.note_id !== input.noteId || row.request_id !== input.requestId) return false;

    const snapshot = this.replies.read(row);

    try {
      this.context.readCapturedContext(tx, snapshot.requestId);
      this.assertAttachments(tx, snapshot, true);

      return true;
    } catch (error) {
      if (!unavailable(error)) throw error;

      return false;
    }
  }

  publish(input: PublishReplyInput, owner?: ReplyExecution): VersionId {
    return this.database.transaction(['notes'], (tx) => {
      if (owner) {
        this.retirement.assertActive(tx, owner);
        this.assertGenerationEvent(tx, { requestId: input.requestId, eventId: owner.eventId });
      }

      return this.publishInTransaction(tx, input);
    });
  }

  private publishInTransaction(tx: Transaction, input: PublishReplyInput): VersionId {
    const { snapshot, note, target, version } = this.details(tx, input.requestId);

    if (!input.text.trim() || [...input.text].length > 100_000) return invalidPublication();

    const payload = stringify(input);

    if (version.status === 'complete') {
      if (snapshot.publication !== payload || version.text !== snapshot.publicationText)
        return invalidPublication();

      return version.id;
    }

    this.assertPublishable(tx, { snapshot, note, target, version });

    const citations = this.citations(
      tx,
      snapshot,
      input,
      allowsLiteralReferences(snapshot, note.mode)
    );
    const published = answerPublicationText(snapshot, {
      ...input,
      language: this.settings.appLanguage(tx)
    });

    if ([...published].length > 100_000) return invalidPublication();

    this.completePublication(tx, snapshot, target, version, {
      payload,
      text: published,
      citations
    });

    return version.id;
  }

  private assertPublishable(
    tx: Transaction,
    { snapshot, note, target, version }: ReturnType<NoteRepliesService['details']>
  ): void {
    if (
      !replyContextMatches(snapshot, note) ||
      !replyVersionSelection(target, version, snapshot) ||
      version.status !== 'pending' ||
      snapshot.pendingAttachments?.length
    )
      invalidPublication();

    this.assertAttachments(tx, snapshot);
  }

  private completePublication(
    tx: Transaction,
    snapshot: ReplySnapshot,
    target: ReplyTarget,
    version: ReplyVersionRow,
    publication: { payload: string; text: string; citations: MessageCitation[] }
  ): void {
    this.replies.setVersion(tx, version.id, 'complete', publication.text);
    this.notes.insertCitations(tx, version.id, publication.citations);
    const conversion = snapshot.generation?.conversion;

    if (
      snapshot.generation?.questionVersionId ||
      (conversion && target.active_version_id === conversion.baseVersionId)
    )
      this.notes.updateMessage(tx, target.id, { active_version_id: version.id });

    this.replies.save(tx, {
      ...snapshot,
      publication: publication.payload,
      publicationText: publication.text
    });
    this.notes.touch(tx, snapshot.noteId, this.clock.unixSeconds());

    if (this.settings.workspacePreferencesInTransaction(tx).autoTitleNotes)
      this.titles.scheduleAutomaticTitle(tx, snapshot.noteId);
  }

  private details(tx: Transaction, requestId: string) {
    const row = this.requireRequest(tx, requestId);
    const snapshot = this.replies.read(row);
    const note = this.authoring.note(tx, row.note_id);
    const owned = this.ownedVersion(tx, snapshot);

    if (!note || !owned || !matchesRequest(snapshot, row))
      throw new StudyError('invalid_input', 'Reply request identity changed');

    const { target, version } = owned;

    if (
      (version.generation_request_id ?? requestId) !== requestId ||
      !generationMatches(version, snapshot, target.role)
    )
      throw new StudyError('invalid_input', 'Reply generation identity changed');

    this.authoring.assertQuestionAnswer(tx, requestId);

    if (snapshot.context) this.context.readCapturedContext(tx, requestId);

    return { snapshot, note, target, version };
  }

  private requireRequest(tx: Transaction, requestId: string) {
    const row = this.replies.byRequest(tx, requestId);

    if (
      !row ||
      this.authoring.generationRetired(tx, requestId) ||
      this.authoring.isDeleting(tx, row.note_id)
    )
      throw new StudyError('not_found', 'Reply request is unavailable');

    return row;
  }

  private captureAttachments(
    tx: Transaction,
    history: NoteMessageSnapshot[],
    threadRoot: ChatMessage['threadRoot']
  ) {
    let count = 0;
    const pending: PendingReplyAttachment[] = [];
    const messages = history.map((message, index) => {
      const parts = this.replies.parts(tx, message.messageId);

      count += parts.length;

      if (parts.length > 20 || count > 50)
        throw new StudyError('invalid_input', 'Reply context has too many attachments');

      const selected =
        index === 0 && threadRoot !== null ? parts.filter((part) => part.id === threadRoot) : parts;
      const attachments = selected.flatMap((part) => {
        const captured =
          part.source_id === null ? undefined : this.replies.attachment(tx, part.source_id);

        if (!captured)
          throw new StudyError('invalid_input', 'Attachment processing is unavailable');

        const { source, state } = captured;
        const input = {
          partId: part.id,
          sourceId: source.id,
          sourceName: part.source_name,
          projectId: source.project_id,
          messageId: message.messageId,
          inputRevision: state.revision,
          requestId: state.request_id
        };
        const ready = this.readyPart(tx, input);

        if (ready) return [ready];

        pending.push(input);

        return [];
      });

      return { ...message, attachments };
    });

    return { messages, pendingAttachments: pending.length ? pending : undefined };
  }

  private readyPart(tx: Transaction, part: PendingReplyAttachment): ReplyAttachment | undefined {
    const captured = this.replies.attachment(tx, part.sourceId);

    if (
      !captured ||
      captured.source.project_id !== part.projectId ||
      captured.state.request_id !== part.requestId ||
      captured.state.revision !== part.inputRevision ||
      this.replies.sourceFailed(tx, part)
    )
      throw new StudyError('invalid_input', 'Captured attachment processing is unavailable');

    const state = captured.state;

    if (state.document_id === null || state.published_request_id !== part.requestId) return;

    const attachment = {
      partId: part.partId,
      sourceId: part.sourceId,
      sourceName: part.sourceName,
      projectId: part.projectId,
      revision: part.inputRevision,
      snapshotId: state.document_id
    };

    this.sources.extractionInTransaction(tx, attachment);

    return attachment;
  }

  private assertAttachments(tx: Transaction, snapshot: ReplySnapshot, immutable = false): void {
    this.replies.assertSources(tx, snapshot);

    for (const message of snapshot.messages)
      for (const attachment of message.attachments) {
        this.sources.extractionInTransaction(tx, attachment);

        if (
          !immutable &&
          this.replies.attachment(tx, attachment.sourceId)?.source.project_id !==
            attachment.projectId
        )
          throw new StudyError('invalid_input', 'Captured attachment is unavailable');
      }

    for (const part of snapshot.pendingAttachments ?? []) this.readyPart(tx, part);
  }

  private citations(
    tx: Transaction,
    snapshot: ReplySnapshot,
    input: PublishReplyInput,
    literal: boolean
  ): MessageCitation[] {
    if (literal) return input.citations.length ? invalidPublication() : [];

    const references = new Set(
      Array.from(input.text.matchAll(/\[(\d+)\]/g), (match) => Number(match[1]))
    );
    const markers = new Set(input.citations.map((citation) => citation.marker));

    if (
      markers.size !== input.citations.length ||
      references.size !== markers.size ||
      [...references].some((marker) => !markers.has(marker))
    )
      return invalidPublication();

    return input.citations.map((citation) => {
      checkCitation(citation);
      const sourceId = citation.input.kind === 'source' ? citation.input.sourceId : null;

      if (citation.sourceId !== sourceId) return invalidPublication();

      return citation.selectedRange
        ? this.selectedCitation(snapshot, citation, citation.selectedRange)
        : this.attachmentCitation(tx, snapshot, citation);
    });
  }

  private selectedCitation(
    snapshot: ReplySnapshot,
    citation: ReplyCitation,
    range: NonNullable<ReplyCitation['selectedRange']>
  ): MessageCitation {
    const key = selectionReferenceKey(citation.input);
    const selected = snapshot.context?.inputs.find(
      (item) => item.snapshotId === citation.documentId && selectionReferenceKey(item.input) === key
    );
    const excerpt = selected?.excerpts.find(
      (item) =>
        item.blockId === range.blockId &&
        item.blockOrdinal === citation.blockOrdinal &&
        item.start === range.start &&
        item.end === range.end &&
        item.text.includes(citation.quote)
    );

    if (!selected || !excerpt) return invalidPublication();

    return {
      marker: citation.marker,
      input: citation.input,
      sourceId: citation.sourceId,
      sourceName: selected.name,
      documentId: citation.documentId,
      blockId: excerpt.blockId,
      rangeStart: range.start,
      rangeEnd: range.end,
      anchor: excerpt.anchor,
      quote: citation.quote
    };
  }

  private attachmentCitation(
    tx: Transaction,
    snapshot: ReplySnapshot,
    citation: ReplyCitation
  ): MessageCitation {
    const input = citation.input;

    if (input.kind !== 'source') return invalidPublication();

    const attachment = snapshot.messages
      .flatMap((message) => message.attachments)
      .find(
        (part) =>
          part.sourceId === input.sourceId &&
          part.snapshotId === citation.documentId &&
          part.revision === input.revision &&
          part.snapshotId === input.snapshotId
      );

    if (!attachment) return invalidPublication();

    const block = this.sources.extractionInTransaction(tx, attachment).document.blocks[
      citation.blockOrdinal
    ];

    if (!block?.text.includes(citation.quote)) return invalidPublication();

    return {
      marker: citation.marker,
      input,
      sourceId: citation.sourceId,
      sourceName: attachment.sourceName,
      documentId: citation.documentId,
      blockId: block.id,
      anchor: block.anchor,
      quote: citation.quote
    };
  }
}

function requestOf({ requestId, noteId, messageId, versionId }: ReplyRequest): ReplyRequest {
  return { requestId, noteId, messageId, versionId };
}

function replySnapshot({
  publication: _publication,
  publicationText: _text,
  ...snapshot
}: ReturnType<NoteReplyRepository['read']>): ReplySnapshot {
  return snapshot;
}
