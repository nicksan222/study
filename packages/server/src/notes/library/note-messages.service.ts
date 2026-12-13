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

  async message(input: MessageIdInput): Promise<ChatMessage> {
    return this.database.read(async (tx) =>
      requireMessage(await this.repository.message(tx, input.id))
    );
  }

  async thread(input: ThreadInput): Promise<ThreadPage> {
    return this.database.read(async (tx) => {
      requireNote(await this.repository.find(tx, input.noteId));

      if (input.threadRoot !== undefined)
        await this.assertThreadRoot(tx, input.noteId, input.threadRoot);

      const ids = await this.repository.threadIds(tx, { ...input, limit: input.limit + 1 });
      const more = ids.length > input.limit;

      if (more) ids.shift();

      const items = await Array.fromAsync(ids, async (id) =>
        requireMessage(await this.repository.message(tx, id))
      );

      for (const message of items) await this.sectionTitles.scheduleSectionTitle(tx, message);

      return { items, next: more ? ids[0]! : null };
    });
  }

  async postMessage(input: PostMessageInput): Promise<ChatMessage> {
    return this.database.transaction(changes, async (tx) => {
      const message = await this.postMessageInTransaction(tx, input);
      const mentioned = [...input.text.matchAll(/(?:^|\s)(@[\p{L}\p{M}\p{N}_]+)/gu)].some(
        (match) => match[1]!.toLowerCase() === mentionLabel('assistant')
      );

      if (input.requestReply ?? mentioned)
        await this.replies.requestReply(tx, { noteId: input.noteId, threadRoot: input.threadRoot });

      await this.replies.automaticConversion(tx, message);

      if ((await this.settings.workspacePreferencesInTransaction(tx)).autoTitleNotes)
        await this.titles.scheduleAutomaticTitle(tx, input.noteId);

      return requireMessage(await this.repository.message(tx, message.id));
    });
  }

  async updateMessageDescription(input: UpdateMessageDescriptionInput): Promise<ChatMessage> {
    return this.database.transaction(changes, async (tx) => {
      const message = requireMessage(await this.repository.message(tx, input.messageId));

      if (message.role !== 'user')
        throw featureErrors.invalidInput('Only user notes have editable descriptions');

      if (await noteDeleting(tx, message.noteId))
        throw featureErrors.invalidInput('Note is being deleted');

      const description = input.description?.trim() || null;
      const current = message.description ?? null;

      if (current !== input.expectedDescription && current !== description)
        throw featureErrors.invalidInput('Message description changed');

      await this.repository.updateMessage(tx, message.id, { description });
      await this.repository.touch(tx, message.noteId, this.clock.unixSeconds());

      return requireMessage(await this.repository.message(tx, message.id));
    });
  }

  editMessage(input: EditMessageInput): Promise<ChatMessage> {
    return this.database.transaction(changes, (tx) => this.editInTransaction(tx, input));
  }

  async deleteMessage(input: MessageIdInput): Promise<boolean> {
    return this.database.transaction(changes, async (tx) => {
      const message = await this.repository.message(tx, input.id);

      if (!message) return false;

      await this.repository.deleteMessage(tx, message.id);
      await this.repository.touch(tx, message.noteId, this.clock.unixSeconds());

      return true;
    });
  }

  async deleteMessageVersion(input: SetActiveVersionInput): Promise<ChatMessage> {
    return this.database.transaction(changes, async (tx) => {
      const { message, version } = await this.storedVersion(tx, input, true);
      const remaining = message.versions.filter(
        (v) => v.id !== version.id && v.status === 'complete'
      );
      const last = remaining.at(-1);

      if (!last) throw featureErrors.invalidInput('Delete the item to remove its final version');

      if (message.activeVersionId === version.id)
        await this.repository.updateMessage(tx, message.id, questionSelection(message, last.id));

      await this.repository.deleteVersion(tx, message.id, version.id);

      return this.finishVersionSelection(tx, message);
    });
  }

  async setActiveVersion(input: SetActiveVersionInput): Promise<ChatMessage> {
    return this.database.transaction(changes, async (tx) => {
      const { message, version } = await this.storedVersion(tx, input, false);

      if (message.activeVersionId === version.id) return message;

      await this.repository.updateMessage(tx, message.id, questionSelection(message, version.id));

      return this.finishVersionSelection(tx, message);
    });
  }

  async messageVersionCitations(input: ReplyVersionInput): Promise<MessageVersionCitations> {
    return this.database.read(async (tx) => {
      if (await noteDeleting(tx, input.noteId)) throw featureErrors.notFound('Note is unavailable');

      const message = requireMessage(await this.repository.message(tx, input.messageId));

      if (
        message.noteId !== input.noteId ||
        !message.versions.some((version) => version.id === input.versionId)
      )
        throw featureErrors.notFound('message version not found');

      return { ...input, citations: await this.repository.citations(tx, input.versionId) };
    });
  }

  async editNoteNote(noteId: NoteId, input: EditMessageInput): Promise<ChatMessage> {
    return this.database.transaction(changes, async (tx) => {
      const message = requireMessage(await this.repository.message(tx, input.messageId));

      if (message.noteId !== noteId) throw featureErrors.notFound('message not found');

      return this.editInTransaction(tx, input);
    });
  }

  async postRecordingMessage(input: RecordingMessageInput): Promise<MessageId> {
    return this.database.transaction(changes, async (tx) => {
      const existing = await this.recordingPosts.prepare(tx, input);

      if (existing !== null) return existing;

      const message = await this.postMessageInTransaction(tx, {
        noteId: input.noteId,
        text: '',
        sourceIds: [input.sourceId]
      });

      return this.recordingPosts.finish(tx, input, message.id);
    });
  }

  async postMessageInTransaction(tx: Transaction, input: PostMessageInput): Promise<ChatMessage> {
    requireNote(await this.repository.find(tx, input.noteId));
    const replay = await this.capturedReplay(tx, input);

    if (replay) return replay;

    if (input.threadRoot !== undefined)
      await this.assertThreadRoot(tx, input.noteId, input.threadRoot);

    const sourceIds = input.sourceIds ?? [];
    const body = textOf(input.text, sourceIds.length > 0);

    if (new Set(sourceIds).size !== sourceIds.length)
      throw featureErrors.invalidInput('duplicate attachment');

    const attachments = await Array.fromAsync(sourceIds, async (id) => {
      const attachment = await this.repository.attachment(tx, id);

      if (!attachment) throw featureErrors.notFound('attachment not found');

      return attachment;
    });
    const timestamp = this.clock.unixSeconds();
    const messageId = await this.repository.insertMessage(tx, {
      note_id: input.noteId,
      role: 'user',
      capture_key: input.captureKey ?? null,
      format: input.format ?? 'text',
      thread_root: input.threadRoot ?? null,
      created_at: timestamp
    });

    await this.repository.insertSelectedVersion(tx, {
      message_id: messageId,
      number: 1n,
      origin: 'typed',
      status: 'complete',
      text: body,
      created_at: timestamp
    });

    for (const [ordinal, source] of attachments.entries())
      await this.repository.insertPart(tx, { messageId, ordinal, source });

    await this.repository.touch(tx, input.noteId, timestamp);

    const message = requireMessage(await this.repository.message(tx, messageId));

    await this.questions.scheduleQuestion(tx, message);
    await this.sectionTitles.scheduleSectionTitle(tx, message);

    for (const sourceId of sourceIds)
      await this.sources.attachInTransaction(tx, { noteId: input.noteId, sourceId });

    return message;
  }

  private async assertThreadRoot(
    tx: Transaction,
    noteId: NoteId,
    threadRoot: PartId
  ): Promise<void> {
    if (!(await this.repository.isThreadRoot(tx, noteId, threadRoot)))
      throw featureErrors.invalidInput('invalid thread root');
  }

  /** A repeated capture returns the message it created; a conflicting one is rejected. */
  private async capturedReplay(
    tx: Transaction,
    input: PostMessageInput
  ): Promise<ChatMessage | null> {
    if (input.captureKey === undefined) return null;

    if (input.captureKey === notebookBodyCaptureKey)
      throw featureErrors.invalidInput('Capture key is reserved for the notebook body');

    if (input.requestReply !== false || (input.sourceIds?.length ?? 0) > 0)
      throw featureErrors.invalidInput('capture keys require a text-only note');

    const id = await this.repository.capturedMessage(tx, input.noteId, input.captureKey);

    if (id === null) return null;

    const existing = requireMessage(await this.repository.message(tx, id));

    assertCaptureMatches(existing, input);

    return existing;
  }

  private async editInTransaction(tx: Transaction, input: EditMessageInput): Promise<ChatMessage> {
    const message = requireMessage(await this.repository.message(tx, input.messageId));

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
    const versionId = await this.repository.insertVersion(tx, {
      message_id: message.id,
      number: (await this.repository.latestVersionNumber(tx, message.id)) + 1n,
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

    await this.repository.copyCitations(tx, versionId, kept);
    await this.repository.updateMessage(tx, message.id, questionSelection(message, versionId));
    await this.repository.touch(tx, message.noteId, timestamp);

    const updated = requireMessage(await this.repository.message(tx, message.id));

    await this.questions.scheduleQuestion(tx, updated);
    await this.sectionTitles.scheduleSectionTitle(tx, updated);

    return updated;
  }

  private async storedVersion(
    tx: Transaction,
    input: SetActiveVersionInput,
    allowFailedConversion: boolean
  ) {
    const message = requireMessage(await this.repository.message(tx, input.messageId));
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

  private async finishVersionSelection(tx: Transaction, message: ChatMessage) {
    await this.repository.touch(tx, message.noteId, this.clock.unixSeconds());

    const updated = requireMessage(await this.repository.message(tx, message.id));

    if (updated.activeVersionId !== message.activeVersionId) {
      await this.questions.scheduleQuestion(tx, updated, true);
      await this.sectionTitles.scheduleSectionTitle(tx, updated);
    }

    return updated;
  }
}
