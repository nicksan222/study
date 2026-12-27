import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { text } from '@study/localization';

import type { ErrorKind } from '#api/errors';
import type { MessageId, NoteId, ProjectId, SourceId, VersionId } from '#api/ids';
import type { ResolvedContentInput } from '#api/inputs';
import type { JsonValue } from '#api/json';
import { Clock } from '#core/clock';
import { DatabaseService } from '#core/database';
import type { Transaction } from '#core/database';
import { optionalProvider } from '#core/di';
import { WorkflowRetirementService } from '#core/workflows';
import { PagesService } from '#pages';
import { RecordingsService } from '#recordings';
import { SettingsService } from '#settings';
import { SourcesService } from '#sources';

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
  ImportNoteInput,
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
import { NoteImportService } from './import/note-import.service.ts';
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
import { noteDeleting } from './notes.repository.ts';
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
    private readonly recordings: RecordingsService,
    private readonly imports: NoteImportService,
    private readonly modules: ModuleRef
  ) {}

  /** Copies the merged notes' history, body and links into the merged note. */
  private async fillMerge(
    tx: Transaction,
    noteIds: readonly NoteId[],
    targetNoteId: NoteId
  ): Promise<void> {
    const recordingCopies = await this.recordings.copyNotes(tx, { noteIds, targetNoteId });

    await this.merges.copyMessages(tx, { noteIds, targetNoteId, recordingCopies });
    await this.bodies.mergeInTransaction(tx, noteIds, targetNoteId);
    await this.attachMergedLinks(tx, await this.merges.links(tx, noteIds), targetNoteId);
    await this.titles.requestTitleInTransaction(tx, targetNoteId);
  }

  private async attachMergedLinks(
    tx: Transaction,
    links: MergedLinks,
    noteId: NoteId
  ): Promise<void> {
    for (const link of links.pages)
      await this.pages.attachInTransaction(tx, { noteId, pageId: link.id });

    for (const link of archivedLinks(links.pages))
      await this.pages.archiveNoteInTransaction(tx, {
        noteId,
        pageId: link.id,
        archivedAt: link.archivedAt
      });

    for (const link of links.sources)
      await this.sources.attachInTransaction(tx, { noteId, sourceId: link.id });

    for (const link of archivedLinks(links.sources)) {
      await this.sources.archiveNoteInTransaction(tx, {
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

  private materialLinks(): NoteMaterialLinks {
    return (
      optionalProvider<NoteMaterialLinks>(this.modules, NOTE_MATERIAL_LINKS) ??
      failWith('internal', 'Material link participant is unavailable')
    );
  }

  private async createNote(tx: Transaction, input: NewNote): Promise<Note> {
    if (input.project !== undefined && !(await this.repository.projectExists(tx, input.project)))
      throw featureErrors.notFound('Collection not found');

    const timestamp = this.clock.unixSeconds();

    if (input.titleSource === 'provisional') {
      const draft = await this.repository.reusableDraft(tx);

      if (draft) {
        await this.repository.setProject(tx, draft.id, input.project);

        return this.repository.retitle(tx, draft.id, input.title, timestamp);
      }
    }

    const row = await this.repository.insert(
      tx,
      { title: input.title, titleSource: input.titleSource, mode: NoteModes.Notebook },
      timestamp
    );

    if (input.project !== undefined) await this.repository.setProject(tx, row.id, input.project);

    return this.repository.presentRow(tx, row);
  }

  private async assertAvailable(tx: Transaction, id: NoteId): Promise<void> {
    if (!(await this.repository.find(tx, id)) || (await noteDeleting(tx, id)))
      throw featureErrors.notFound('Note is unavailable');
  }

  body(input: NoteBodyInput): Promise<NoteBody> {
    return this.bodies.body(input);
  }

  saveBody(input: SaveNoteBodyInput): Promise<NoteBody> {
    return this.bodies.save(input);
  }

  count(input: CountNotesInput): Promise<bigint> {
    return this.database.read((tx) => this.repository.count(tx, input.project));
  }

  /** Merges notebooks into a new note once per intent, archiving the originals. */
  async mergeNotes(input: MergeNotesInput): Promise<Note> {
    return this.database.transaction(mergeChanges, async (tx) => {
      const result = await this.merges.merge(tx, input, this.clock.unixSeconds());

      if (result.created) await this.fillMerge(tx, input.noteIds, result.id);

      return this.repository.requireNote(tx, result.id);
    });
  }

  newAssistantNote(input: AssistantChatStart): Promise<Note> {
    return this.assistant.newAssistantNote(input);
  }

  assistantChats(input: AssistantChatsInput): Promise<AssistantChats> {
    return this.assistant.assistantChats(input);
  }

  assistantContext(input: AssistantContextInput): Promise<AssistantContext> {
    return this.assistant.assistantContext(input);
  }

  suggestTransformField(input: TransformSuggestionInput): Promise<string> {
    return this.notePages.suggestTransformField(input);
  }

  setMessageKind(input: SetMessageKindInput): Promise<ChatMessage> {
    return this.database.transaction(changes, (tx) => this.replies.setMessageKind(tx, input));
  }

  answerQuestion(input: QuestionVersionInput): Promise<ReplyRequest> {
    return this.database.transaction(changes, (tx) => this.replies.answerQuestion(tx, input));
  }

  noteWork(input: NoteWorkInput): Promise<NoteWorkPage> {
    return this.overview.noteWork(input);
  }

  noteSummaries(): Promise<NoteSummaries> {
    return this.overview.noteSummaries();
  }

  ask(input: AskInput): Promise<AskResult> {
    return this.database.transaction(changes, (tx) => this.askInTransaction(tx, input));
  }

  private askInTransaction(
    tx: Transaction,
    input: AskInput,
    beforeQuestion?: () => Promise<void>
  ): Promise<AskResult> {
    return this.replies.ask(tx, input, async () => {
      await beforeQuestion?.();

      return this.postMessageInTransaction(tx, { ...input, requestReply: false });
    });
  }

  replyVersion(input: ReplyVersionInput): Promise<ReplyVersion> {
    return this.database.read((tx) => this.replies.replyVersion(tx, input));
  }

  async archivedItems(input: NoteArchiveInput): Promise<ArchivedNoteItem[]> {
    return this.database.read(async (tx) => {
      await this.assertAvailable(tx, input.noteId);

      return this.repository.archivedItems(tx, input.noteId);
    });
  }

  async setItemArchived(input: SetNoteItemArchived): Promise<void> {
    await this.database.transaction(changes, async (tx) => {
      await this.assertAvailable(tx, input.noteId);
      const timestamp = this.clock.unixSeconds();

      if (input.target.kind !== 'message')
        throw featureErrors.unsupported('Archiving pages and sources is unsupported');

      if (
        !(await this.repository.setMessageArchived(
          tx,
          input.noteId,
          input.target.id,
          input.archived ? timestamp : null
        ))
      )
        throw featureErrors.notFound('Note item is unavailable');

      await this.repository.bumpArchiveRevisions(tx, input.noteId, timestamp);
    });
  }

  async noteSelection(input: NoteSelectionInput): Promise<NoteSelection> {
    return this.database.read(async (tx) =>
      requireSelection(await this.repository.selection(tx, input.noteId))
    );
  }

  async updateNoteSelection(input: UpdateNoteSelection): Promise<NoteSelection> {
    return this.database.transaction(changes, async (tx) => {
      const current = requireSelection(await this.repository.selection(tx, input.noteId));

      if (current.revision !== input.expectedRevision)
        throw featureErrors.invalidInput('Note selection changed');

      const next = { revision: current.revision + 1n, targets: input.targets };

      await this.repository.updateSelection(tx, input.noteId, next);

      return next;
    });
  }

  captureStudyEvidence(input: CaptureStudyEvidenceInput): Promise<NoteStudyEvidence> {
    return this.notePages.captureStudyEvidence(input);
  }

  captureNoteContext(input: CaptureNoteContext): Promise<RunSelectionContext> {
    return this.context.captureNoteContext(input);
  }

  inspectNoteContext(input: ReplySnapshotInput): Promise<RunSelectionContext> {
    return this.context.inspectNoteContext(input);
  }

  noteContext(input: ReplySnapshotInput): Promise<RunSelectionContext> {
    return this.context.noteContext(input);
  }

  async replySnapshot(input: ReplySnapshotInput): Promise<ReplySnapshot> {
    return this.database.read(
      async (tx) => (await this.replyState.replyContext(tx, input.requestId)).result
    );
  }

  async createUntitledNote(input: CreateUntitledNoteInput): Promise<Note> {
    const initial = input.initialMessage;

    if (initial?.notebookBody && (!initial.text.trim() || (initial.sourceIds?.length ?? 0) > 0))
      throw featureErrors.invalidInput('An initial notebook body requires text only');

    return this.database.transaction(changes, async (tx) => {
      const note = await this.createNote(tx, {
        project: input.project,
        title: text(await this.settings.appLanguage(tx), 'NewNote'),
        titleSource: 'provisional'
      });

      if (initial?.notebookBody)
        await this.bodies.saveInTransaction(tx, {
          noteId: note.id,
          text: initial.text,
          expectedVersionId: null
        });
      else if (initial) {
        const message = await this.postMessageInTransaction(tx, {
          noteId: note.id,
          text: initial.text,
          ...(initial.sourceIds ? { sourceIds: initial.sourceIds } : {}),
          requestReply: false
        });

        await this.replies.automaticConversion(tx, message);
      }

      if (initial && (await this.settings.workspacePreferencesInTransaction(tx)).autoTitleNotes)
        await this.titles.scheduleAutomaticTitle(tx, note.id);

      return this.repository.requireNote(tx, note.id);
    });
  }

  /**
   * Creates a note whose notebook body is an imported file or web page. The source is read before
   * the write transaction, so a slow page or large document never holds the database.
   */
  async importNote(input: ImportNoteInput, signal?: AbortSignal): Promise<Note> {
    const imported = await this.imports.read(
      input.kind === 'file'
        ? { kind: 'file', name: input.name, bytes: input.bytes }
        : { kind: 'url', url: input.url },
      signal
    );

    return this.database.transaction(changes, async (tx) => {
      const note = await this.createNote(
        tx,
        imported.title === null
          ? {
              project: input.project,
              title: text(await this.settings.appLanguage(tx), 'NewNote'),
              titleSource: 'provisional'
            }
          : { project: input.project, title: imported.title, titleSource: 'user' }
      );

      await this.bodies.saveInTransaction(tx, {
        noteId: note.id,
        text: imported.markdown,
        expectedVersionId: null
      });

      if (
        imported.title === null &&
        (await this.settings.workspacePreferencesInTransaction(tx)).autoTitleNotes
      )
        await this.titles.scheduleAutomaticTitle(tx, note.id);

      return this.repository.requireNote(tx, note.id);
    });
  }

  requestTitle(input: ReplyRequestInput): Promise<TitleRequest> {
    return this.titles.requestTitle(input.noteId);
  }

  requestReply(input: ReplyRequestInput): Promise<ReplyRequest> {
    return this.database.transaction(changes, (tx) => this.replies.requestReply(tx, input));
  }

  reanswer(input: ReanswerInput): Promise<ReplyRequest> {
    return this.database.transaction(changes, (tx) =>
      this.replies.target(tx, { ...input, origin: 'answer' })
    );
  }

  convertMessage(input: ConvertMessageInput): Promise<ReplyRequest> {
    return this.database.transaction(changes, (tx) => this.replies.convert(tx, input));
  }

  rewriteMessage(input: RewriteMessageInput): Promise<ReplyRequest> {
    return this.database.transaction(changes, (tx) => this.replies.target(tx, input));
  }

  message(input: MessageIdInput): Promise<ChatMessage> {
    return this.messages.message(input);
  }

  thread(input: ThreadInput): Promise<ThreadPage> {
    return this.messages.thread(input);
  }

  postMessage(input: PostMessageInput): Promise<ChatMessage> {
    return this.messages.postMessage(input);
  }

  updateMessageDescription(input: UpdateMessageDescriptionInput): Promise<ChatMessage> {
    return this.messages.updateMessageDescription(input);
  }

  editMessage(input: EditMessageInput): Promise<ChatMessage> {
    return this.messages.editMessage(input);
  }

  deleteMessage(input: MessageIdInput): Promise<boolean> {
    return this.messages.deleteMessage(input);
  }

  deleteMessageVersion(input: SetActiveVersionInput): Promise<ChatMessage> {
    return this.messages.deleteMessageVersion(input);
  }

  setActiveVersion(input: SetActiveVersionInput): Promise<ChatMessage> {
    return this.messages.setActiveVersion(input);
  }

  async rename(input: RenameNoteInput): Promise<Note> {
    const title = noteTitle(input.title);

    return this.database.transaction(changes, (tx) =>
      this.repository.rename(tx, input.id, title, this.clock.unixSeconds())
    );
  }

  async assistantAsk(input: AssistantAskInput): Promise<AskResult> {
    const note = await this.assistant.assistantNote(
      input.noteId === undefined ? {} : { id: input.noteId }
    );
    const question = {
      noteId: note.id,
      intentKey: input.intentKey,
      expectedSelectionRevision: 0n,
      text: input.text
    };

    return this.database.transaction(changes, (tx) =>
      this.askInTransaction(tx, question, () =>
        this.assistant.nameFromFirstQuestion(tx, note.id, input.text)
      )
    );
  }

  noteAssistant(input: NoteAssistantInput): Promise<Note> {
    return this.assistant.noteAssistant(input);
  }

  assistantNote(input: AssistantNoteInput): Promise<Note> {
    return this.assistant.assistantNote(input);
  }

  async get(input: NoteIdInput): Promise<Note> {
    return this.database.read((tx) => this.repository.requireNote(tx, input.id));
  }

  messageVersionCitations(input: ReplyVersionInput): Promise<MessageVersionCitations> {
    return this.messages.messageVersionCitations(input);
  }

  list(input: NotePageInput): Promise<NotePage> {
    return this.database.read((tx) => this.repository.list(tx, input));
  }

  create(input: CreateNoteInput): Promise<Note> {
    return this.database.transaction(changes, (tx) => this.createNoteInTransaction(tx, input));
  }

  noteDeletion(input: NoteIdInput): Promise<NoteDeletion> {
    return this.deletions.noteDeletion(input);
  }

  retryNoteDeletion(input: NoteIdInput): Promise<NoteDeletion> {
    return this.deletions.retryNoteDeletion(input);
  }

  delete(input: NoteIdInput): Promise<NoteDeletion> {
    return this.deletions.delete(input);
  }

  async ensureNote(input: CreateNoteInput): Promise<Note> {
    const title = noteTitle(input.title);

    return this.database.transaction(
      changes,
      async (tx) =>
        (await this.repository.findNotebookByTitle(tx, title, input.project ?? null)) ??
        (await this.createNote(tx, { project: input.project, title, titleSource: 'user' }))
    );
  }

  notebookNote(id: NoteId): Promise<Note> {
    return this.database.read((tx) => this.repository.requireNotebook(tx, id));
  }

  async noteMode(id: NoteId): Promise<NoteMode> {
    return this.database.read(
      async (tx) => (await this.repository.mode(tx, id)) ?? failWith('not_found', 'note not found')
    );
  }

  noteAssistantScope(id: NoteId): Promise<NoteId | null> {
    return this.database.read((tx) => this.repository.assistantScope(tx, id));
  }

  editNoteNote(noteId: NoteId, input: EditMessageInput): Promise<ChatMessage> {
    return this.messages.editNoteNote(noteId, input);
  }

  /** Posts a recording's audio source as a note message once per request. */
  postRecordingMessage(input: RecordingMessageInput): Promise<MessageId> {
    return this.messages.postRecordingMessage(input);
  }

  questionSnapshot(input: QuestionVersionInput): Promise<QuestionSnapshot> {
    return this.questions.questionSnapshot(input);
  }

  /** Commits detection on its own, so a rejected automatic answer cannot erase the saved kind. */
  async publishQuestion(input: QuestionVersionInput & QuestionClassification): Promise<void> {
    if (await this.questions.publishQuestion(input)) await this.answerQuestion(input);

    return Promise.resolve();
  }

  sectionTitleSnapshot(input: SectionTitleInput): Promise<SectionTitleSnapshot> {
    return this.sectionTitles.sectionTitleSnapshot(input);
  }

  async publishSectionTitle(input: PublishSectionTitleInput): Promise<void> {
    await this.sectionTitles.publishSectionTitle(input);
  }

  titleSnapshot(input: TitleSnapshotInput): Promise<TitleSnapshot> {
    return this.titles.titleSnapshot(input);
  }

  publishTitle(input: PublishTitleInput): Promise<TitleRequest> {
    return this.titles.publishTitle(input);
  }

  async requireReplySnapshot(input: ReplySnapshotInput, eventId?: string): Promise<ReplySnapshot> {
    return this.database.read(async (tx) => {
      if (eventId !== undefined)
        await this.replyState.assertReplyEvent(tx, input.requestId, eventId);

      return this.replies.snapshot(tx, input);
    });
  }

  replyAttachmentWaitKeys(input: ReplySnapshotInput): Promise<SourceId[]> {
    return this.database.read((tx) => this.replyState.replyAttachmentWaitKeys(tx, input));
  }

  sealReplyAttachments(input: ReplySnapshotInput, owner: ReplyExecution): Promise<ReplySnapshot> {
    return this.withReplyOwner(input.requestId, owner, (tx) =>
      this.replyState.sealReplyAttachments(tx, input)
    );
  }

  failConversion(input: ReplyRequest, owner: ReplyExecution): Promise<boolean> {
    return this.withReplyOwner(input.requestId, owner, (tx) =>
      this.replies.failConversion(tx, input)
    );
  }

  abandonReply(input: ReplyRequest, owner: ReplyExecution): Promise<boolean> {
    return this.withReplyOwner(input.requestId, owner, (tx) =>
      this.replies.abandonReply(tx, input)
    );
  }

  private withReplyOwner<T>(
    requestId: string,
    owner: ReplyExecution,
    work: (tx: Transaction) => Promise<T>
  ): Promise<T> {
    return this.database.transaction(changes, async (tx) => {
      await this.assertReplyOwner(tx, requestId, owner);

      return work(tx);
    });
  }

  async publishReply(input: PublishReplyInput, owner?: ReplyExecution): Promise<VersionId> {
    return this.database.transaction(changes, async (tx) => {
      if (owner) await this.assertReplyOwner(tx, input.requestId, owner);

      return this.replies.publish(tx, input);
    });
  }

  private async assertReplyOwner(
    tx: Transaction,
    requestId: string,
    owner: ReplyExecution
  ): Promise<void> {
    await this.retirement.assertActive(tx, owner);
    await this.replyState.assertReplyEvent(tx, requestId, owner.eventId);
  }

  retainAssistantTool(input: AssistantToolIntent): Promise<AssistantToolReceipt> {
    return this.assistant.retainAssistantTool(input);
  }

  completeAssistantTool(input: AssistantToolResult): Promise<JsonValue> {
    return this.assistant.completeAssistantTool(input);
  }

  assistantCompactionPlan(input: AssistantCompactionInput): Promise<AssistantCompactionPlan> {
    return this.assistant.assistantCompactionPlan(input);
  }

  assistantMemory(noteId: NoteId): Promise<AssistantMemory | null> {
    return this.assistant.assistantMemory(noteId);
  }

  saveAssistantMemory(input: AssistantMemory): Promise<AssistantMemory> {
    return this.assistant.saveAssistantMemory(input);
  }

  requestTransformSuggestion(
    input: TransformSuggestionInput
  ): Promise<TransformSuggestionRequested> {
    return this.notePages.requestTransformSuggestion(input);
  }

  async createNoteInTransaction(tx: Transaction, input: CreateNoteInput): Promise<Note> {
    return this.createNote(tx, {
      project: input.project,
      title: noteTitle(input.title),
      titleSource: 'user'
    });
  }

  appendBodyInTransaction(tx: Transaction, noteId: NoteId, text: string): Promise<NoteBody> {
    return this.bodies.appendInTransaction(tx, noteId, text);
  }

  postMessageInTransaction(tx: Transaction, input: PostMessageInput): Promise<ChatMessage> {
    return this.messages.postMessageInTransaction(tx, input);
  }

  studyEvidenceInTransaction(
    tx: Transaction,
    input: NoteStudyEvidence,
    project?: ProjectId
  ): Promise<ResolvedContentInput> {
    return this.notePages.studyEvidenceInTransaction(tx, input, project);
  }
}
