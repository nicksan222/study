import { Injectable } from '@nestjs/common';

import type { Transaction } from '#core/database/database.service';
import {
  and,
  note_reply_sources,
  content_snapshots,
  eq,
  isNull,
  source_extraction_revisions,
  source_processing,
  sources,
  sql,
  workflowEvents
} from '#core/database/index';

import type { ReplySnapshot, PendingReplyAttachment } from '../entities/reply.entity.ts';
import * as featureErrors from '../errors.ts';

/** Pins and checks the sources and snapshots a captured reply attaches. */
@Injectable()
export class ReplyAttachmentsRepository {
  private async attachmentSource(
    tx: Transaction,
    part: {
      sourceId: typeof sources.$inferSelect.id;
      projectId: typeof sources.$inferSelect.project_id;
    },
    immutable = false
  ) {
    return tx.orm
      .select()
      .from(sources)
      .where(
        and(
          eq(sources.id, part.sourceId),
          immutable
            ? undefined
            : part.projectId === null
              ? isNull(sources.project_id)
              : eq(sources.project_id, part.projectId)
        )
      )
      .get();
  }

  async attachmentDocument(
    tx: Transaction,
    processing: typeof source_processing.$inferSelect | undefined,
    sourceId: typeof sources.$inferSelect.id
  ) {
    if (processing?.document_id == null) return undefined;

    if (
      !(await tx.orm
        .select()
        .from(source_extraction_revisions)
        .where(
          and(
            eq(source_extraction_revisions.source_id, sourceId),
            eq(source_extraction_revisions.revision, processing.revision),
            eq(source_extraction_revisions.snapshot_id, processing.document_id)
          )
        )
        .get())
    )
      return undefined;

    return tx.orm
      .select()
      .from(content_snapshots)
      .where(
        and(
          eq(content_snapshots.id, processing.document_id),
          eq(content_snapshots.source_id, sourceId)
        )
      )
      .get();
  }

  async assertSnapshotAttachments(tx: Transaction, result: ReplySnapshot, immutable = false) {
    for (const item of result.messages)
      for (const part of item.attachments) {
        const document = await tx.orm
          .select()
          .from(content_snapshots)
          .where(
            and(
              eq(content_snapshots.id, part.snapshotId),
              eq(content_snapshots.source_id, part.sourceId)
            )
          )
          .get();

        const source = await this.attachmentSource(tx, part, immutable);

        if (!document || !source)
          throw featureErrors.invalidInput('captured attachment is unavailable');
      }

    await this.assertPendingAttachments(tx, result.pendingAttachments ?? [], immutable);
  }

  private async assertPendingAttachments(
    tx: Transaction,
    parts: readonly PendingReplyAttachment[],
    immutable = false
  ) {
    for (const part of parts) {
      const source = await this.attachmentSource(tx, part, immutable);

      const processing = await tx.orm
        .select()
        .from(source_processing)
        .where(eq(source_processing.source_id, part.sourceId))
        .get();

      const failed = await tx.orm
        .select()
        .from(workflowEvents)
        .where(
          and(
            eq(workflowEvents.type, 'SourceProcessingFailed'),
            sql`json_extract(${workflowEvents.payload}, '$.sourceId') = ${String(part.sourceId)}`,
            sql`json_extract(${workflowEvents.payload}, '$.requestId') = ${part.requestId}`
          )
        )
        .get();

      if (
        !source ||
        !processing ||
        processing.revision !== part.inputRevision ||
        processing.request_id !== part.requestId ||
        failed
      )
        throw featureErrors.invalidInput('captured attachment processing is unavailable');
    }
  }

  private expected(snapshot: ReplySnapshot) {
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

  async retainReplySources(tx: Transaction, snapshot: ReplySnapshot) {
    for (const input of this.expected(snapshot)) {
      const old = await tx.orm
        .select()
        .from(note_reply_sources)
        .where(
          and(
            eq(note_reply_sources.request_id, input.request_id),
            eq(note_reply_sources.part_id, input.part_id)
          )
        )
        .get();

      if (
        old &&
        (old.source_id !== input.source_id ||
          old.revision !== input.revision ||
          (old.snapshot_id !== null && old.snapshot_id !== input.snapshot_id))
      )
        throw featureErrors.invalidInput('Captured reply source identity changed');

      await tx.orm
        .insert(note_reply_sources)
        .values(input)
        .onConflictDoUpdate({
          target: [note_reply_sources.request_id, note_reply_sources.part_id],
          set: { snapshot_id: input.snapshot_id }
        })
        .run();
    }
  }

  async assertReplySources(tx: Transaction, snapshot: ReplySnapshot) {
    const rows = await tx.orm
      .select()
      .from(note_reply_sources)
      .where(eq(note_reply_sources.request_id, snapshot.requestId))
      .all();
    const inputs = this.expected(snapshot);

    if (
      rows.length !== inputs.length ||
      inputs.some(
        (input) =>
          !rows.some(
            (row) =>
              row.part_id === input.part_id &&
              row.source_id === input.source_id &&
              row.revision === input.revision &&
              row.snapshot_id === input.snapshot_id
          )
      )
    )
      throw featureErrors.invalidInput('Captured reply source pins are unavailable');
  }
}
