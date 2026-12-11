import { Injectable } from '@nestjs/common';

import type { Transaction } from '#core/database/database.service';
import {
  executionEventCorrelationId,
  executionEventType
} from '#core/database/execution-event-sql';
import {
  and,
  asc,
  content_snapshots,
  count,
  desc,
  document_assets,
  eq,
  inArray,
  isNull,
  ne,
  note_sources,
  notInArray,
  or,
  source_extraction_revisions,
  source_processing,
  source_snapshots,
  sources,
  sql,
  workflowEvents
} from '#core/database/index';
import { jsonDigest } from '#core/workflows/schema-json.service';

import type { ContentSnapshotId, SourceId } from '../../api/ids.ts';
import type { SourceHistoryInput } from '../dto/retire-source-history.dto.ts';
import type { SourceHistoryPreview } from '../entities/source-history.entity.ts';
import type { SourceDeletionPreview } from '../entities/source.entity.ts';
import * as featureErrors from '../errors.ts';
import { SourcesRepository } from '../sources.repository.ts';
import type {
  DeletionBlocker,
  ExtractionCorrelations
} from './source-retirement.repository.types.ts';

/** Determines the exact source revisions and workflow captures a retirement affects. */
@Injectable()
export class SourceRetirementRepository {
  constructor(private readonly sources: SourcesRepository) {}

  /** Every correlation whose events or runs carry this source's content. */
  retirementCorrelations(tx: Transaction, id: SourceId): string[] {
    return tx.orm
      .all<{ id: string }>(
        sql`
          SELECT request_id AS id FROM source_processing WHERE source_id=${id}
          UNION SELECT published_request_id FROM source_processing WHERE source_id=${id} AND published_request_id IS NOT NULL
          UNION SELECT correlation_id FROM workflow_events
            WHERE type IN ('SourceProcessingRequested','SourceCorrectionRequested','SourceProcessingFailed','SourceIndexed','SourceProjectChanged')
            AND CAST(json_extract(payload,'$.sourceId') AS TEXT)=${String(id)}
          UNION SELECT ${executionEventCorrelationId(sql`input`)} FROM workflow_instances
            WHERE ${executionEventType(sql`input`)} IN ('SourceProcessingRequested','SourceCorrectionRequested')
            AND CAST(json_extract(input,'$.event.sourceId') AS TEXT)=${String(id)}
        `
      )
      .map((row) => row.id)
      .filter((value): value is string => typeof value === 'string' && value.length > 0);
  }

  private deletionBlockers(tx: Transaction, id: SourceId): DeletionBlocker[] {
    const blockedBy: DeletionBlocker[] = [];

    if (
      tx.orm.get(sql`SELECT 1 FROM (
        SELECT body.source_id FROM citations c JOIN content_snapshots body ON body.id=c.document_id WHERE body.source_id IS NOT NULL
        UNION ALL SELECT source_id FROM note_context_sources
        UNION ALL SELECT source_id FROM note_reply_sources
        UNION ALL SELECT source_id FROM page_inputs WHERE source_id IS NOT NULL
        UNION ALL SELECT source_id FROM material_evidence_inputs WHERE source_id IS NOT NULL
        UNION ALL SELECT source_id FROM learning_practice_inputs WHERE source_id IS NOT NULL
      ) WHERE source_id=${id} LIMIT 1`)
    )
      blockedBy.push('exact_inputs');

    if (
      tx.orm
        .select({ documentId: document_assets.document_id })
        .from(document_assets)
        .innerJoin(content_snapshots, eq(content_snapshots.id, document_assets.document_id))
        .where(
          and(
            eq(document_assets.source_id, id),
            or(isNull(content_snapshots.source_id), ne(content_snapshots.source_id, id))
          )
        )
        .get()
    )
      blockedBy.push('image_assets');

    return blockedBy;
  }

  deletionPreview(tx: Transaction, id: SourceId): SourceDeletionPreview {
    const source = this.sources.require(tx, id);
    const revisions = tx.orm
      .select({ n: count().mapWith(BigInt) })
      .from(source_snapshots)
      .where(eq(source_snapshots.source_id, id))
      .get();
    const extractions = tx.orm
      .select({ n: count().mapWith(BigInt) })
      .from(source_extraction_revisions)
      .where(eq(source_extraction_revisions.source_id, id))
      .get();

    return {
      sourceId: id,
      name: source.name,
      revisionCount: revisions?.n ?? 0n,
      extractionCount: extractions?.n ?? 0n,
      blockedBy: this.deletionBlockers(tx, id),
      retainedCopies: 'authored_outputs_and_raw_note_records'
    };
  }

  delete(tx: Transaction, id: SourceId): boolean {
    if (this.deletionBlockers(tx, id).length)
      throw featureErrors.invalidInput('Exact evidence or image assets retain this source');

    tx.orm
      .delete(source_extraction_revisions)
      .where(eq(source_extraction_revisions.source_id, id))
      .run();
    tx.orm.delete(content_snapshots).where(eq(content_snapshots.source_id, id)).run();
    tx.orm.delete(note_sources).where(eq(note_sources.source_id, id)).run();

    return tx.orm.delete(sources).where(eq(sources.id, id)).run().changes !== 0;
  }

  private pinned(tx: Transaction, snapshotId: ContentSnapshotId): boolean {
    return !!tx.orm.get(sql`SELECT 1 FROM (
      SELECT snapshot_id FROM note_context_sources
      UNION ALL SELECT snapshot_id FROM note_reply_sources
      UNION ALL SELECT source_snapshot_id FROM page_inputs
      UNION ALL SELECT source_snapshot_id FROM material_evidence_inputs
      UNION ALL SELECT source_snapshot_id FROM learning_practice_inputs
      UNION ALL SELECT document_id FROM source_processing
      UNION ALL SELECT document_id FROM citations
    ) WHERE snapshot_id=${snapshotId} LIMIT 1`);
  }

  historyPreview(tx: Transaction, input: SourceHistoryInput): SourceHistoryPreview {
    const source = tx.orm.select().from(sources).where(eq(sources.id, input.sourceId)).get();

    if (!source) throw featureErrors.sourceNotFound();

    const current = tx.orm
      .select()
      .from(source_processing)
      .where(eq(source_processing.source_id, input.sourceId))
      .get();
    const recent = tx.orm
      .select({ id: source_extraction_revisions.snapshot_id })
      .from(source_extraction_revisions)
      .where(eq(source_extraction_revisions.source_id, input.sourceId))
      .orderBy(desc(source_extraction_revisions.snapshot_id))
      .limit(input.keepLatest);
    const candidates = this.sources
      .extractionHistoryQuery(tx)
      .where(
        and(
          eq(source_extraction_revisions.source_id, input.sourceId),
          input.snapshotId === undefined
            ? undefined
            : eq(source_extraction_revisions.snapshot_id, input.snapshotId),
          notInArray(source_extraction_revisions.snapshot_id, recent)
        )
      )
      .orderBy(asc(source_extraction_revisions.snapshot_id))
      .limit(100)
      .all();
    const value = {
      sourceId: input.sourceId,
      keepLatest: input.keepLatest,
      ...(input.snapshotId === undefined ? {} : { snapshotId: input.snapshotId }),
      name: source.name,
      candidates,
      blockedSnapshotIds: candidates
        .filter((item) => this.pinned(tx, item.snapshotId))
        .map((item) => item.snapshotId),
      semantics: 'retire_extractions_keep_original_revisions' as const
    };

    return { ...value, token: jsonDigest({ value, current }) };
  }

  retireExtractions(tx: Transaction, sourceId: SourceId, ids: readonly ContentSnapshotId[]): void {
    if (!ids.length) return;

    tx.orm
      .delete(source_extraction_revisions)
      .where(
        and(
          eq(source_extraction_revisions.source_id, sourceId),
          inArray(source_extraction_revisions.snapshot_id, [...ids])
        )
      )
      .run();
    tx.orm
      .delete(content_snapshots)
      .where(inArray(content_snapshots.id, [...ids]))
      .run();
  }

  /** Completed captures that own a retired output, or the before text of a correction. */
  extractionCorrelations(
    tx: Transaction,
    sourceId: SourceId,
    snapshotIds: readonly ContentSnapshotId[]
  ): ExtractionCorrelations {
    if (!snapshotIds.length) return { ids: [], inputIds: [] };

    const events = tx.orm
      .select({ id: workflowEvents.correlationId, type: workflowEvents.type })
      .from(workflowEvents)
      .where(
        and(
          inArray(workflowEvents.type, ['SourceIndexed', 'SourceCorrectionRequested']),
          sql`CAST(json_extract(${workflowEvents.payload}, '$.sourceId') AS TEXT) = ${String(sourceId)}`,
          inArray(
            sql`CAST(json_extract(${workflowEvents.payload}, '$.documentId') AS INTEGER)`,
            snapshotIds
          )
        )
      )
      .orderBy(asc(workflowEvents.type), asc(workflowEvents.createdAt), asc(workflowEvents.eventId))
      .all();

    const correlations: ExtractionCorrelations = { ids: [], inputIds: [] };

    for (const { id, type } of events) {
      if (type === 'SourceIndexed') correlations.ids.push(id);
      else correlations.inputIds.push(id);
    }

    return correlations;
  }
}
