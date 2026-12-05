import { Injectable } from '@nestjs/common';

import type { Transaction } from '#core/database/database.service';
import {
  and,
  desc,
  eq,
  message_versions,
  messages,
  note_reply_requests,
  notes,
  sql,
  note_question_answers,
  asc,
  source_processing,
  workflowEvents,
  workflowReceipts,
  message_parts
} from '#core/database/index';
import { eventOf } from '#core/outbox/outbox.decorators';
import { parseStored, stringify } from '#core/workflows/schema-json.service';

import type { VersionId } from '../../api/ids.ts';
import type { ConvertMessageInput } from '../dto/message-inputs.dto.ts';
import type { ReplyVersionInput } from '../dto/message-inputs.dto.ts';
import type { ReplySnapshotInput } from '../dto/reply-inputs.dto.ts';
import { replyRequestSchema, replySnapshotSchema } from '../entities/reply.entity.ts';
import type { ReplyRequest } from '../entities/reply.entity.ts';
import * as featureErrors from '../errors.ts';
import {
  attachmentDocument,
  retainReplySources,
  assertReplySources,
  assertSnapshotAttachments
} from './reply-attachments.repository.ts';
import {
  replyTargetPredicate,
  matchesRequest,
  replyContextMatches,
  replySelectionMatches
} from './reply-identity.repository.ts';
import type { ReplyWake, ReplyWakesInput } from './reply-state.types.ts';

/** Reply state and its request ownership inside the caller’s transaction. */
@Injectable()
export class ReplyStateRepository {
  replyContext(tx: Transaction, requestId: string) {
    const row = tx.orm
      .select()
      .from(note_reply_requests)
      .where(eq(note_reply_requests.request_id, requestId))
      .get();

    if (!row) throw featureErrors.notFound('reply request not found');

    const result = parseStored(replySnapshotSchema, row.snapshot);

    const note = tx.orm.select().from(notes).where(eq(notes.id, row.note_id)).get();

    const target = tx.orm.select().from(messages).where(eq(messages.id, result.messageId)).get();

    const version = tx.orm
      .select()
      .from(message_versions)
      .where(eq(message_versions.id, row.version_id))
      .get();

    return { row, result, note, target, version };
  }

  /** Rejects stale selections and unavailable evidence before returning an actionable capture. */
  readReplySnapshot(tx: Transaction, input: ReplySnapshotInput) {
    const { row, result, note, target, version } = this.replyContext(tx, input.requestId);

    if (
      !note ||
      !matchesRequest(result, row) ||
      !replyContextMatches(result, note) ||
      !replySelectionMatches(target, version, result)
    )
      throw featureErrors.invalidInput('reply request is stale');

    assertReplySources(tx, result);
    assertSnapshotAttachments(tx, result);

    return result;
  }

  discardPending(
    tx: Transaction,
    message: typeof messages.$inferSelect,
    version: typeof message_versions.$inferSelect,
    preserveShell = false
  ) {
    const completed =
      (version.based_on === null
        ? undefined
        : tx.orm
            .select()
            .from(message_versions)
            .where(
              and(
                eq(message_versions.id, version.based_on),
                eq(message_versions.message_id, message.id),
                eq(message_versions.status, 'complete')
              )
            )
            .get()) ??
      tx.orm
        .select()
        .from(message_versions)
        .where(
          and(eq(message_versions.message_id, message.id), eq(message_versions.status, 'complete'))
        )
        .orderBy(desc(message_versions.number))
        .get();

    if (completed) {
      if (message.active_version_id === version.id)
        tx.orm
          .update(messages)
          .set({ active_version_id: completed.id })
          .where(eq(messages.id, message.id))
          .run();

      tx.orm.delete(message_versions).where(eq(message_versions.id, version.id)).run();
    } else if (preserveShell) {
      tx.orm
        .update(messages)
        .set({ active_version_id: null })
        .where(eq(messages.id, message.id))
        .run();
      tx.orm.delete(message_versions).where(eq(message_versions.id, version.id)).run();
    } else tx.orm.delete(messages).where(eq(messages.id, message.id)).run();
  }

  /** A conversion retry keeps its request ID but assigns a new generation event. */
  assertReplyEvent(tx: Transaction, requestId: string, eventId: string): void {
    const current = tx.orm
      .select({ id: workflowEvents.eventId })
      .from(workflowEvents)
      .where(
        and(
          eq(workflowEvents.type, 'NoteGenerationRequested'),
          eq(workflowEvents.correlationId, requestId)
        )
      )
      .orderBy(desc(sql`rowid`))
      .limit(1)
      .get();

    if (current?.id !== eventId)
      throw featureErrors.cancelled('Reply request has a newer generation event');
  }

  pendingVersions(
    tx: Transaction,
    noteId: typeof notes.$inferSelect.id,
    messageId?: typeof messages.$inferSelect.id
  ) {
    const pending = tx.orm
      .select({ message: messages, version: message_versions })
      .from(messages)
      .innerJoin(message_versions, eq(message_versions.message_id, messages.id))
      .where(
        and(
          eq(messages.note_id, noteId),
          messageId === undefined ? undefined : eq(messages.id, messageId),
          sql`${message_versions.status} IN ('pending','writing')`
        )
      )
      .limit(101)
      .all();

    if (pending.length > 100) throw featureErrors.invalidInput('Too many pending versions');

    return pending;
  }

  sealReplyAttachments(tx: Transaction, input: ReplySnapshotInput) {
    const snapshot = this.readReplySnapshot(tx, input);

    if (!snapshot.pendingAttachments?.length) return snapshot;

    const messages = snapshot.messages.map((message) => ({
      ...message,
      attachments: [...message.attachments]
    }));

    for (const part of snapshot.pendingAttachments) {
      const state = tx.orm
        .select()
        .from(source_processing)
        .where(eq(source_processing.source_id, part.sourceId))
        .get();

      const document = attachmentDocument(tx, state, part.sourceId);

      const message = messages.find((item) => item.messageId === part.messageId);

      if (
        !state ||
        state.revision !== part.inputRevision ||
        state.published_request_id !== part.requestId ||
        !document ||
        !message
      )
        throw featureErrors.invalidInput('attachment document is not ready');

      message.attachments.push({
        partId: part.partId,
        sourceId: part.sourceId,
        sourceName: part.sourceName,
        projectId: part.projectId,
        snapshotId: document.id,
        revision: part.inputRevision
      });
    }

    for (const message of messages) {
      const order = tx.orm
        .select()
        .from(message_parts)
        .where(eq(message_parts.message_id, message.messageId))
        .all();

      message.attachments.sort((a, b) =>
        Number(
          (order.find((part) => part.id === a.partId)?.ordinal ?? 0n) -
            (order.find((part) => part.id === b.partId)?.ordinal ?? 0n)
        )
      );
    }

    const { pendingAttachments: _pending, ...rest } = snapshot;

    const sealed = { ...rest, messages };

    tx.orm
      .update(note_reply_requests)
      .set({ snapshot: stringify(sealed) })
      .where(eq(note_reply_requests.request_id, input.requestId))
      .run();

    retainReplySources(tx, sealed);

    return sealed;
  }

  replyWakes(tx: Transaction, input: ReplyWakesInput): ReplyWake[] {
    const generationEvent = and(
      eq(workflowEvents.type, 'NoteGenerationRequested'),
      eq(workflowEvents.correlationId, note_reply_requests.request_id)
    );
    const replyReceipt = and(
      eq(workflowReceipts.eventId, workflowEvents.eventId),
      eq(workflowReceipts.subscription, 'notes/reply'),
      eq(workflowReceipts.workflowVersion, 1),
      eq(workflowReceipts.inputVersion, workflowEvents.inputVersion)
    );
    const sourceId = String(input.sourceId);
    const holdsSource = sql`(EXISTS (
      SELECT 1 FROM json_each(${note_reply_requests.snapshot}, '$.pendingAttachments') AS pending
      WHERE json_extract(pending.value, '$.sourceId') = ${sourceId}
    ) OR EXISTS (
      SELECT 1 FROM json_each(${note_reply_requests.snapshot}, '$.messages') AS captured
      JOIN json_each(captured.value, '$.attachments') AS attachment
      WHERE json_extract(attachment.value, '$.sourceId') = ${sourceId}
    ))`;
    const rows = tx.orm
      .select({
        request: note_reply_requests,
        event: workflowEvents,
        receipt: workflowReceipts
      })
      .from(note_reply_requests)
      .innerJoin(workflowEvents, generationEvent)
      .innerJoin(workflowReceipts, replyReceipt)
      .where(
        and(
          input.after ? sql`${note_reply_requests.request_id} > ${input.after}` : sql`1`,
          sql`json_array_length(${note_reply_requests.snapshot}, '$.pendingAttachments') > 0`,
          holdsSource
        )
      )
      .orderBy(asc(note_reply_requests.request_id))
      .limit(input.limit)
      .all();

    return rows.map(({ request, event, receipt }) => {
      const decoded = eventOf({ event: JSON.parse(event.payload) });

      if (
        decoded.type !== 'NoteGenerationRequested' ||
        decoded.requestId !== request.request_id ||
        decoded.noteId !== request.note_id ||
        decoded.versionId !== request.version_id
      )
        throw featureErrors.invalidInput('reply event identity mismatch');

      return {
        requestId: request.request_id,
        executionId: receipt.executionId,
        event: decoded,
        pendingAttachments:
          parseStored(replySnapshotSchema, request.snapshot).pendingAttachments ?? []
      };
    });
  }

  replyAttachmentWaitKeys(tx: Transaction, input: ReplySnapshotInput) {
    const snapshot = this.readReplySnapshot(tx, input);

    const pending = snapshot.pendingAttachments ?? [];
    const waiting = pending.some((part) => {
      const state = tx.orm
        .select()
        .from(source_processing)
        .where(eq(source_processing.source_id, part.sourceId))
        .get();

      return !state?.document_id || state.published_request_id !== part.requestId;
    });

    if (!waiting) return [];

    // A move or deletion can invalidate an already captured attachment while another is pending.
    return [
      ...new Set([
        ...pending.map((part) => part.sourceId),
        ...snapshot.messages.flatMap((message) => message.attachments.map((part) => part.sourceId))
      ])
    ];
  }

  versionForTarget(tx: Transaction, input: ReplyVersionInput) {
    return tx.orm
      .select({ version: message_versions })
      .from(message_versions)
      .innerJoin(messages, eq(messages.id, message_versions.message_id))
      .where(replyTargetPredicate(input))
      .get()?.version;
  }

  requestForVersion(tx: Transaction, versionId: VersionId) {
    return tx.orm
      .select()
      .from(note_reply_requests)
      .where(eq(note_reply_requests.version_id, versionId))
      .get();
  }

  requestById(tx: Transaction, requestId: string) {
    return tx.orm
      .select()
      .from(note_reply_requests)
      .where(eq(note_reply_requests.request_id, requestId))
      .get();
  }

  setConversionStatus(tx: Transaction, versionId: VersionId, status: 'pending' | 'failed') {
    tx.orm.update(message_versions).set({ status }).where(eq(message_versions.id, versionId)).run();
  }

  retainQuestionAnswer(
    tx: Transaction,
    versionId: VersionId,
    answer: ReplyRequest,
    guard: boolean
  ) {
    tx.orm
      .insert(note_question_answers)
      .values({
        version_id: versionId,
        request_id: answer.requestId,
        answer_message_id: answer.messageId,
        answer_version_id: answer.versionId,
        question_guard: guard
      })
      .onConflictDoNothing()
      .run();
  }

  answerForVersion(tx: Transaction, versionId: VersionId) {
    return tx.orm
      .select()
      .from(note_question_answers)
      .where(eq(note_question_answers.version_id, versionId))
      .get();
  }

  answerForRequest(tx: Transaction, requestId: string) {
    return tx.orm
      .select()
      .from(note_question_answers)
      .where(eq(note_question_answers.request_id, requestId))
      .get();
  }

  retainedConversion(tx: Transaction, input: ConvertMessageInput) {
    const versions = tx.orm
      .select({ status: message_versions.status, snapshot: note_reply_requests.snapshot })
      .from(message_versions)
      .innerJoin(note_reply_requests, eq(note_reply_requests.version_id, message_versions.id))
      .where(
        and(
          eq(message_versions.message_id, input.messageId),
          eq(message_versions.origin, 'convert'),
          eq(message_versions.based_on, input.expectedActiveVersionId)
        )
      )
      .all();

    for (const version of versions) {
      const snapshot = parseStored(replySnapshotSchema, version.snapshot);

      if (snapshot.generation?.conversion?.strategyId === input.strategyId)
        return { status: version.status, receipt: replyRequestSchema.parse(snapshot) };
    }

    return null;
  }
}
