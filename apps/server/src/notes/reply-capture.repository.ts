import { Injectable } from '@nestjs/common';
import type {
  MessageId,
  NoteId,
  PartId,
  PendingReplyAttachment,
  ReplyGeneration,
  ReplyRequestInput,
  ReplySnapshot,
  RunSelectionContext
} from '@study/contracts';
import { StudyError } from '@study/contracts';

import { Clock } from '../core/clock/clock.service.ts';
import type { Transaction } from '../core/database/database.service.ts';
import {
  and,
  asc,
  eq,
  message_parts,
  message_versions,
  messages,
  note_reply_requests,
  notes,
  source_processing,
  sources,
  sql
} from '../core/database/index.ts';
import { stringify } from '../core/workflows/schema-json.service.ts';
import { NotesRepository } from './notes.repository.ts';
import { attachmentDocument, retainReplySources } from './reply-attachments.repository.ts';
import { isAnswerTarget, keepsOriginalSelection } from './reply-identity.repository.ts';

type ReplyTarget = ReplyGeneration & { messageId: MessageId };

function generationOf(target?: ReplyTarget): ReplyGeneration | undefined {
  if (!target) return undefined;

  const { messageId: _messageId, ...generation } = target;

  return generation;
}

function historyBoundary(
  context: RunSelectionContext | undefined,
  includedMessages: number
): ReplySnapshot['historyBoundary'] {
  if (context)
    return {
      includedMessages,
      excludedMessages: context.excludedMessages,
      reason: 'note-boundary'
    };
}

type MessageRow = typeof messages.$inferSelect;

type CaptureInput = ReplyRequestInput & { requestId: string; context?: RunSelectionContext };

interface Destination {
  note: typeof notes.$inferSelect;
  existing: MessageRow | undefined;
  threadRoot: PartId | undefined;
  target: ReplyTarget | undefined;
}

function assertSnapshotTarget(
  noteId: NoteId,
  target: ReplyTarget | undefined,
  existing: MessageRow | undefined
) {
  if (target && (!existing || existing.note_id !== noteId))
    throw new StudyError('not_found', 'message not found');

  if (target?.origin === 'answer' && !isAnswerTarget(existing, target.questionVersionId))
    throw new StudyError('invalid_input', 'reanswer target must be an assistant reply');
}

/** Creates and pins the captured history, reply target and pending generation in one transaction. */
@Injectable()
export class ReplyCaptureRepository {
  constructor(
    private readonly repository: NotesRepository,
    private readonly clock: Clock
  ) {}

  capture(tx: Transaction, input: CaptureInput, target?: ReplyTarget): ReplySnapshot {
    const timestamp = this.clock.unixSeconds();
    const destination = this.destination(tx, input.noteId, input.threadRoot, target);
    const { note, existing, threadRoot } = destination;
    const captured = input.context?.messages ?? this.captureConversion(tx, existing);
    const { history, pendingAttachments } = this.captureHistory(tx, captured, threadRoot, target);

    const messageId = this.targetMessage(tx, destination, history.at(-1), timestamp);
    const versionId = this.pendingVersion(tx, messageId, destination, input.requestId, timestamp);

    const result = {
      requestId: input.requestId,
      noteId: note.id,
      messageId,
      versionId,
      contextRevision: note.context_revision,
      context: input.context,
      historyBoundary: historyBoundary(input.context, history.length),
      generation: generationOf(target),
      messages: history,
      ...(pendingAttachments.length ? { pendingAttachments } : {})
    };

    tx.orm
      .insert(note_reply_requests)
      .values({
        request_id: input.requestId,
        note_id: note.id,
        version_id: versionId,
        snapshot: stringify(result)
      })
      .run();

    retainReplySources(tx, result);
    tx.orm.update(notes).set({ updated_at: timestamp }).where(eq(notes.id, note.id)).run();

    return result;
  }

  private destination(
    tx: Transaction,
    noteId: NoteId,
    requestedThread: PartId | undefined,
    target?: ReplyTarget
  ): Destination {
    const note = tx.orm.select().from(notes).where(eq(notes.id, noteId)).get();

    if (!note) throw new StudyError('not_found', 'Note is unavailable');

    const existing =
      target && tx.orm.select().from(messages).where(eq(messages.id, target.messageId)).get();

    const threadRoot = existing?.thread_root ?? requestedThread;

    if (threadRoot != null && !this.repository.isThreadRoot(tx, note.id, threadRoot))
      throw new StudyError('invalid_input', 'invalid thread root');

    assertSnapshotTarget(note.id, target, existing);

    return { note, existing, threadRoot, target };
  }

  private targetMessage(
    tx: Transaction,
    { existing, note, threadRoot }: Destination,
    last: RunSelectionContext['messages'][number] | undefined,
    timestamp: bigint
  ) {
    return (
      existing?.id ??
      this.repository.insertMessage(tx, {
        note_id: note.id,
        role: 'assistant',
        thread_root: threadRoot ?? null,
        reply_to: last?.role === 'user' ? last.messageId : null,
        created_at: timestamp
      })
    );
  }

  private pendingVersion(
    tx: Transaction,
    messageId: MessageId,
    { existing, target }: Destination,
    requestId: string,
    timestamp: bigint
  ) {
    const values = {
      message_id: messageId,
      number: this.repository.latestVersionNumber(tx, messageId) + 1n,
      origin: target?.origin ?? 'answer',
      instruction: target?.origin === 'instruction' ? target.instruction : null,
      based_on: existing?.active_version_id ?? null,
      generation_request_id: requestId,
      status: 'pending' as const,
      text: '',
      created_at: timestamp
    };

    return keepsOriginalSelection(target)
      ? this.repository.insertVersion(tx, values)
      : this.repository.insertSelectedVersion(tx, values);
  }

  /** Reads the original complete version without changing its active selection. */
  private captureConversion(tx: Transaction, existing: MessageRow | undefined) {
    const version =
      existing?.active_version_id == null
        ? undefined
        : tx.orm
            .select()
            .from(message_versions)
            .where(
              and(
                eq(message_versions.id, existing.active_version_id),
                eq(message_versions.message_id, existing.id)
              )
            )
            .get();

    if (!existing || !version || version.status !== 'complete')
      throw new StudyError('invalid_input', 'Conversion input is unavailable');

    return [
      { messageId: existing.id, versionId: version.id, role: existing.role, text: version.text }
    ];
  }

  private captureHistory(
    tx: Transaction,
    captured: RunSelectionContext['messages'],
    threadRoot: PartId | null | undefined,
    target?: ReplyTarget
  ) {
    let totalAttachments = 0;
    const pendingAttachments: PendingReplyAttachment[] = [];

    function resolveAttachment(
      part: typeof message_parts.$inferSelect,
      messageId: typeof messages.$inferSelect.id
    ) {
      if (part.source_id === null)
        throw new StudyError('invalid_input', 'attachment is unavailable');

      const source = tx.orm.select().from(sources).where(eq(sources.id, part.source_id)).get();

      if (!source)
        throw new StudyError(
          'invalid_input',
          'attachment belongs to another project or is unavailable'
        );

      const processing = tx.orm
        .select()
        .from(source_processing)
        .where(eq(source_processing.source_id, source.id))
        .get();

      const document = attachmentDocument(tx, processing, source.id);

      if (!processing || !document || processing.published_request_id !== processing.request_id) {
        if (!processing)
          throw new StudyError('invalid_input', 'attachment processing is unavailable');

        pendingAttachments.push({
          messageId,
          partId: part.id,
          sourceId: source.id,
          sourceName: part.source_name,
          projectId: source.project_id,
          inputRevision: processing.revision,
          requestId: processing.request_id
        });

        return [];
      }

      return [
        {
          partId: part.id,
          sourceId: source.id,
          sourceName: part.source_name,
          snapshotId: document.id,
          revision: processing.revision,
          projectId: source.project_id
        }
      ];
    }

    const history = captured.map((message) => {
      const parts = tx.orm
        .select()
        .from(message_parts)
        .where(
          and(
            eq(message_parts.message_id, message.messageId),
            sql`NOT EXISTS (
          SELECT 1 FROM note_sources a JOIN messages owner ON owner.note_id=a.note_id
          WHERE owner.id=${message_parts.message_id} AND a.source_id=${message_parts.source_id}
            AND a.archived_at IS NOT NULL
        )`
          )
        )
        .orderBy(asc(message_parts.ordinal))
        .limit(21)
        .all();

      totalAttachments += parts.length;

      if (parts.length > 20 || totalAttachments > 50)
        throw new StudyError('invalid_input', 'reply context has too many attachments');

      const selectedParts =
        threadRoot != null && !target?.conversion && message === captured[0]
          ? parts.filter((part) => part.id === threadRoot)
          : parts;

      const attachments = selectedParts.flatMap((part) => {
        return resolveAttachment(part, message.messageId);
      });

      return { ...message, attachments };
    });

    return { history, pendingAttachments };
  }
}
