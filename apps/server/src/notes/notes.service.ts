import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { text } from '@study/localization';
import type {
  ApplyProposalInput,
  KeepProposalInput,
  PageTransformContext,
  ProposalOutcome,
  StudyNotesRequest,
  TransformKey,
  TransformPublication,
  TransformRequest,
  TransformSnapshot
} from '@study/server/api';

import { Clock } from '#core/clock/clock.service';
import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';
import type { AgentRunOwner } from '#core/workflows/agent-progress.service';
import { WorkflowRetirementService } from '#core/workflows/workflow-retirement.service';

import type { ErrorKind } from '../api/errors.ts';
import type {
  MessageId,
  NoteId,
  PageVersionId,
  ProjectId,
  SourceId,
  VersionId
} from '../api/ids.ts';
import type { ResolvedContentInput } from '../api/inputs.ts';
import type { JsonValue } from '../api/json.ts';
import { PagesService } from '../pages/pages.service.ts';
import type { TransformRetry } from '../pages/pages.service.types.ts';
import { RecordingsService } from '../recordings/recordings.service.ts';
import { SettingsService } from '../settings/settings.service.ts';
import { SourcesService } from '../sources/sources.service.ts';
import { NoteAssistantService } from './assistant/note-assistant.service.ts';
import { NoteContextService } from './context/note-context.service.ts';
import { NotePagesService } from './context/note-pages.service.ts';
import type {
  NoteStudyEvidence,
  TransformSuggestionRequested
} from './context/note-pages.types.ts';
import type { AssistantChats, AssistantChatsInput } from './dto/assistant-chats.dto.ts';
import type {
  AssistantAskInput,
  AssistantChatStart,
  AssistantCompactionInput,
  AssistantContextInput,
  AssistantNoteInput,
  AssistantToolIntent,
  AssistantToolResult,
  NoteAssistantInput
} from './dto/assistant-inputs.dto.ts';
import type {
  ConvertMessageInput,
  EditMessageInput,
  MessageIdInput,
  PostMessageInput,
  QuestionVersionInput,
  ReanswerInput,
  ReplyVersionInput,
  RewriteMessageInput,
  SetActiveVersionInput,
  SetMessageKindInput,
  UpdateMessageDescriptionInput
} from './dto/message-inputs.dto.ts';
import type { NoteArchiveInput, SetNoteItemArchived } from './dto/note-archive.dto.ts';
import type {
  CaptureStudyEvidenceInput,
  CountNotesInput,
  CreateNoteInput,
  CreateUntitledNoteInput,
  MergeNotesInput,
  NoteBodyInput,
  NoteIdInput,
  RenameNoteInput,
  SaveNoteBodyInput
} from './dto/note-inputs.dto.ts';
import type { NotePage, NotePageInput } from './dto/note-page.dto.ts';
import type {
  CaptureNoteContext,
  NoteSelectionInput,
  UpdateNoteSelection
} from './dto/note-selection.dto.ts';
import type { NoteWorkInput, NoteWorkPage } from './dto/note-work.dto.ts';
import type {
  AskInput,
  PublishReplyInput,
  PublishTitleInput,
  ReplyRequestInput,
  ReplySnapshotInput,
  TitleSnapshotInput
} from './dto/reply-inputs.dto.ts';
import type { TransformSuggestionInput } from './dto/suggest-transform-field.dto.ts';
import type { ThreadInput, ThreadPage } from './dto/thread-page.dto.ts';
import type { ArchivedNoteItem } from './entities/archived-note-item.entity.ts';
import type {
  AssistantCompactionPlan,
  AssistantContext,
  AssistantMemory,
  AssistantToolReceipt
} from './entities/assistant.entity.ts';
import type {
  ChatMessage,
  MessageVersionCitations,
  QuestionClassification
} from './entities/chat-message.entity.ts';
import type { NoteBody } from './entities/note-body.entity.ts';
import type { NoteSelection, RunSelectionContext } from './entities/note-context.entity.ts';
import type { NoteDeletion } from './entities/note-deletion.entity.ts';
import { NoteMode as NoteModes } from './entities/note-mode.entity.ts';
import type { NoteMode } from './entities/note-mode.entity.ts';
import type { NoteSummaries } from './entities/note-summary.entity.ts';
import type { Note } from './entities/note.entity.ts';
import type {
  AskResult,
  ReplyRequest,
  ReplySnapshot,
  ReplyVersion
} from './entities/reply.entity.ts';
import type { TitleRequest, TitleSnapshot } from './entities/title.entity.ts';
import * as featureErrors from './errors.ts';
import { NoteDeletionService } from './library/note-deletion.service.ts';
import { NoteMergeRepository } from './library/note-merge.repository.ts';
import type { MergedLinks } from './library/note-merge.types.ts';
import { NoteMessagesService } from './library/note-messages.service.ts';
import type { RecordingMessageInput } from './library/note-recording-posts.types.ts';
import { NotebookBodyService } from './library/notebook-body.service.ts';
import { NoteOverviewService } from './metadata/note-overview.service.ts';
import { NoteQuestionsService } from './metadata/note-questions.service.ts';
import { NoteTitlesService } from './metadata/note-titles.service.ts';
import { SectionTitlesService } from './metadata/section-titles.service.ts';
import { NotesRepository } from './notes.repository.ts';
import { noteDeleting, requireNote } from './notes.repository.ts';
import type {
  NewNote,
  NoteMaterialLinks,
  PublishSectionTitleInput,
  QuestionSnapshot,
  ReplyExecution,
  SectionTitleInput,
  SectionTitleSnapshot
} from './notes.types.ts';
import { NoteRepliesService } from './replies/note-replies.service.ts';
import { ReplyStateRepository } from './replies/reply-state.repository.ts';
import type { ReplyWake, ReplyWakesInput } from './replies/reply-state.types.ts';

export type { NoteMaterialLinks } from './notes.types.ts';

/**
 * Provided by the materials module as an alias of its service. Notes resolve it on demand so
 * neither module imports the other's module.
 */
export const NOTE_MATERIAL_LINKS = Symbol('NOTE_MATERIAL_LINKS');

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

function failWith(kind: ErrorKind, message: string): never {
  throw featureErrors.fromFailure(kind, message);
}

function noteTitle(value: string): string {
  const title = value.trim();

  if (!title || [...title].length > 200) throw featureErrors.invalidInput('invalid note title');

  return title;
}

function requireSelection(selection: NoteSelection | null): NoteSelection {
  return selection ?? failWith('not_found', 'Note is unavailable');
}

@Injectable()
export class NotesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: NotesRepository,
    private readonly clock: Clock,
    private readonly deletions: NoteDeletionService,
    private readonly retirement: WorkflowRetirementService,
    private readonly settings: SettingsService,
    private readonly titles: NoteTitlesService,
    private readonly questions: NoteQuestionsService,
    private readonly sectionTitles: SectionTitlesService,
    private readonly overview: NoteOverviewService,
    private readonly assistant: NoteAssistantService,
    private readonly messages: NoteMessagesService,
    private readonly bodies: NotebookBodyService,
    private readonly notePages: NotePagesService,
    private readonly replies: NoteRepliesService,
    private readonly replyState: ReplyStateRepository,
    private readonly context: NoteContextService,
    private readonly merges: NoteMergeRepository,
    private readonly pages: PagesService,
    private readonly sources: SourcesService,
    private readonly modules: ModuleRef
  ) {}

  /** Copies the merged notes' history, body and links into the merged note. */
  private fillMerge(tx: Transaction, noteIds: readonly NoteId[], targetNoteId: NoteId): void {
    const recordingCopies = this.recordings().copyNotes(tx, { noteIds, targetNoteId });

    this.merges.copyMessages(tx, { noteIds, targetNoteId, recordingCopies });
    this.bodies.mergeInTransaction(tx, noteIds, targetNoteId);
    this.attachMergedLinks(tx, this.merges.links(tx, noteIds), targetNoteId);
    this.titles.requestTitleInTransaction(tx, targetNoteId);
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
      throw featureErrors.notFound('Collection not found');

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
      throw featureErrors.notFound('Notebook note not found');
  }

  private assertAvailable(tx: Transaction, id: NoteId): void {
    if (!this.repository.find(tx, id) || noteDeleting(tx, id))
      throw featureErrors.notFound('Note is unavailable');
  }

  body(input: NoteBodyInput): NoteBody {
    return this.bodies.body(input);
  }

  saveBody(input: SaveNoteBodyInput): NoteBody {
    return this.bodies.save(input);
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
    return this.database.transaction(changes, (tx) => this.replies.setMessageKind(tx, input));
  }

  answerQuestion(input: QuestionVersionInput): ReplyRequest {
    return this.database.transaction(changes, (tx) => this.replies.answerQuestion(tx, input));
  }

  noteWork(input: NoteWorkInput): NoteWorkPage {
    return this.overview.noteWork(input);
  }

  noteSummaries(): NoteSummaries {
    return this.overview.noteSummaries();
  }

  ask(input: AskInput): AskResult {
    return this.database.transaction(changes, (tx) =>
      this.replies.ask(tx, input, () =>
        this.postMessageInTransaction(tx, { ...input, requestReply: false })
      )
    );
  }

  replyVersion(input: ReplyVersionInput): ReplyVersion {
    return this.database.read((tx) => this.replies.replyVersion(tx, input));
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
        throw featureErrors.unsupported('Archiving pages and sources is unsupported');

      if (
        !this.repository.setMessageArchived(
          tx,
          input.noteId,
          input.target.id,
          input.archived ? timestamp : null
        )
      )
        throw featureErrors.notFound('Note item is unavailable');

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
        throw featureErrors.invalidInput('Note selection changed');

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
    return this.database.read((tx) => this.replyState.replyContext(tx, input.requestId).result);
  }

  createUntitledNote(input: CreateUntitledNoteInput): Note {
    const initial = input.initialMessage;

    if (initial?.notebookBody && (!initial.text.trim() || (initial.sourceIds?.length ?? 0) > 0))
      throw featureErrors.invalidInput('An initial notebook body requires text only');

    return this.database.transaction(changes, (tx) => {
      const note = this.createNote(tx, {
        project: input.project,
        title: text(this.settings.appLanguage(tx), 'NewNote'),
        titleSource: 'provisional'
      });

      if (initial?.notebookBody)
        this.bodies.saveInTransaction(tx, {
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

        this.replies.automaticConversion(tx, message);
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
    return this.database.transaction(changes, (tx) => this.replies.requestReply(tx, input));
  }

  reanswer(input: ReanswerInput): ReplyRequest {
    return this.database.transaction(changes, (tx) =>
      this.replies.target(tx, { ...input, origin: 'answer' })
    );
  }

  convertMessage(input: ConvertMessageInput): ReplyRequest {
    return this.database.transaction(changes, (tx) => this.replies.convert(tx, input));
  }

  rewriteMessage(input: RewriteMessageInput): ReplyRequest {
    return this.database.transaction(changes, (tx) => this.replies.target(tx, input));
  }

  message(input: MessageIdInput): ChatMessage {
    return this.messages.message(input);
  }

  thread(input: ThreadInput): ThreadPage {
    return this.messages.thread(input);
  }

  postMessage(input: PostMessageInput): ChatMessage {
    return this.messages.postMessage(input);
  }

  updateMessageDescription(input: UpdateMessageDescriptionInput): ChatMessage {
    return this.messages.updateMessageDescription(input);
  }

  editMessage(input: EditMessageInput): ChatMessage {
    return this.messages.editMessage(input);
  }

  deleteMessage(input: MessageIdInput): boolean {
    return this.messages.deleteMessage(input);
  }

  deleteMessageVersion(input: SetActiveVersionInput): ChatMessage {
    return this.messages.deleteMessageVersion(input);
  }

  setActiveVersion(input: SetActiveVersionInput): ChatMessage {
    return this.messages.setActiveVersion(input);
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
    return this.messages.messageVersionCitations(input);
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
    return this.deletions.noteDeletion(input);
  }

  retryNoteDeletion(input: NoteIdInput): NoteDeletion {
    return this.deletions.retryNoteDeletion(input);
  }

  delete(input: NoteIdInput): NoteDeletion {
    return this.deletions.delete(input);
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
    return this.messages.editNoteNote(noteId, input);
  }

  /** Posts a recording's audio source as a note message once per request. */
  postRecordingMessage(input: RecordingMessageInput): MessageId {
    return this.messages.postRecordingMessage(input);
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

  requireReplySnapshot(input: ReplySnapshotInput, eventId?: string): ReplySnapshot {
    return this.database.read((tx) => {
      if (eventId !== undefined) this.replyState.assertReplyEvent(tx, input.requestId, eventId);

      return this.replies.snapshot(tx, input);
    });
  }

  replyAttachmentWaitKeys(input: ReplySnapshotInput): SourceId[] {
    return this.database.read((tx) => this.replyState.replyAttachmentWaitKeys(tx, input));
  }

  replyWakes(input: ReplyWakesInput): ReplyWake[] {
    return this.database.read((tx) => this.replyState.replyWakes(tx, input));
  }

  sealReplyAttachments(input: ReplySnapshotInput, owner: ReplyExecution): ReplySnapshot {
    return this.database.transaction(changes, (tx) => {
      this.assertReplyOwner(tx, input.requestId, owner);

      return this.replyState.sealReplyAttachments(tx, input);
    });
  }

  failConversion(input: ReplyRequest, owner: ReplyExecution): boolean {
    return this.database.transaction(changes, (tx) => {
      this.assertReplyOwner(tx, input.requestId, owner);

      return this.replies.failConversion(tx, input);
    });
  }

  abandonReply(input: ReplyRequest, owner: ReplyExecution): boolean {
    return this.database.transaction(changes, (tx) => {
      this.assertReplyOwner(tx, input.requestId, owner);

      return this.replies.abandonReply(tx, input);
    });
  }

  publishReply(input: PublishReplyInput, owner?: ReplyExecution): VersionId {
    return this.database.transaction(changes, (tx) => {
      if (owner) this.assertReplyOwner(tx, input.requestId, owner);

      return this.replies.publish(tx, input);
    });
  }

  private assertReplyOwner(tx: Transaction, requestId: string, owner: ReplyExecution): void {
    this.retirement.assertActive(tx, owner);
    this.replyState.assertReplyEvent(tx, requestId, owner.eventId);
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
    return this.messages.postMessageInTransaction(tx, input);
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
