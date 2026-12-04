/** @file Reads the original bytes of a source and of its retained revisions. */

import type { SourceId, revisionExportInputSchema } from '@study/contracts';
import { StudyError } from '@study/contracts';
import * as tables from '@study/db';
import { and, eq, sql } from '@study/db';
import type { StoreResources } from '@study/server';

import { makeHelpers } from './rows.ts';

/** Source export access over one transaction. */
export function makeExportRows({ db }: StoreResources) {
  const { find } = makeHelpers(db);

  return {
    /** The source and its current original bytes, or `not_found`. */
    sourceExport(id: SourceId) {
      const source = find(id);
      const blob = db.orm.query.source_blobs.findFirst({ where: { source_id: id } }).sync();

      if (!source || !blob) throw new StudyError('not_found', 'sourceExport not found');

      return { source, bytes: new Uint8Array(blob.bytes) };
    },

    /** The exact original bytes of one retained revision. */
    revisionExport({ sourceId, revision }: typeof revisionExportInputSchema.Type) {
      const { source_snapshots: snapshots, sources } = tables;
      const row = db.orm
        .select({
          // Older revisions predate filename retention. Never label old bytes with a replacement filename.
          name: sql<string>`CASE WHEN ${snapshots.revision}=(SELECT revision FROM source_processing WHERE source_id=${sourceId}) THEN ${sources.name} ELSE ${`source-${sourceId}-revision-${revision}`} END`,
          mime: snapshots.mime,
          bytes: snapshots.bytes
        })
        .from(snapshots)
        .innerJoin(sources, eq(sources.id, snapshots.source_id))
        .where(and(eq(snapshots.source_id, sourceId), eq(snapshots.revision, revision)))
        .get();

      if (!row) throw new StudyError('not_found', 'Exact original source revision is unavailable');

      return {
        sourceId,
        revision,
        name: row.name,
        mime: row.mime,
        bytes: new Uint8Array(row.bytes)
      };
    }
  };
}
