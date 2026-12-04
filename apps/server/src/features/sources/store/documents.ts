/** @file Reads published and historical source documents. */

import type { ContentSnapshotId, ProjectId, SourceId } from '@study/contracts';
import { StudyError } from '@study/contracts';
import * as tables from '@study/db';
import { and, eq, isNull } from '@study/db';
import type { StoreResources } from '@study/server';

import { makeHelpers } from './rows.ts';

/** Source document access over one transaction. */
export function makeDocumentRows({ db }: StoreResources) {
  const { readDocument, find } = makeHelpers(db);

  return {
    /** The document the source currently publishes, or `not_found`. */
    sourceDocument(sourceId: SourceId) {
      find(sourceId);
      const row = db.orm
        .select({ id: tables.content_snapshots.id, meta: tables.content_snapshots.meta })
        .from(tables.source_processing)
        .innerJoin(
          tables.content_snapshots,
          eq(tables.content_snapshots.id, tables.source_processing.document_id)
        )
        .where(eq(tables.source_processing.source_id, sourceId))
        .get();

      if (!row) throw new StudyError('not_found', 'sourceDocument not found');

      return readDocument(row);
    },

    /** One retained document of a source in the given project scope, or `not_found`. */
    document(input: { id: ContentSnapshotId; sourceId: SourceId; projectId: ProjectId | null }) {
      find(input.sourceId);
      const row = db.orm
        .select({ id: tables.content_snapshots.id, meta: tables.content_snapshots.meta })
        .from(tables.content_snapshots)
        .innerJoin(tables.sources, eq(tables.sources.id, tables.content_snapshots.source_id))
        .where(
          and(
            eq(tables.content_snapshots.id, input.id),
            eq(tables.sources.id, input.sourceId),
            input.projectId === null
              ? isNull(tables.sources.project_id)
              : eq(tables.sources.project_id, input.projectId)
          )
        )
        .get();

      if (!row) throw new StudyError('not_found', 'document not found');

      return readDocument(row);
    }
  };
}
