import { Injectable } from '@nestjs/common';
import { noteGenerationRequestedSchema, replySnapshotSchema, StudyError } from '@study/contracts';
import type {
  MessageId,
  NoteId,
  PendingReplyAttachment,
  ReplyRequest,
  ReplySnapshot,
  SourceId,
  WorkflowEvent
} from '@study/contracts';
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
  message_parts,
  message_versions,
  messages,
  note_reply_requests,
  note_reply_sources,
  note_sources,
  source_processing,
  sources,
  sql,
  workflowEvents,
  workflowReceipts
} from '@study/db';
import { z } from 'zod';

import type { Transaction } from '../core/database/database.service.ts';
import { parseStored, stringify } from '../core/workflows/schema-json.service.ts';

const savedReplySchema = replySnapshotSchema.safeExtend({
  publication: z.string().optional(),
  publicationText: z.string().optional()
});

type SavedReply = z.infer<typeof savedReplySchema>;

export type ReplyWake = {
  requestId: string;
  executionId: string;
  event: Extract<WorkflowEvent, { type: 'NoteGenerationRequested' }>;
  pendingAttachments: PendingReplyAttachment[];
};

export type ReplyWakesInput = { sourceId: SourceId; after?: string; limit: number };

export type ReplyTargetRow = typeof messages.$inferSelect;

export type ReplyVersionRow = typeof message_versions.$inferSelect;

export type ReplyAttachment = ReplySnapshot['messages'][number]['attachments'][number];

@Injectable()
export class NoteReplyRepository {
  byRequest(tx: Transaction, requestId: string) {
    return tx.orm
      .select()
      .from(note_reply_requests)
      .where(eq(note_reply_requests.request_id, requestId))
      .get();
  }

  currentEventId(tx: Transaction, requestId: string): string | undefined {
    return tx.orm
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
      .get()?.id;
  }

  byVersion(tx: Transaction, versionId: ReplyRequest['versionId']) {
    return tx.orm
      .select()
      .from(note_reply_requests)
      .where(eq(note_reply_requests.version_id, versionId))
      .get();
  }

  read(row: typeof note_reply_requests.$inferSelect): SavedReply {
    return parseStored(savedReplySchema, row.snapshot);
  }

  target(tx: Transaction, id: MessageId) {
    return tx.orm.select().from(messages).where(eq(messages.id, id)).get();
  }

  pending(tx: Transaction, noteId: NoteId, messageId?: MessageId) {
    return tx.orm
      .select({ message: messages, version: message_versions })
      .from(message_versions)
      .innerJoin(messages, eq(messages.id, message_versions.message_id))
      .where(
        and(
          eq(messages.note_id, noteId),
          messageId === undefined ? undefined : eq(messages.id, messageId),
          inArray(message_versions.status, ['pending', 'writing'])
        )
      )
      .limit(101)
      .all();
  }

  discard(
    tx: Transaction,
    message: typeof messages.$inferSelect,
    version: typeof message_versions.$inferSelect,
    preserveShell = false
  ): void {
    const complete = tx.orm
      .select()
      .from(message_versions)
      .where(
        and(eq(message_versions.message_id, message.id), eq(message_versions.status, 'complete'))
      )
      .orderBy(desc(message_versions.number))
      .all();
    const previous = complete.find((item) => item.id === version.based_on) ?? complete[0];

    if (!previous && !preserveShell) {
      tx.orm.delete(messages).where(eq(messages.id, message.id)).run();

      return;
    }

    if (message.active_version_id === version.id)
      tx.orm
        .update(messages)
        .set({ active_version_id: previous?.id ?? null })
        .where(eq(messages.id, message.id))
        .run();

    tx.orm.delete(message_versions).where(eq(message_versions.id, version.id)).run();
  }

  conversions(tx: Transaction, id: MessageId, base: ReplyRequest['versionId']) {
    return tx.orm
      .select({ row: note_reply_requests, version: message_versions })
      .from(note_reply_requests)
      .innerJoin(message_versions, eq(message_versions.id, note_reply_requests.version_id))
      .where(
        and(
          eq(message_versions.message_id, id),
          eq(message_versions.based_on, base),
          eq(message_versions.origin, 'convert')
        )
      )
      .all();
  }

  setVersion(
    tx: Transaction,
    id: ReplyRequest['versionId'],
    status: typeof message_versions.$inferSelect.status,
    text?: string
  ): void {
    tx.orm.update(message_versions).set({ status, text }).where(eq(message_versions.id, id)).run();
  }

  insert(tx: Transaction, snapshot: ReplySnapshot): void {
    tx.orm
      .insert(note_reply_requests)
      .values({
        request_id: snapshot.requestId,
        note_id: snapshot.noteId,
        version_id: snapshot.versionId,
        snapshot: stringify(savedReplySchema.parse(snapshot))
      })
      .run();

    this.retainSources(tx, snapshot);
  }

  save(tx: Transaction, snapshot: SavedReply): void {
    tx.orm
      .update(note_reply_requests)
      .set({ snapshot: stringify(savedReplySchema.parse(snapshot)) })
      .where(eq(note_reply_requests.request_id, snapshot.requestId))
      .run();
  }

  parts(tx: Transaction, id: MessageId) {
    return tx.orm
      .select()
      .from(message_parts)
      .where(
        and(
          eq(message_parts.message_id, id),
          sql`NOT EXISTS (SELECT 1 FROM ${note_sources}
        JOIN ${messages} ON ${messages.note_id}=${note_sources.note_id}
        WHERE ${messages.id}=${message_parts.message_id}
          AND ${note_sources.source_id}=${message_parts.source_id}
          AND ${note_sources.archived_at} IS NOT NULL)`
        )
      )
      .orderBy(asc(message_parts.ordinal))
      .limit(21)
      .all();
  }

  attachment(tx: Transaction, id: SourceId) {
    return tx.orm
      .select({ source: sources, state: source_processing })
      .from(sources)
      .innerJoin(source_processing, eq(source_processing.source_id, sources.id))
      .where(eq(sources.id, id))
      .get();
  }

  sourceFailed(tx: Transaction, part: PendingReplyAttachment): boolean {
    return !!tx.orm
      .select({ id: workflowEvents.eventId })
      .from(workflowEvents)
      .where(
        and(
          eq(workflowEvents.type, 'SourceProcessingFailed'),
          eq(workflowEvents.correlationId, part.requestId),
          sql`json_extract(${workflowEvents.payload}, '$.sourceId') = ${String(part.sourceId)}`
        )
      )
      .get();
  }

  retainSources(tx: Transaction, snapshot: ReplySnapshot): void {
    for (const input of sourcePins(snapshot)) {
      tx.orm
        .insert(note_reply_sources)
        .values(input)
        .onConflictDoUpdate({
          target: [note_reply_sources.request_id, note_reply_sources.part_id],
          set: { snapshot_id: input.snapshot_id },
          setWhere: and(
            eq(note_reply_sources.source_id, input.source_id),
            eq(note_reply_sources.revision, input.revision),
            isNull(note_reply_sources.snapshot_id)
          )
        })
        .run();
    }

    this.assertSources(tx, snapshot);
  }

  assertSources(tx: Transaction, snapshot: ReplySnapshot): void {
    const pins = tx.orm
      .select()
      .from(note_reply_sources)
      .where(eq(note_reply_sources.request_id, snapshot.requestId))
      .all();
    const expected = sourcePins(snapshot);

    if (
      pins.length !== expected.length ||
      expected.some(
        (input) =>
          !pins.some(
            (pin) =>
              pin.part_id === input.part_id &&
              pin.source_id === input.source_id &&
              pin.revision === input.revision &&
              pin.snapshot_id === input.snapshot_id
          )
      )
    )
      throw new StudyError('invalid_input', 'Captured reply source pins are unavailable');
  }

  wakes(tx: Transaction, input: ReplyWakesInput, subscription: string): ReplyWake[] {
    const rows = tx.orm
      .select({ request: note_reply_requests, event: workflowEvents, receipt: workflowReceipts })
      .from(note_reply_requests)
      .innerJoin(
        workflowEvents,
        and(
          eq(workflowEvents.type, 'NoteGenerationRequested'),
          eq(workflowEvents.correlationId, note_reply_requests.request_id)
        )
      )
      .innerJoin(
        workflowReceipts,
        and(
          eq(workflowReceipts.eventId, workflowEvents.eventId),
          eq(workflowReceipts.subscription, subscription)
        )
      )
      .where(
        and(
          input.after === undefined
            ? undefined
            : sql`${note_reply_requests.request_id} > ${input.after}`,
          sql`EXISTS (SELECT 1 FROM json_each(${note_reply_requests.snapshot}, '$.pendingAttachments') AS pending
          WHERE json_extract(pending.value, '$.sourceId') = ${String(input.sourceId)})`
        )
      )
      .orderBy(asc(note_reply_requests.request_id))
      .limit(input.limit)
      .all();

    return rows.map(({ request, event, receipt }) => ({
      requestId: request.request_id,
      executionId: receipt.executionId,
      event: parseStored(noteGenerationRequestedSchema, event.payload),
      pendingAttachments: this.read(request).pendingAttachments ?? []
    }));
  }
}

function sourcePins(snapshot: ReplySnapshot) {
  return [
    ...snapshot.messages.flatMap((message) =>
      message.attachments.map((part) => ({
        request_id: snapshot.requestId,
        part_id: part.partId,
        source_id: part.sourceId,
        revision: part.revision,
        snapshot_id: part.snapshotId
      }))
    ),
    ...(snapshot.pendingAttachments ?? []).map((part) => ({
      request_id: snapshot.requestId,
      part_id: part.partId,
      source_id: part.sourceId,
      revision: part.inputRevision,
      snapshot_id: null
    }))
  ];
}
