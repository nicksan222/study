/** @file Reads exact retained source extractions without following mutable processing heads. */

import type {
  SourceId,
  exactExtractionInputSchema,
  extractionHistoryInputSchema
} from '@study/contracts';
import { StudyError, documentSchema } from '@study/contracts';
import { and, asc, desc, eq, lt, or } from '@study/db';
import * as s from '@study/db';
import { decodeStoredBlock } from '@study/server';
import type { StoreResources } from '@study/server';
import { Schema } from 'effect';

/** Exact extraction access over one transaction. */
export function makeExtractionRows({ db }: StoreResources) {
  function extraction({ sourceId, revision, snapshotId }: typeof exactExtractionInputSchema.Type) {
    const row = db.orm
      .select({ meta: s.content_snapshots.meta, name: s.sources.name })
      .from(s.source_extraction_revisions)
      .innerJoin(
        s.content_snapshots,
        eq(s.content_snapshots.id, s.source_extraction_revisions.snapshot_id)
      )
      .innerJoin(s.sources, eq(s.sources.id, s.source_extraction_revisions.source_id))
      .where(
        and(
          eq(s.source_extraction_revisions.source_id, sourceId),
          eq(s.source_extraction_revisions.revision, revision),
          eq(s.source_extraction_revisions.snapshot_id, snapshotId)
        )
      )
      .get();

    if (!row) throw new StudyError('not_found', 'Exact source extraction is unavailable');

    const blocks = db.orm
      .select()
      .from(s.blocks)
      .where(eq(s.blocks.document_id, snapshotId))
      .orderBy(asc(s.blocks.ordinal))
      .all()
      .map(decodeStoredBlock);

    return {
      sourceId,
      revision,
      snapshotId,
      name: row.name,
      document: Schema.decodeUnknownSync(documentSchema)({ blocks, meta: JSON.parse(row.meta) })
    };
  }

  return {
    /** One page of retained extractions, newest revision first. */
    extractions({ sourceId, limit, before }: typeof extractionHistoryInputSchema.Type) {
      const revisions = s.source_extraction_revisions;
      const rows = db.orm
        .select({
          sourceId: revisions.source_id,
          revision: revisions.revision,
          snapshotId: revisions.snapshot_id,
          createdAt: s.content_snapshots.created_at
        })
        .from(revisions)
        .innerJoin(s.content_snapshots, eq(s.content_snapshots.id, revisions.snapshot_id))
        .where(
          and(
            eq(revisions.source_id, sourceId),
            before === undefined
              ? undefined
              : or(
                  lt(revisions.revision, before.revision),
                  and(
                    eq(revisions.revision, before.revision),
                    lt(revisions.snapshot_id, before.snapshotId)
                  )
                )
          )
        )
        .orderBy(desc(revisions.revision), desc(revisions.snapshot_id))
        .limit(limit + 1)
        .all();
      const items = rows.slice(0, limit);
      const last = items.at(-1);

      return {
        items,
        next:
          rows.length > limit && last
            ? { revision: last.revision, snapshotId: last.snapshotId }
            : null
      };
    },

    /** One exact retained extraction, or `not_found`. */
    extraction,

    /** The published extraction of the current revision; undefined while processing is pending. */
    findCurrentExtraction(id: SourceId) {
      const state = db.orm.query.source_processing.findFirst({ where: { source_id: id } }).sync();

      if (!state) throw new StudyError('not_found', 'Source is unavailable');

      if (state.request_id !== state.published_request_id || state.document_id === null)
        return undefined;

      return extraction({ sourceId: id, revision: state.revision, snapshotId: state.document_id });
    }
  };
}
