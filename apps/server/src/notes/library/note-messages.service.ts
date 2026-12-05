import { Injectable } from '@nestjs/common';
import { mentionLabel } from '@study/localization';
import { citedMarkers, renumberCitations, validateCitations } from '@study/server/api';

import { Clock } from '#core/clock/clock.service';
import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';

import type { MessageId, NoteId, PartId, VersionId } from '../../api/ids.ts';
import { SettingsService } from '../../settings/settings.service.ts';
import { SourcesService } from '../../sources/sources.service.ts';
import type {
  EditMessageInput,
  MessageIdInput,
  PostMessageInput,
  ReplyVersionInput,
  SetActiveVersionInput,
  UpdateMessageDescriptionInput
} from '../dto/message-inputs.dto.ts';
import type { ThreadInput, ThreadPage } from '../dto/thread-page.dto.ts';
import type { ChatMessage, MessageVersionCitations } from '../entities/chat-message.entity.ts';
import * as featureErrors from '../errors.ts';
import { NoteQuestionsService } from '../metadata/note-questions.service.ts';
import { NoteTitlesService } from '../metadata/note-titles.service.ts';
import { SectionTitlesService } from '../metadata/section-titles.service.ts';
import { NotesRepository, noteDeleting, requireNote } from '../notes.repository.ts';
import { NoteRepliesService } from '../replies/note-replies.service.ts';
import { notebookBodyCaptureKey } from '../support/notebook-body.shared.ts';
import { NoteRecordingPostsRepository } from './note-recording-posts.repository.ts';
import type { RecordingMessageInput } from './note-recording-posts.types.ts';

const changes = ['notes'] as const;

function textOf(value: string, allowEmpty: boolean): string {
  const trimmed = value.trim();

  if ((!trimmed && !allowEmpty) || [...trimmed].length > 100_000)
    throw featureErrors.invalidInput('invalid message text');

  return trimmed;
}

function requireMessage(message: ChatMessage | null): ChatMessage {
  if (!message) throw featureErrors.notFound('message not found');

  return message;
}

function assertCaptureMatches(existing: ChatMessage, input: PostMessageInput) {
  if (
    existing.format !== (input.format ?? 'text') ||
    existing.threadRoot !== (input.threadRoot ?? null) ||
    existing.versions[0]?.text !== input.text.trim()
  )
    throw featureErrors.invalidInput('capture key already belongs to another note');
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

/** Creates, reads and versions notebook messages with their sources and authoring work. */
@Injectable()
export class NoteMessagesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: NotesRepository,
    private readonly clock: Clock,
    private readonly questions: NoteQuestionsService,
    private readonly sectionTitles: SectionTitlesService,
    private readonly replies: NoteRepliesService,
    private readonly titles: NoteTitlesService,
    private readonly settings: SettingsService,
    private readonly sources: SourcesService,
    private readonly recordingPosts: NoteRecordingPostsRepository
  ) {}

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

      const items = ids.map((id) => requireMessage(this.repository.message(tx, id)));

      for (const message of items) this.sectionTitles.scheduleSectionTitle(tx, message);

      return { items, next: more ? first : null };
    });
  }

  postMessage(input: PostMessageInput): ChatMessage {
    return this.database.transaction(changes, (tx) => {
      const message = this.postMessageInTransaction(tx, input);
      const mentioned = [...input.text.matchAll(/(?:^|\s)(@[\p{L}\p{M}\p{N}_]+)/gu)].some(
        (match) => match[1]!.toLowerCase() === mentionLabel('assistant')
      );

      if (input.requestReply ?? mentioned)
        this.replies.requestReply(tx, { noteId: input.noteId, threadRoot: input.threadRoot });

      this.replies.automaticConversion(tx, message);

      if (this.settings.workspacePreferencesInTransaction(tx).autoTitleNotes)
        this.titles.scheduleAutomaticTitle(tx, input.noteId);

      return requireMessage(this.repository.message(tx, message.id));
    });
  }

  updateMessageDescription(input: UpdateMessageDescriptionInput): ChatMessage {
    return this.database.transaction(changes, (tx) => {
      const message = requireMessage(this.repository.message(tx, input.messageId));

      if (message.role !== 'user')
        throw featureErrors.invalidInput('Only user notes have editable descriptions');

      if (noteDeleting(tx, message.noteId))
        throw featureErrors.invalidInput('Note is being deleted');

      const description = input.description?.trim() || null;
      const current = message.description ?? null;

      if (current !== input.expectedDescription && current !== description)
        throw featureErrors.invalidInput('Message description changed');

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

  deleteMessageVersion(input: SetActiveVersionInput): ChatMessage {
    return this.database.transaction(changes, (tx) => {
      const { message, version } = this.storedVersion(tx, input, true);
      const remaining = message.versions.filter(
        (v) => v.id !== version.id && v.status === 'complete'
      );
      const last = remaining.at(-1);

      if (!last) throw featureErrors.invalidInput('Delete the item to remove its final version');

      if (message.activeVersionId === version.id)
        this.repository.updateMessage(tx, message.id, questionSelection(message, last.id));

      this.repository.deleteVersion(tx, message.id, version.id);

      return this.finishVersionSelection(tx, message);
    });
  }

  setActiveVersion(input: SetActiveVersionInput): ChatMessage {
    return this.database.transaction(changes, (tx) => {
      const { message, version } = this.storedVersion(tx, input, false);

      if (message.activeVersionId === version.id) return message;

      this.repository.updateMessage(tx, message.id, questionSelection(message, version.id));

      return this.finishVersionSelection(tx, message);
    });
  }

  messageVersionCitations(input: ReplyVersionInput): MessageVersionCitations {
    return this.database.read((tx) => {
      if (noteDeleting(tx, input.noteId)) throw featureErrors.notFound('Note is unavailable');

      const message = requireMessage(this.repository.message(tx, input.messageId));

      if (
        message.noteId !== input.noteId ||
        !message.versions.some((version) => version.id === input.versionId)
      )
        throw featureErrors.notFound('message version not found');

      return { ...input, citations: this.repository.citations(tx, input.versionId) };
    });
  }

  editNoteNote(noteId: NoteId, input: EditMessageInput): ChatMessage {
    return this.database.transaction(changes, (tx) => {
      const message = requireMessage(this.repository.message(tx, input.messageId));

      if (message.noteId !== noteId) throw featureErrors.notFound('message not found');

      return this.editInTransaction(tx, input);
    });
  }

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

  postMessageInTransaction(tx: Transaction, input: PostMessageInput): ChatMessage {
    requireNote(this.repository.find(tx, input.noteId));
    const replay = this.capturedReplay(tx, input);

    if (replay) return replay;

    if (input.threadRoot !== undefined) this.assertThreadRoot(tx, input.noteId, input.threadRoot);

    const sourceIds = input.sourceIds ?? [];
    const body = textOf(input.text, sourceIds.length > 0);

    if (new Set(sourceIds).size !== sourceIds.length)
      throw featureErrors.invalidInput('duplicate attachment');

    const attachments = sourceIds.map((id) => {
      const attachment = this.repository.attachment(tx, id);

      if (!attachment) throw featureErrors.notFound('attachment not found');

      return attachment;
    });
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

    for (const [ordinal, source] of attachments.entries())
      this.repository.insertPart(tx, { messageId, ordinal, source });

    this.repository.touch(tx, input.noteId, timestamp);

    const message = requireMessage(this.repository.message(tx, messageId));

    this.questions.scheduleQuestion(tx, message);
    this.sectionTitles.scheduleSectionTitle(tx, message);

    for (const sourceId of sourceIds)
      this.sources.attachInTransaction(tx, { noteId: input.noteId, sourceId });

    return message;
  }

  private assertThreadRoot(tx: Transaction, noteId: NoteId, threadRoot: PartId): void {
    if (!this.repository.isThreadRoot(tx, noteId, threadRoot))
      throw featureErrors.invalidInput('invalid thread root');
  }

  /** A repeated capture returns the message it created; a conflicting one is rejected. */
  private capturedReplay(tx: Transaction, input: PostMessageInput): ChatMessage | null {
    if (input.captureKey === undefined) return null;

    if (input.captureKey === notebookBodyCaptureKey)
      throw featureErrors.invalidInput('Capture key is reserved for the notebook body');

    if (input.requestReply !== false || (input.sourceIds?.length ?? 0) > 0)
      throw featureErrors.invalidInput('capture keys require a text-only note');

    const id = this.repository.capturedMessage(tx, input.noteId, input.captureKey);

    if (id === null) return null;

    const existing = requireMessage(this.repository.message(tx, id));

    assertCaptureMatches(existing, input);

    return existing;
  }

  private editInTransaction(tx: Transaction, input: EditMessageInput): ChatMessage {
    const message = requireMessage(this.repository.message(tx, input.messageId));

    if (
      input.expectedActiveVersionId !== undefined &&
      message.activeVersionId !== input.expectedActiveVersionId
    )
      throw featureErrors.invalidInput('active message version changed');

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

    this.repository.copyCitations(tx, versionId, kept);
    this.repository.updateMessage(tx, message.id, questionSelection(message, versionId));
    this.repository.touch(tx, message.noteId, timestamp);

    const updated = requireMessage(this.repository.message(tx, message.id));

    this.questions.scheduleQuestion(tx, updated);
    this.sectionTitles.scheduleSectionTitle(tx, updated);

    return updated;
  }

  private storedVersion(
    tx: Transaction,
    input: SetActiveVersionInput,
    allowFailedConversion: boolean
  ) {
    const message = requireMessage(this.repository.message(tx, input.messageId));
    const version = message.versions.find((v) => v.id === input.versionId);

    if (
      !version ||
      !(
        version.status === 'complete' ||
        (allowFailedConversion && version.status === 'failed' && version.origin === 'convert')
      )
    )
      throw featureErrors.invalidInput('Invalid message version');

    return { message, version };
  }

  private finishVersionSelection(tx: Transaction, message: ChatMessage) {
    this.repository.touch(tx, message.noteId, this.clock.unixSeconds());

    const updated = requireMessage(this.repository.message(tx, message.id));

    if (updated.activeVersionId !== message.activeVersionId) {
      this.questions.scheduleQuestion(tx, updated, true);
      this.sectionTitles.scheduleSectionTitle(tx, updated);
    }

    return updated;
  }
}
