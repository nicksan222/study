/** @file Reads source processing heads and the workflow evidence of their requests. */

import type { SourceId } from '@study/contracts';
import { StudyError } from '@study/contracts';
import * as tables from '@study/db';
import { and, eq, inArray } from '@study/db';
import type { StoreResources } from '@study/server';

import { makeHelpers } from './rows.ts';

/** Source processing access over one transaction. */
export function makeProcessingRows({ db }: StoreResources) {
  const { processingRow, state } = makeHelpers(db);

  return {
    /** The processing head, or `not_found`. */
    sourceProcessing(id: SourceId) {
      const current = state(id);

      if (!current) throw new StudyError('not_found', 'sourceProcessing not found');

      return current;
    },

    sourceProcessingJob(id: SourceId) {
      const row = processingRow(id);

      if (!row) throw new StudyError('not_found', 'Source processing is unavailable');

      const events = tables.workflowEvents;
      const request = db.orm
        .select({ time: events.createdAt })
        .from(events)
        .where(
          and(
            eq(events.correlationId, row.request_id),
            eq(events.inputVersion, Number(row.revision)),
            inArray(events.type, ['SourceProcessingRequested', 'SourceCorrectionRequested'])
          )
        )
        .get();

      return {
        sourceId: id,
        revision: Number(row.revision),
        requestId: row.request_id,
        documentId: row.document_id,
        publishedRequestId: row.published_request_id,
        requestedAtMs: request ? Number(request.time) : null
      };
    },

    /** Whether the failure notice event was already recorded. */
    sourceFailureNotice(eventId: string) {
      return Boolean(
        db.orm
          .select({ eventId: tables.workflowEvents.eventId })
          .from(tables.workflowEvents)
          .where(eq(tables.workflowEvents.eventId, eventId))
          .get()
      );
    }
  };
}
