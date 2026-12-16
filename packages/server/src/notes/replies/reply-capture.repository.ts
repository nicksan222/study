import { Injectable } from '@nestjs/common';

import { Clock } from '#core/clock/clock.service';
import type { Transaction } from '#core/database/database.service';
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
} from '#core/database/index';
import { stringify } from '#core/workflows/schema-json.service';

import type { MessageId, NoteId, PartId } from '../../api/ids.ts';
import type { RunSelectionContext } from '../entities/note-context.entity.ts';
import type {
  PendingReplyAttachment,
  ReplyGeneration,
  ReplySnapshot
} from '../entities/reply.entity.ts';
import * as featureErrors from '../errors.ts';
import { NotesRepository } from '../notes.repository.ts';
import type { MessageRow } from '../notes.types.ts';
import { ReplyAttachmentsRepository } from './reply-attachments.repository.ts';
import type { CaptureInput, Destination, ReplyTarget } from './reply-capture.types.ts';
import { isAnswerTarget, keepsOriginalSelection } from './reply-identity.repository.ts';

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

/** Creates and pins the captured history, reply target and pending generation in one transaction. */
@Injectable()
export class ReplyCaptureRepository {
  constructor(
    private readonly repository: NotesRepository,
    private readonly attachments: ReplyAttachmentsRepository,
    private readonly clock: Clock
  ) {}

  async capture(
    tx: Transaction,
    input: CaptureInput,
    target?: ReplyTarget
  ): Promise<ReplySnapshot> {
    const timestamp = this.clock.unixSeconds();
    const destination = await this.destination(tx, input.noteId, input.threadRoot, target);
    const { note, existing, threadRoot } = destination;
    const captured = input.context?.messages ?? (await this.captureConversion(tx, existing));
    const { history, pendingAttachments } = await this.captureHistory(
      tx,
      captured,
      threadRoot,
      target
    );

    const messageId = await this.targetMessage(tx, destination, history.at(-1), timestamp);
    const versionId = await this.pendingVersion(
      tx,
      messageId,
      destination,
      input.requestId,
      timestamp
    );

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

    await tx.orm
      .insert(note_reply_requests)
      .values({
        request_id: input.requestId,
        note_id: note.id,
        version_id: versionId,
        snapshot: stringify(result)
      })
      .run();

    await this.attachments.retainReplySources(tx, result);
    await tx.orm.update(notes).set({ updated_at: timestamp }).where(eq(notes.id, note.id)).run();

    return result;
  }

  private async destination(
    tx: Transaction,
    noteId: NoteId,
    requestedThread: PartId | undefined,
    target?: ReplyTarget
  ): Promise<Destination> {
    const note = await tx.orm.select().from(notes).where(eq(notes.id, noteId)).get();

    if (!note) throw featureErrors.notFound('Note is unavailable');

    const existing =
      target &&
      (await tx.orm.select().from(messages).where(eq(messages.id, target.messageId)).get());

    const threadRoot = existing?.thread_root ?? requestedThread;

    if (threadRoot != null && !(await this.repository.isThreadRoot(tx, note.id, threadRoot)))
      throw featureErrors.invalidInput('invalid thread root');

    this.assertSnapshotTarget(note.id, target, existing);

    return { note, existing, threadRoot, target };
  }

  private assertSnapshotTarget(
    noteId: NoteId,
    target: ReplyTarget | undefined,
    existing: MessageRow | undefined
  ): void {
    if (target && (!existing || existing.note_id !== noteId))
      throw featureErrors.notFound('message not found');

    if (target?.origin === 'answer' && !isAnswerTarget(existing, target.questionVersionId))
      throw featureErrors.invalidInput('reanswer target must be an assistant reply');
  }

  private async targetMessage(
    tx: Transaction,
    { existing, note, threadRoot }: Destination,
    last: RunSelectionContext['messages'][number] | undefined,
    timestamp: bigint
  ) {
    return (
      existing?.id ??
      (await this.repository.insertMessage(tx, {
        note_id: note.id,
        role: 'assistant',
        thread_root: threadRoot ?? null,
        reply_to: last?.role === 'user' ? last.messageId : null,
        created_at: timestamp
      }))
    );
  }

  private async pendingVersion(
    tx: Transaction,
    messageId: MessageId,
    { existing, target }: Destination,
    requestId: string,
    timestamp: bigint
  ) {
    const values = {
      message_id: messageId,
      number: (await this.repository.latestVersionNumber(tx, messageId)) + 1n,
      origin: target?.origin ?? 'answer',
      instruction: target?.origin === 'instruction' ? target.instruction : null,
      based_on: existing?.active_version_id ?? null,
      generation_request_id: requestId,
      status: 'pending' as const,
      text: '',
      created_at: timestamp
    };

    return keepsOriginalSelection(target)
      ? await this.repository.insertVersion(tx, values)
      : await this.repository.insertSelectedVersion(tx, values);
  }

  /** Reads the original complete version without changing its active selection. */
  private async captureConversion(tx: Transaction, existing: MessageRow | undefined) {
    const version =
      existing?.active_version_id == null
        ? undefined
        : await tx.orm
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
      throw featureErrors.invalidInput('Conversion input is unavailable');

    return [
      { messageId: existing.id, versionId: version.id, role: existing.role, text: version.text }
    ];
  }

  private async captureHistory(
    tx: Transaction,
    captured: RunSelectionContext['messages'],
    threadRoot: PartId | null | undefined,
    target?: ReplyTarget
  ) {
    let totalAttachments = 0;
    const pendingAttachments: PendingReplyAttachment[] = [];

    const resolveAttachment = async (
      part: typeof message_parts.$inferSelect,
      messageId: typeof messages.$inferSelect.id
    ) => {
      if (part.source_id === null) throw featureErrors.invalidInput('attachment is unavailable');

      const source = await tx.orm
        .select()
        .from(sources)
        .where(eq(sources.id, part.source_id))
        .get();

      if (!source)
        throw featureErrors.invalidInput('attachment belongs to another project or is unavailable');

      const processing = await tx.orm
        .select()
        .from(source_processing)
        .where(eq(source_processing.source_id, source.id))
        .get();

      const document = await this.attachments.attachmentDocument(tx, processing, source.id);

      if (!processing || !document || processing.published_request_id !== processing.request_id) {
        if (!processing) throw featureErrors.invalidInput('attachment processing is unavailable');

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
    };

    const history = [];

    for (const message of captured) {
      const parts = await tx.orm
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
        throw featureErrors.invalidInput('reply context has too many attachments');

      const selectedParts =
        threadRoot != null && !target?.conversion && message === captured[0]
          ? parts.filter((part) => part.id === threadRoot)
          : parts;

      const attachments = [];

      for (const part of selectedParts)
        attachments.push(...(await resolveAttachment(part, message.messageId)));

      history.push({ ...message, attachments });
    }

    return { history, pendingAttachments };
  }
}
