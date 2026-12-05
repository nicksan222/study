import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import {
  citedMarkers,
  NoteMode as NoteModes,
  notebookBodyCaptureKey,
  renumberCitations,
  StudyError,
  validateCitations
} from '@study/contracts';
import type {
  AttachMaterialInput,
  ApplyProposalInput,
  ArchivedNoteItem,
  AskInput,
  AskResult,
  AssistantAskInput,
  AssistantChatStart,
  AssistantChats,
  AssistantChatsInput,
  AssistantCompactionInput,
  AssistantCompactionPlan,
  AssistantContext,
  AssistantContextInput,
  AssistantMemory,
  AssistantNoteInput,
  AssistantToolIntent,
  AssistantToolReceipt,
  AssistantToolResult,
  CaptureNoteContext,
  CaptureStudyEvidenceInput,
  ChatMessage,
  ContentInput,
  ConvertMessageInput,
  CountNotesInput,
  CreateNoteInput,
  CreateUntitledNoteInput,
  EditMessageInput,
  ErrorKind,
  JsonValue,
  KeepProposalInput,
  MergeNotesInput,
  MessageId,
  MessageIdInput,
  MessageVersionCitations,
  Note,
  NoteArchiveInput,
  NoteAssistantInput,
  NoteBody,
  NoteBodyInput,
  NoteDeletion,
  NoteContextIntent,
  NoteId,
  NoteIdInput,
  NoteMode,
  NotePage,
  NotePageInput,
  NoteSelection,
  NoteSelectionInput,
  PartId,
  NoteSummaries,
  NoteWorkInput,
  NoteWorkPage,
  PageTransformContext,
  PageVersionId,
  PendingReplyAttachment,
  PostMessageInput,
  ProjectId,
  ProposalOutcome,
  PublishReplyInput,
  PublishTitleInput,
  QuestionClassification,
  QuestionKind,
  QuestionVersionInput,
  ReanswerInput,
  RenameNoteInput,
  ReplyRequest,
  ReplyRequestInput,
  ReplySnapshot,
  ReplySnapshotInput,
  ReplyVersion,
  ReplyVersionInput,
  ResolvedContentInput,
  RewriteMessageInput,
  RunSelectionContext,
  SaveNoteBodyInput,
  SetActiveVersionInput,
  SetMessageKindInput,
  SetNoteItemArchived,
  StudyNotesRequest,
  ThreadInput,
  ThreadPage,
  TitleRequest,
  TitleSnapshot,
  TitleSnapshotInput,
  TransformKey,
  TransformPublication,
  TransformRequest,
  TransformSnapshot,
  TransformSuggestionInput,
  UpdateMessageDescriptionInput,
  UpdateNoteSelection,
  VersionId,
  WorkflowEvent,
  WorkflowEventType
} from '@study/contracts';
import { mentionLabel, text } from '@study/localization';

import { Clock } from '../core/clock/clock.service.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import type { Transaction } from '../core/database/database.service.ts';
import { OutboxService } from '../core/outbox/outbox.service.ts';
import type { AgentRunOwner } from '../core/workflows/agent-progress.service.ts';
import { stringify } from '../core/workflows/schema-json.service.ts';
import { WorkflowRetirementService } from '../core/workflows/workflow-retirement.service.ts';
import { PagesService } from '../pages/pages.service.ts';
import type { TransformRetry } from '../pages/pages.service.ts';
import { RecordingsService } from '../recordings/recordings.service.ts';
import { SettingsService } from '../settings/settings.service.ts';
import { SourcesService } from '../sources/sources.service.ts';
import { NoteAssistantService } from './note-assistant.service.ts';
import { NoteContextService } from './note-context.service.ts';
import { NoteMergeRepository } from './note-merge.repository.ts';
import type { MergedLinks } from './note-merge.repository.ts';
import { NoteOverviewService } from './note-overview.service.ts';
import { NotePagesService } from './note-pages.service.ts';
import { NoteQuestionsService } from './note-questions.service.ts';
import { NoteRecordingPostsRepository } from './note-recording-posts.repository.ts';
import type { RecordingMessageInput } from './note-recording-posts.repository.ts';
import { noteReplySubscription, NoteRepliesService } from './note-replies.service.ts';
import type { ReplyExecution } from './note-replies.service.ts';
import { NoteReplyRepository } from './note-reply.repository.ts';
import type { ReplyWake, ReplyWakesInput } from './note-reply.repository.ts';
import { NoteTitlesService } from './note-titles.service.ts';
import { NotesRepository } from './notes.repository.ts';
import { requireNote } from './notes.repository.ts';
import { SectionTitlesService } from './section-titles.service.ts';

export type NoteStudyEvidence = Extract<ContentInput, { kind: 'note' }>;

export type QuestionSnapshot = {
  text: string;
  manual: boolean;
  kind: QuestionKind | null;
  scheduled: boolean;
};

export type SectionTitleInput = { messageId: MessageId; expectedActiveVersionId: VersionId };

export type PublishSectionTitleInput = SectionTitleInput & { title: string };

export type SectionTitleSnapshot = {
  noteId: NoteId;
  text: string;
  title: string | null;
  requestEventIds: string[];
};

export type { RecordingMessageInput } from './note-recording-posts.repository.ts';

/** Links a material to a note inside the caller's transaction, as note merges require. */
export interface NoteMaterialLinks {
  attachInTransaction(tx: Transaction, input: AttachMaterialInput): unknown;
}

/**
 * Provided by the materials module as an alias of its service. Notes resolve it on demand so
 * neither module imports the other's module.
 */
export const NOTE_MATERIAL_LINKS = Symbol('NOTE_MATERIAL_LINKS');

export type NoteDeletionAttempt = { noteId: NoteId; attempt: number };

export type NoteDeletionSettlement = NoteDeletionAttempt & { errorKind: ErrorKind | null };

export type TransformSuggestionRequested = Extract<
  WorkflowEvent,
  { type: 'TransformSuggestionRequested' }
>;

const changes = ['notes'] as const;

const mergeChanges = ['notes', 'pages', 'sources', 'materials', 'recordings'] as const;

/** Archived links whose target is not also linked actively by another merged note. */
function archivedLinks<T extends { id: bigint; archivedAt: bigint | null }>(
  links: readonly T[]
): (T & { archivedAt: bigint })[] {
  const active = new Set(links.filter((link) => link.archivedAt === null).map((link) => link.id));

  return links.flatMap((link) =>
    link.archivedAt !== null && !active.has(link.id)
      ? [{ ...link, archivedAt: link.archivedAt }]
      : []
  );
}

/** Every event that may carry a deleted note's content; their correlations are retired with it. */
const deletionEventTypes: readonly WorkflowEventType[] = [
  'PageGenerationRequested',
  'PageGenerationFailed',
  'PagePublished',
  'NoteGenerationRequested',
  'NoteTitleRequested',
  'NoteSectionTitleRequested',
  'TransformSuggestionRequested',
  'NoteQuestionRequested',
  'RecordingPostRequested',
  'MaterialGenerationRequested',
  'MaterialGenerationFailed'
];

function failWith(kind: ErrorKind, message: string): never {
  throw new StudyError(kind, message);
}

function noteTitle(value: string): string {
  const title = value.trim();

  if (!title || [...title].length > 200)
    throw new StudyError('invalid_input', 'invalid note title');

  return title;
}

function textOf(value: string, allowEmpty: boolean): string {
  const trimmed = value.trim();

  if ((!trimmed && !allowEmpty) || [...trimmed].length > 100_000)
    throw new StudyError('invalid_input', 'invalid message text');

  return trimmed;
}

function requireMessage(message: ChatMessage | null): ChatMessage {
  return message ?? failWith('not_found', 'message not found');
}

function requireSelection(selection: NoteSelection | null): NoteSelection {
  return selection ?? failWith('not_found', 'Note is unavailable');
}

/**
 * Selecting `versionId` keeps the question classification when it belongs to that version or
 * was set by hand; an automatic classification of another version is dropped.
 */
function questionSelection(message: ChatMessage, versionId: VersionId) {
  const question = message.question;
  const retained =
    question !== undefined &&
    (question.versionId === versionId || question.answerVersionId === versionId);
  const carry = retained || question?.origin === 'manual';

  return {
    active_version_id: versionId,
    question_kind: carry ? question!.kind : null,
    question_origin: carry ? question!.origin : null,
    question_version_id: retained ? question!.versionId : carry ? versionId : null
  };
}

type NewNote = {
  project: ProjectId | undefined;
  title: string;
  titleSource: 'user' | 'provisional';
};

@Injectable()
export class NotesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: NotesRepository,
    private readonly clock: Clock,
    private readonly outbox: OutboxService,
    private readonly retirement: WorkflowRetirementService,
    private readonly settings: SettingsService,
    private readonly titles: NoteTitlesService,
    private readonly questions: NoteQuestionsService,
    private readonly sectionTitles: SectionTitlesService,
    private readonly overview: NoteOverviewService,
    private readonly assistant: NoteAssistantService,
    private readonly context: NoteContextService,
    private readonly replies: NoteRepliesService,
    private readonly replyRepository: NoteReplyRepository,
    private readonly recordingPosts: NoteRecordingPostsRepository,
    private readonly notePages: NotePagesService,
    private readonly merges: NoteMergeRepository,
    private readonly pages: PagesService,
    private readonly sources: SourcesService,
    private readonly modules: ModuleRef
  ) {}

  /** Copies the merged notes' history, body and links into the merged note. */
  private fillMerge(tx: Transaction, noteIds: readonly NoteId[], targetNoteId: NoteId): void {
    const recordingCopies = this.recordings().copyNotes(tx, { noteIds, targetNoteId });

    this.merges.copyMessages(tx, { noteIds, targetNoteId, recordingCopies });
    this.copyNotebookBody(tx, noteIds, targetNoteId);
    this.attachMergedLinks(tx, this.merges.links(tx, noteIds), targetNoteId);
    this.titles.requestTitleInTransaction(tx, targetNoteId);
  }

  private copyNotebookBody(tx: Transaction, noteIds: readonly NoteId[], targetNoteId: NoteId) {
    const bodies = noteIds
      .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0))
      .map((noteId) => this.bodyOf(tx, noteId));

    if (bodies.every((body) => body.versionId === null)) return;

    this.saveBodyInTransaction(tx, {
      noteId: targetNoteId,
      text: bodies
        .map((body) => body.text)
        .filter((body) => body.trim())
        .join('\n\n'),
      expectedVersionId: null
    });
  }

  private attachMergedLinks(tx: Transaction, links: MergedLinks, noteId: NoteId): void {
    for (const link of links.pages) this.pages.attachInTransaction(tx, { noteId, pageId: link.id });

    for (const link of archivedLinks(links.pages))
      this.pages.archiveNoteInTransaction(tx, {
        noteId,
        pageId: link.id,
        archivedAt: link.archivedAt
      });

    for (const link of links.sources)
      this.sources.attachInTransaction(tx, { noteId, sourceId: link.id });

    for (const link of archivedLinks(links.sources)) {
      this.sources.archiveNoteInTransaction(tx, {
        noteId,
        sourceId: link.id,
        archivedAt: link.archivedAt
      });
    }

    if (!links.materials.length) return;

    const materials = this.materialLinks();

    for (const materialId of links.materials)
      materials.attachInTransaction(tx, { noteId, materialId });
  }

  private recordings(): RecordingsService {
    return (
      this.optional<RecordingsService>(RecordingsService) ??
      failWith('internal', 'Recordings are unavailable')
    );
  }

  private materialLinks(): NoteMaterialLinks {
    return (
      this.optional<NoteMaterialLinks>(NOTE_MATERIAL_LINKS) ??
      failWith('internal', 'Material link participant is unavailable')
    );
  }

  private optional<T>(token: symbol | (abstract new (...args: never[]) => T)): T | undefined {
    try {
      return this.modules.get<T>(token, { strict: false });
    } catch {
      return undefined;
    }
  }

  private createNote(tx: Transaction, input: NewNote): Note {
    if (input.project !== undefined && !this.repository.projectExists(tx, input.project))
      throw new StudyError('not_found', 'Collection not found');

    const timestamp = this.clock.unixSeconds();

    if (input.titleSource === 'provisional') {
      const draft = this.repository.reusableDraft(tx);

      if (draft) {
        this.repository.setProject(tx, draft.id, input.project);

        return this.repository.retitle(tx, draft.id, input.title, timestamp);
      }
    }

    const row = this.repository.insert(
      tx,
      { title: input.title, titleSource: input.titleSource, mode: NoteModes.Notebook },
      timestamp
    );

    if (input.project !== undefined) this.repository.setProject(tx, row.id, input.project);

    return this.repository.presentRow(tx, row);
  }

  private requireNotebook(tx: Transaction, id: NoteId): void {
    if (this.repository.mode(tx, id) !== NoteModes.Notebook)
      throw new StudyError('not_found', 'Notebook note not found');
  }

  private assertAvailable(tx: Transaction, id: NoteId): void {
    if (!this.repository.find(tx, id) || this.repository.isDeleting(tx, id))
      throw new StudyError('not_found', 'Note is unavailable');
  }

  private assertThreadRoot(tx: Transaction, noteId: NoteId, threadRoot: PartId): void {
    if (!this.repository.isThreadRoot(tx, noteId, threadRoot))
      throw new StudyError('invalid_input', 'invalid thread root');
  }

  private bodyOf(tx: Transaction, noteId: NoteId): NoteBody {
    this.assertAvailable(tx, noteId);
    this.requireNotebook(tx, noteId);
    const body = this.repository.notebookBody(tx, noteId);

    return body
      ? { text: body.text, versionId: body.versionId }
      : { text: this.repository.notebookBodyFallback(tx, noteId), versionId: null };
  }

  private saveBodyInTransaction(tx: Transaction, input: SaveNoteBodyInput): NoteBody {
    const current = this.bodyOf(tx, input.noteId);

    if (current.text === input.text) return current;

    if (current.versionId !== input.expectedVersionId)
      throw new StudyError('invalid_input', 'Notebook body version changed');

    const timestamp = this.clock.unixSeconds();
    const messageId =
      this.repository.notebookBody(tx, input.noteId)?.messageId ??
      this.repository.insertMessage(tx, {
        note_id: input.noteId,
        role: 'user',
        capture_key: notebookBodyCaptureKey,
        created_at: timestamp
      });
    const versionId = this.repository.insertSelectedVersion(tx, {
      message_id: messageId,
      number: this.repository.latestVersionNumber(tx, messageId) + 1n,
      origin: current.versionId === null ? 'typed' : 'edited',
      status: 'complete',
      text: input.text,
      based_on: current.versionId,
      created_at: timestamp
    });

    this.repository.touch(tx, input.noteId, timestamp);

    return { text: input.text, versionId };
  }

  /** A repeated capture returns the message it created; a conflicting one is rejected. */
  private capturedReplay(tx: Transaction, input: PostMessageInput): ChatMessage | null {
    if (input.captureKey === undefined) return null;

    if (input.captureKey === notebookBodyCaptureKey)
      throw new StudyError('invalid_input', 'Capture key is reserved for the notebook body');

    if (input.requestReply !== false || (input.sourceIds?.length ?? 0) > 0)
      throw new StudyError('invalid_input', 'capture keys require a text-only note');

    const id = this.repository.capturedMessage(tx, input.noteId, input.captureKey);

    if (id === null) return null;

    const existing = requireMessage(this.repository.message(tx, id));

    this.assertCaptureMatches(existing, input);

    return existing;
  }

  private assertCaptureMatches(existing: ChatMessage, input: PostMessageInput): void {
    if (
      existing.format !== (input.format ?? 'text') ||
      existing.threadRoot !== (input.threadRoot ?? null) ||
      existing.versions[0]?.text !== input.text.trim()
    )
      throw new StudyError('invalid_input', 'Capture key already belongs to another note');
  }

  private editInTransaction(tx: Transaction, input: EditMessageInput): ChatMessage {
    const message = requireMessage(this.repository.message(tx, input.messageId));

    if (
      input.expectedActiveVersionId !== undefined &&
      message.activeVersionId !== input.expectedActiveVersionId
    )
      throw new StudyError('invalid_input', 'active message version changed');

    const edited = textOf(input.text, false);
    const markers = citedMarkers(edited);
    const kept = message.citations.filter((citation) => markers.includes(citation.marker));

    validateCitations(kept);
    const timestamp = this.clock.unixSeconds();
    const versionId = this.repository.insertVersion(tx, {
      message_id: message.id,
      number: this.repository.latestVersionNumber(tx, message.id) + 1n,
      origin: 'edited',
      status: 'complete',
      text: renumberCitations(
        edited,
        markers,
        kept.map((citation) => citation.marker)
      ),
      based_on: message.activeVersionId,
      created_at: timestamp
    });

    this.repository.insertCitations(
      tx,
      versionId,
      kept.map((citation, index) => ({ ...citation, marker: index + 1 }))
    );
    this.repository.updateMessage(tx, message.id, questionSelection(message, versionId));
    this.repository.touch(tx, message.noteId, timestamp);

    const updated = requireMessage(this.repository.message(tx, message.id));

    this.questions.scheduleQuestion(tx, updated, true);
    this.sectionTitles.scheduleSectionTitle(tx, updated);

    return updated;
  }

  private emitDeletion(tx: Transaction, operationId: string, noteId: NoteId, attempt: number) {
    this.outbox.emit(tx, {
      type: 'NoteDeletionRequested',
      eventId: `${operationId}/${attempt}`,
      causationId: null,
      correlationId: operationId,
      inputVersion: 1,
      depth: 0,
      noteId,
      attempt
    });
  }

  private settle(tx: Transaction, input: NoteDeletionSettlement): NoteDeletion {
    const current =
      this.repository.deletion(tx, input.noteId) ??
      failWith('not_found', 'Deletion is unavailable');

    if (current.status === 'completed' || current.attempt !== input.attempt) return current;

    this.repository.updateDeletion(
      tx,
      input.noteId,
      input.errorKind === null
        ? { status: 'completed', error_kind: null, completed_at: this.clock.unixSeconds() }
        : { status: 'failed', error_kind: input.errorKind }
    );

    return this.repository.deletion(tx, input.noteId)!;
  }

  body(input: NoteBodyInput): NoteBody {
    return this.database.read((tx) => this.bodyOf(tx, input.noteId));
  }

  saveBody(input: SaveNoteBodyInput): NoteBody {
    return this.database.transaction(changes, (tx) => this.saveBodyInTransaction(tx, input));
  }

  count(input: CountNotesInput): bigint {
    return this.database.read((tx) => this.repository.count(tx, input.project));
  }

  /** Merges notebooks into a new note once per intent, archiving the originals. */
  async mergeNotes(input: MergeNotesInput): Promise<Note> {
    return this.database.transaction(mergeChanges, (tx) => {
      const result = this.merges.merge(tx, input, this.clock.unixSeconds());

      if (result.created) this.fillMerge(tx, input.noteIds, result.id);

      return requireNote(this.repository.find(tx, result.id));
    });
  }

  newAssistantNote(input: AssistantChatStart): Note {
    return this.assistant.newAssistantNote(input);
  }

  assistantChats(input: AssistantChatsInput): AssistantChats {
    return this.assistant.assistantChats(input);
  }

  assistantContext(input: AssistantContextInput): AssistantContext {
    return this.assistant.assistantContext(input);
  }

  suggestTransformField(input: TransformSuggestionInput): Promise<string> {
    return this.notePages.suggestTransformField(input);
  }

  setMessageKind(input: SetMessageKindInput): ChatMessage {
    return this.database.transaction(changes, (tx) => {
      this.questions.setKind(tx, input);

      return requireMessage(this.repository.message(tx, input.messageId));
    });
  }

  answerQuestion(input: QuestionVersionInput): ReplyRequest {
    return this.database.transaction(changes, (tx) => this.questions.answer(tx, input));
  }

  noteWork(input: NoteWorkInput): NoteWorkPage {
    return this.overview.noteWork(input);
  }

  noteSummaries(): NoteSummaries {
    return this.overview.noteSummaries();
  }

  ask(input: AskInput): AskResult {
    const sourceIds = input.sourceIds ?? [];
    const intent = {
      noteId: input.noteId,
      threadRoot: input.threadRoot,
      intentKey: input.intentKey,
      instruction: input.instruction ?? '',
      preferences: input.preferences ?? {},
      askDigest: new Bun.CryptoHasher('sha256')
        .update(
          stringify({
            text: input.text.trim(),
            sourceIds,
            expectedSelectionRevision: input.expectedSelectionRevision
          })
        )
        .digest('hex')
    };

    return this.database.transaction(['notes', 'sources'], (tx) => {
      const existing = this.context.findIntent(tx, intent);

      if (existing) {
        const answer = this.replies.replay(tx, existing);
        const user = existing.messages.find((item) => item.messageId === existing.throughMessageId);

        if (!user || user.role !== 'user')
          throw new StudyError('not_found', 'Captured ask is unavailable');

        return {
          ...replyRequest(answer),
          userMessageId: user.messageId,
          userVersionId: user.versionId
        };
      }

      const selection = requireSelection(this.repository.selection(tx, input.noteId));

      if (selection.revision !== input.expectedSelectionRevision)
        throw new StudyError('invalid_input', 'Note selection changed');

      this.replies.prepare(tx, input.noteId);
      const message = this.postMessageInTransaction(tx, {
        noteId: input.noteId,
        text: input.text,
        threadRoot: input.threadRoot,
        sourceIds,
        requestReply: false
      });
      const result = this.captureReply(tx, { ...intent, throughMessageId: message.id });

      this.questions.retainExplicitAnswer(tx, message, result);
      this.scheduleConversion(tx, message);

      return { ...result, userMessageId: message.id, userVersionId: message.activeVersionId! };
    });
  }

  replyVersion(input: ReplyVersionInput): ReplyVersion {
    return this.database.read((tx) => this.replies.provenance(tx, input));
  }

  archivedItems(input: NoteArchiveInput): ArchivedNoteItem[] {
    return this.database.read((tx) => {
      this.assertAvailable(tx, input.noteId);

      return this.repository.archivedItems(tx, input.noteId);
    });
  }

  setItemArchived(input: SetNoteItemArchived): void {
    this.database.transaction(changes, (tx) => {
      this.assertAvailable(tx, input.noteId);
      const timestamp = this.clock.unixSeconds();

      if (input.target.kind !== 'message')
        throw new StudyError('unsupported', 'Archiving pages and sources is unsupported');

      if (
        !this.repository.setMessageArchived(
          tx,
          input.noteId,
          input.target.id,
          input.archived ? timestamp : null
        )
      )
        throw new StudyError('not_found', 'Note item is unavailable');

      this.repository.bumpArchiveRevisions(tx, input.noteId, timestamp);
    });
  }

  noteSelection(input: NoteSelectionInput): NoteSelection {
    return this.database.read((tx) =>
      requireSelection(this.repository.selection(tx, input.noteId))
    );
  }

  updateNoteSelection(input: UpdateNoteSelection): NoteSelection {
    return this.database.transaction(changes, (tx) => {
      const current = requireSelection(this.repository.selection(tx, input.noteId));

      if (current.revision !== input.expectedRevision)
        throw new StudyError('invalid_input', 'Note selection changed');

      const next = { revision: current.revision + 1n, targets: input.targets };

      this.repository.updateSelection(tx, input.noteId, next);

      return next;
    });
  }

  captureStudyEvidence(input: CaptureStudyEvidenceInput): NoteStudyEvidence {
    return this.notePages.captureStudyEvidence(input);
  }

  captureNoteContext(input: CaptureNoteContext): RunSelectionContext {
    return this.context.captureNoteContext(input);
  }

  inspectNoteContext(input: ReplySnapshotInput): RunSelectionContext {
    return this.context.inspectNoteContext(input);
  }

  noteContext(input: ReplySnapshotInput): RunSelectionContext {
    return this.context.noteContext(input);
  }

  replySnapshot(input: ReplySnapshotInput): ReplySnapshot {
    return this.database.read((tx) => this.replies.snapshot(tx, input));
  }

  createUntitledNote(input: CreateUntitledNoteInput): Note {
    const initial = input.initialMessage;

    if (initial?.notebookBody && (!initial.text.trim() || (initial.sourceIds?.length ?? 0) > 0))
      throw new StudyError('invalid_input', 'An initial notebook body requires text only');

    return this.database.transaction(changes, (tx) => {
      const note = this.createNote(tx, {
        project: input.project,
        title: text(this.settings.appLanguage(tx), 'NewNote'),
        titleSource: 'provisional'
      });

      if (initial?.notebookBody)
        this.saveBodyInTransaction(tx, {
          noteId: note.id,
          text: initial.text,
          expectedVersionId: null
        });
      else if (initial) {
        const message = this.postMessageInTransaction(tx, {
          noteId: note.id,
          text: initial.text,
          ...(initial.sourceIds ? { sourceIds: initial.sourceIds } : {}),
          requestReply: false
        });

        this.scheduleConversion(tx, message);
      }

      if (initial && this.settings.workspacePreferencesInTransaction(tx).autoTitleNotes)
        this.titles.scheduleAutomaticTitle(tx, note.id);

      return requireNote(this.repository.find(tx, note.id));
    });
  }

  requestTitle(input: ReplyRequestInput): TitleRequest {
    return this.titles.requestTitle(input.noteId);
  }

  requestReply(input: ReplyRequestInput): ReplyRequest {
    return this.database.transaction(changes, (tx) => this.requestReplyInTransaction(tx, input));
  }

  private requestReplyInTransaction(
    tx: Transaction,
    input: ReplyRequestInput,
    throughMessageId?: MessageId
  ): ReplyRequest {
    const intent = {
      noteId: input.noteId,
      threadRoot: input.threadRoot,
      throughMessageId,
      intentKey: input.intentKey ?? crypto.randomUUID(),
      instruction: input.instruction ?? '',
      preferences: input.preferences ?? {}
    };
    const existing = this.context.findIntent(tx, intent);

    if (existing) return replyRequest(this.replies.replay(tx, existing));

    this.replies.prepare(tx, input.noteId);
    const result = this.captureReply(tx, intent);
    const context = this.context.readCapturedContext(tx, result.requestId);
    const last = context.messages.at(-1);

    if (last?.role === 'user')
      this.questions.retainExplicitAnswer(
        tx,
        requireMessage(this.repository.message(tx, last.messageId)),
        result
      );

    return result;
  }

  private captureReply(tx: Transaction, intent: NoteContextIntent): ReplyRequest {
    this.assertAvailable(tx, intent.noteId);
    const context = this.context.captureContext(tx, intent, crypto.randomUUID(), true);
    const request = this.replies.capture(tx, {
      noteId: intent.noteId,
      requestId: context.requestId,
      context,
      history: context.messages
    });

    this.replies.emit(tx, request, 'reply');

    return request;
  }

  private requestTarget(
    txInput: RewriteMessageInput | (ReanswerInput & { origin: 'answer' })
  ): ReplyRequest {
    return this.database.transaction(changes, (tx) => {
      const message = requireMessage(this.repository.message(tx, txInput.messageId));

      this.assertAvailable(tx, message.noteId);
      this.replies.retireTarget(tx, message.noteId, message.id);
      const requestId = crypto.randomUUID();
      const answer = txInput.origin === 'answer';
      const instruction = answer ? '' : (txInput.instruction?.trim() ?? '');

      if (txInput.origin === 'instruction' && !instruction)
        throw new StudyError('invalid_input', 'Invalid rewrite instruction');

      const context = this.context.captureContext(
        tx,
        {
          noteId: message.noteId,
          intentKey: requestId,
          instruction,
          preferences: {},
          threadRoot: message.threadRoot ?? undefined,
          throughMessageId: answer ? (message.replyTo ?? undefined) : message.id
        },
        requestId,
        true
      );
      const request = this.replies.capture(
        tx,
        {
          noteId: message.noteId,
          requestId,
          context,
          history: context.messages
        },
        { messageId: message.id, origin: txInput.origin, instruction: instruction || null }
      );

      this.replies.emit(tx, request, answer ? 'reply' : 'rewrite');

      return request;
    });
  }

  private scheduleConversion(tx: Transaction, message: ChatMessage): void {
    const preferences = this.settings.workspacePreferencesInTransaction(tx);

    if (preferences.textConversionMode === 'automatic')
      this.replies.scheduleConversion(tx, message, preferences.textConversionStrategy);
  }

  reanswer(input: ReanswerInput): ReplyRequest {
    return this.requestTarget({ ...input, origin: 'answer' });
  }

  convertMessage(input: ConvertMessageInput): ReplyRequest {
    return this.database.transaction(changes, (tx) =>
      this.replies.conversion(
        tx,
        input,
        requireMessage(this.repository.message(tx, input.messageId))
      )
    );
  }

  rewriteMessage(input: RewriteMessageInput): ReplyRequest {
    return this.requestTarget(input);
  }

  message(input: MessageIdInput): ChatMessage {
    return this.database.read((tx) => requireMessage(this.repository.message(tx, input.id)));
  }

  thread(input: ThreadInput): ThreadPage {
    return this.database.read((tx) => {
      requireNote(this.repository.find(tx, input.noteId));

      if (input.threadRoot !== undefined) this.assertThreadRoot(tx, input.noteId, input.threadRoot);

      const ids = this.repository.threadIds(tx, input);
      const first = ids[0];
      const more =
        first !== undefined &&
        ids.length === input.limit &&
        this.repository.threadIds(tx, { ...input, limit: 1, before: first }).length > 0;

      return {
        items: ids.map((id) => requireMessage(this.repository.message(tx, id))),
        next: more ? first : null
      };
    });
  }

  postMessage(input: PostMessageInput): ChatMessage {
    return this.database.transaction(['notes', 'sources'], (tx) => {
      const message = this.postMessageInTransaction(tx, input);
      const mentioned = [...input.text.matchAll(/(?:^|\s)(@[\p{L}\p{M}\p{N}_]+)/gu)].some(
        (match) => match[1]?.toLowerCase() === mentionLabel('assistant')
      );

      if (input.requestReply ?? mentioned) this.requestReplyInTransaction(tx, input, message.id);

      this.scheduleConversion(tx, message);

      if (this.settings.workspacePreferencesInTransaction(tx).autoTitleNotes)
        this.titles.scheduleAutomaticTitle(tx, input.noteId);

      return message;
    });
  }

  updateMessageDescription(input: UpdateMessageDescriptionInput): ChatMessage {
    return this.database.transaction(changes, (tx) => {
      const message = requireMessage(this.repository.message(tx, input.messageId));

      if (message.role !== 'user')
        throw new StudyError('invalid_input', 'Only user notes have editable descriptions');

      if (this.repository.isDeleting(tx, message.noteId))
        throw new StudyError('invalid_input', 'Note is being deleted');

      const description = input.description?.trim() || null;
      const current = message.description ?? null;

      if (current !== input.expectedDescription && current !== description)
        throw new StudyError('invalid_input', 'Message description changed');

      this.repository.updateMessage(tx, message.id, { description });
      this.repository.touch(tx, message.noteId, this.clock.unixSeconds());

      return requireMessage(this.repository.message(tx, message.id));
    });
  }

  editMessage(input: EditMessageInput): ChatMessage {
    return this.database.transaction(changes, (tx) => this.editInTransaction(tx, input));
  }

  deleteMessage(input: MessageIdInput): boolean {
    return this.database.transaction(changes, (tx) => {
      const message = this.repository.message(tx, input.id);

      if (!message) return false;

      this.repository.deleteMessage(tx, message.id);
      this.repository.touch(tx, message.noteId, this.clock.unixSeconds());

      return true;
    });
  }

  private requireMessageVersion(tx: Transaction, input: SetActiveVersionInput) {
    const message = requireMessage(this.repository.message(tx, input.messageId));
    const version = message.versions.find((item) => item.id === input.versionId);

    if (!version) throw new StudyError('invalid_input', 'Invalid message version');

    return { message, version };
  }

  deleteMessageVersion(input: SetActiveVersionInput): ChatMessage {
    return this.database.transaction(changes, (tx) => {
      const { message, version } = this.requireMessageVersion(tx, input);

      if (
        !version ||
        !(
          version.status === 'complete' ||
          (version.status === 'failed' && version.origin === 'convert')
        )
      )
        throw new StudyError('invalid_input', 'Invalid message version');

      const remaining = message.versions.filter(
        (v) => v.id !== version.id && v.status === 'complete'
      );
      const last = remaining.at(-1);

      if (!last)
        throw new StudyError('invalid_input', 'Delete the item to remove its final version');

      if (message.activeVersionId === version.id)
        this.repository.updateMessage(tx, message.id, questionSelection(message, last.id));

      this.repository.deleteVersion(tx, message.id, version.id);
      this.repository.touch(tx, message.noteId, this.clock.unixSeconds());

      return requireMessage(this.repository.message(tx, message.id));
    });
  }

  setActiveVersion(input: SetActiveVersionInput): ChatMessage {
    return this.database.transaction(changes, (tx) => {
      const { message, version } = this.requireMessageVersion(tx, input);

      if (version?.status !== 'complete')
        throw new StudyError('invalid_input', 'invalid message version');

      if (message.activeVersionId === version.id) return message;

      this.repository.updateMessage(tx, message.id, questionSelection(message, version.id));
      this.repository.touch(tx, message.noteId, this.clock.unixSeconds());
      const updated = requireMessage(this.repository.message(tx, message.id));

      this.questions.scheduleQuestion(tx, updated);
      this.sectionTitles.scheduleSectionTitle(tx, updated);

      return updated;
    });
  }

  rename(input: RenameNoteInput): Note {
    const title = noteTitle(input.title);

    return this.database.transaction(changes, (tx) =>
      requireNote(this.repository.rename(tx, input.id, title, this.clock.unixSeconds()))
    );
  }

  async assistantAsk(input: AssistantAskInput): Promise<AskResult> {
    const note = this.assistant.assistantNote(
      input.noteId === undefined ? {} : { id: input.noteId }
    );
    const result = this.ask({
      noteId: note.id,
      intentKey: input.intentKey,
      expectedSelectionRevision: 0n,
      text: input.text
    });

    if (note.titleSource !== 'user')
      this.rename({ id: note.id, title: [...input.text.trim()].slice(0, 80).join('') });

    return result;
  }

  noteAssistant(input: NoteAssistantInput): Note {
    return this.assistant.noteAssistant(input);
  }

  assistantNote(input: AssistantNoteInput): Note {
    return this.assistant.assistantNote(input);
  }

  get(input: NoteIdInput): Note {
    return this.database.read((tx) => requireNote(this.repository.find(tx, input.id)));
  }

  messageVersionCitations(input: ReplyVersionInput): MessageVersionCitations {
    return this.database.read((tx) => {
      if (this.repository.isDeleting(tx, input.noteId))
        throw new StudyError('not_found', 'Note is unavailable');

      const message = requireMessage(this.repository.message(tx, input.messageId));

      if (
        message.noteId !== input.noteId ||
        !message.versions.some((version) => version.id === input.versionId)
      )
        throw new StudyError('not_found', 'message version not found');

      return { ...input, citations: this.repository.citations(tx, input.versionId) };
    });
  }

  list(input: NotePageInput): NotePage {
    return this.database.read((tx) => {
      const items = this.repository.list(tx, input);
      const last = items.at(-1);
      const cursor = last && { updatedAt: last.updatedAt, id: last.id };
      const more =
        cursor !== undefined &&
        items.length === input.limit &&
        this.repository.list(tx, { ...input, limit: 1, before: cursor }).length > 0;

      return { items, next: more ? cursor : null };
    });
  }

  create(input: CreateNoteInput): Note {
    return this.database.transaction(changes, (tx) => this.createNoteInTransaction(tx, input));
  }

  noteDeletion(input: NoteIdInput): NoteDeletion {
    return this.database.read(
      (tx) =>
        this.repository.deletion(tx, input.id) ?? failWith('not_found', 'Deletion is unavailable')
    );
  }

  retryNoteDeletion(input: NoteIdInput): NoteDeletion {
    return this.database.transaction(changes, (tx) => {
      const current =
        this.repository.deletion(tx, input.id) ?? failWith('not_found', 'Deletion is unavailable');

      if (current.status !== 'failed') return current;

      const attempt = current.attempt + 1;

      this.repository.updateDeletion(tx, input.id, {
        status: 'pending',
        error_kind: null,
        attempt
      });
      this.emitDeletion(tx, current.operationId, input.id, attempt);

      return this.repository.deletion(tx, input.id)!;
    });
  }

  delete(input: NoteIdInput): NoteDeletion {
    return this.database.transaction(changes, (tx) => {
      const existing = this.repository.deletion(tx, input.id);

      if (existing) return existing;

      const owned = [input.id, this.repository.assistantChild(tx, input.id)].filter(
        (id): id is NoteId => id !== null
      );

      for (const id of owned) {
        if (!this.repository.find(tx, id)) failWith('not_found', 'Note is unavailable');
      }

      let receipt: NoteDeletion | null = null;

      for (const id of owned) {
        const operationId = crypto.randomUUID();
        const { contextIds, correlations } = this.repository.deletionOwnership(tx, id);

        for (const contextId of contextIds) this.repository.assertCaptureRemovable(tx, contextId);

        this.repository.acceptDeletion(tx, id, operationId, this.clock.unixSeconds());
        this.repository.retainCorrelations(tx, id, correlations);
        this.retirement.retire(tx, correlations, deletionEventTypes);
        this.repository.retireCaptures(tx, contextIds);
        this.emitDeletion(tx, operationId, id, 1);
        this.repository.removeNote(tx, id);
        receipt ??= this.repository.deletion(tx, id);
      }

      return receipt!;
    });
  }

  ensureNote(input: CreateNoteInput): Note {
    const title = noteTitle(input.title);

    return this.database.transaction(
      changes,
      (tx) =>
        this.repository.findNotebookByTitle(tx, title, input.project ?? null) ??
        this.createNote(tx, { project: input.project, title, titleSource: 'user' })
    );
  }

  notebookNote(id: NoteId): Note {
    return this.database.read((tx) => {
      this.requireNotebook(tx, id);

      return requireNote(this.repository.find(tx, id));
    });
  }

  noteMode(id: NoteId): NoteMode {
    return this.database.read(
      (tx) => this.repository.mode(tx, id) ?? failWith('not_found', 'note not found')
    );
  }

  noteAssistantScope(id: NoteId): NoteId | null {
    return this.database.read((tx) => this.repository.assistantScope(tx, id));
  }

  editNoteNote(noteId: NoteId, input: EditMessageInput): ChatMessage {
    return this.database.transaction(changes, (tx) => {
      const message = requireMessage(this.repository.message(tx, input.messageId));

      if (message.noteId !== noteId) throw new StudyError('not_found', 'message not found');

      return this.editInTransaction(tx, input);
    });
  }

  /** Posts a recording's audio source as a note message once per request. */
  postRecordingMessage(input: RecordingMessageInput): MessageId {
    return this.database.transaction(changes, (tx) => {
      const existing = this.recordingPosts.prepare(tx, input);

      if (existing !== null) return existing;

      const message = this.postMessageInTransaction(tx, {
        noteId: input.noteId,
        text: '',
        sourceIds: [input.sourceId]
      });

      return this.recordingPosts.finish(tx, input, message.id);
    });
  }

  questionSnapshot(input: QuestionVersionInput): QuestionSnapshot {
    return this.questions.questionSnapshot(input);
  }

  /** Commits detection on its own, so a rejected automatic answer cannot erase the saved kind. */
  publishQuestion(input: QuestionVersionInput & QuestionClassification): Promise<void> {
    if (this.questions.publishQuestion(input)) this.answerQuestion(input);

    return Promise.resolve();
  }

  sectionTitleSnapshot(input: SectionTitleInput): SectionTitleSnapshot {
    return this.sectionTitles.sectionTitleSnapshot(input);
  }

  publishSectionTitle(input: PublishSectionTitleInput): void {
    this.sectionTitles.publishSectionTitle(input);
  }

  titleSnapshot(input: TitleSnapshotInput): TitleSnapshot {
    return this.titles.titleSnapshot(input);
  }

  publishTitle(input: PublishTitleInput): TitleRequest {
    return this.titles.publishTitle(input);
  }

  requireReplySnapshot(input: ReplySnapshotInput & { eventId: string }): ReplySnapshot {
    return this.database.read((tx) => this.replies.snapshot(tx, input));
  }

  replyReadiness(input: ReplySnapshotInput & { eventId?: string }): PendingReplyAttachment[] {
    return this.database.read((tx) => this.replies.readiness(tx, input));
  }

  replyWakes(input: ReplyWakesInput): ReplyWake[] {
    return this.database.read((tx) => this.replyRepository.wakes(tx, input, noteReplySubscription));
  }

  sealReplyAttachments(input: ReplySnapshotInput & { eventId?: string }): ReplySnapshot {
    return this.database.transaction(changes, (tx) => this.replies.seal(tx, input));
  }

  settleReplyFailure(
    input: ReplyRequest & { eventId: string },
    kind: ErrorKind,
    owner: AgentRunOwner
  ): void {
    this.replies.settleFailure(input, kind, owner);
  }

  publishReply(input: PublishReplyInput, owner?: ReplyExecution): VersionId {
    return this.replies.publish(input, owner);
  }

  retainAssistantTool(input: AssistantToolIntent): AssistantToolReceipt {
    return this.assistant.retainAssistantTool(input);
  }

  completeAssistantTool(input: AssistantToolResult): JsonValue {
    return this.assistant.completeAssistantTool(input);
  }

  assistantCompactionPlan(input: AssistantCompactionInput): AssistantCompactionPlan {
    return this.assistant.assistantCompactionPlan(input);
  }

  assistantMemory(noteId: NoteId): AssistantMemory | null {
    return this.assistant.assistantMemory(noteId);
  }

  saveAssistantMemory(input: AssistantMemory): AssistantMemory {
    return this.assistant.saveAssistantMemory(input);
  }

  noteDeletionExecutions(id: NoteId): string[] {
    return this.database.transaction(changes, (tx) =>
      this.retirement.retire(tx, this.repository.deletionCorrelations(tx, id), deletionEventTypes)
    );
  }

  finishNoteDeletion(input: NoteDeletionAttempt): NoteDeletion {
    return this.database.transaction(changes, (tx) => {
      const current =
        this.repository.deletion(tx, input.noteId) ??
        failWith('not_found', 'Deletion is unavailable');

      if (current.status === 'completed' || current.attempt !== input.attempt) return current;

      this.retirement.scrub(tx, this.repository.deletionCorrelations(tx, input.noteId));

      return this.settle(tx, { ...input, errorKind: null });
    });
  }

  failNoteDeletion(input: NoteDeletionSettlement): NoteDeletion {
    return this.database.transaction(changes, (tx) => this.settle(tx, input));
  }

  requestTransformSuggestion(input: TransformSuggestionInput): TransformSuggestionRequested {
    return this.notePages.requestTransformSuggestion(input);
  }

  applyPageProposal(input: ApplyProposalInput): ProposalOutcome {
    return this.notePages.applyPageProposal(input);
  }

  keepPageProposal(input: KeepProposalInput): ProposalOutcome {
    return this.notePages.keepPageProposal(input);
  }

  requestPageTransform(input: TransformRequest): TransformSnapshot {
    return this.notePages.requestPageTransform(input);
  }

  pageTransformContext(input: TransformKey): PageTransformContext {
    return this.notePages.pageTransformContext(input);
  }

  /** With `owner`, publishes only while that workflow step still owns its run. */
  publishPageTransform(input: TransformPublication, owner?: AgentRunOwner): PageVersionId {
    return this.notePages.publishPageTransform(input, owner);
  }

  retryPageTransform(input: TransformRetry): TransformSnapshot {
    return this.notePages.retryPageTransform(input);
  }

  generateStudyNotes(input: StudyNotesRequest): TransformSnapshot {
    return this.notePages.generateStudyNotes(input);
  }

  studyNotesContext(input: TransformKey): PageTransformContext {
    return this.notePages.studyNotesContext(input);
  }

  /** With `owner`, publishes only while that workflow step still owns its run. */
  publishStudyNotes(input: TransformPublication, owner?: AgentRunOwner): PageVersionId {
    return this.notePages.publishStudyNotes(input, owner);
  }

  createNoteInTransaction(tx: Transaction, input: CreateNoteInput): Note {
    return this.createNote(tx, {
      project: input.project,
      title: noteTitle(input.title),
      titleSource: 'user'
    });
  }

  postMessageInTransaction(tx: Transaction, input: PostMessageInput): ChatMessage {
    this.assertAvailable(tx, input.noteId);
    const replay = this.capturedReplay(tx, input);

    if (replay) return replay;

    if (input.threadRoot !== undefined) this.assertThreadRoot(tx, input.noteId, input.threadRoot);

    const sourceIds = input.sourceIds ?? [];
    const body = textOf(input.text, sourceIds.length > 0);

    if (new Set(sourceIds).size !== sourceIds.length)
      throw new StudyError('invalid_input', 'duplicate attachment');

    const attachments = sourceIds.map(
      (id) => this.repository.attachment(tx, id) ?? failWith('not_found', 'attachment not found')
    );
    const timestamp = this.clock.unixSeconds();
    const messageId = this.repository.insertMessage(tx, {
      note_id: input.noteId,
      role: 'user',
      capture_key: input.captureKey ?? null,
      format: input.format ?? 'text',
      thread_root: input.threadRoot ?? null,
      created_at: timestamp
    });

    this.repository.insertSelectedVersion(tx, {
      message_id: messageId,
      number: 1n,
      origin: 'typed',
      status: 'complete',
      text: body,
      created_at: timestamp
    });

    for (const [ordinal, source] of attachments.entries()) {
      this.repository.insertPart(tx, { messageId, ordinal, source });
      this.sources.attachInTransaction(tx, { noteId: input.noteId, sourceId: source.id });
    }

    this.repository.touch(tx, input.noteId, timestamp);
    const message = requireMessage(this.repository.message(tx, messageId));

    this.questions.scheduleQuestion(tx, message);
    this.sectionTitles.scheduleSectionTitle(tx, message);

    return message;
  }

  studyEvidenceInTransaction(
    tx: Transaction,
    input: NoteStudyEvidence,
    project?: ProjectId
  ): ResolvedContentInput {
    return this.notePages.studyEvidenceInTransaction(tx, input, project);
  }

  validateBackup(tx: Transaction, requireRetired?: boolean): boolean {
    return this.overview.validateBackup(tx, requireRetired);
  }
}

function replyRequest({ requestId, noteId, messageId, versionId }: ReplyRequest): ReplyRequest {
  return { requestId, noteId, messageId, versionId };
}
