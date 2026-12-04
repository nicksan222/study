/** @file Reads source retirement correlations and previews exact retained deletion blockers. */

import type { SourceId } from '@study/contracts';
import { StudyError } from '@study/contracts';
import { sql } from '@study/db';
import type { StoreResources } from '@study/server';

import { sourceDeletionBlockers } from './retention.ts';

/** Source retirement access over one transaction. */
export function makeRetirementRows({ db }: StoreResources) {
  return {
    /** Every workflow correlation that processed or published the source. */
    sourceRetirement(id: SourceId) {
      return {
        ids: db.orm
          .all<{ id: string }>(sql`
            SELECT request_id AS id FROM source_processing WHERE source_id=${id}
            UNION SELECT published_request_id FROM source_processing WHERE source_id=${id} AND published_request_id IS NOT NULL
            UNION SELECT correlation_id FROM workflow_events
              WHERE type IN ('SourceProcessingRequested','SourceCorrectionRequested','SourceProcessingFailed','SourceIndexed','SourceProjectChanged')
              AND CAST(json_extract(payload,'$.sourceId') AS TEXT)=${String(id)}
            UNION SELECT json_extract(payload,'$.event.correlationId') FROM workflow_executions
              WHERE json_extract(payload,'$.event.type') IN ('SourceProcessingRequested','SourceCorrectionRequested')
              AND CAST(json_extract(payload,'$.event.sourceId') AS TEXT)=${String(id)}
          `)
          .map((row) => row.id)
      };
    },

    /** What deleting the source removes and what blocks it, or `not_found`. */
    sourceDeletion(id: SourceId) {
      const source = db.orm.query.sources
        .findFirst({ columns: { name: true }, where: { id } })
        .sync();

      if (!source) throw new StudyError('not_found', 'sourceDeletion not found');

      const revisions = db.orm.get<{ n: bigint }>(
        sql`SELECT count(*) n FROM source_snapshots WHERE source_id=${id}`
      );
      const extractions = db.orm.get<{ n: bigint }>(
        sql`SELECT count(*) n FROM source_extraction_revisions WHERE source_id=${id}`
      );

      if (!revisions || !extractions)
        throw new StudyError('internal', 'Source deletion counts are unavailable');

      return {
        sourceId: id,
        name: source.name,
        revisionCount: revisions.n,
        extractionCount: extractions.n,
        blockedBy: sourceDeletionBlockers({ db }, id),
        retainedCopies: 'authored_outputs_and_raw_note_records' as const
      };
    }
  };
}
