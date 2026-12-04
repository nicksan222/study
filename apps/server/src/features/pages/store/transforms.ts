/** @file Persists exact Page transform captures, publication receipts and guarded retries. */

import { StudyError } from '@study/contracts';
import type { NoteId } from '@study/contracts';
import { noteIdSchema } from '@study/contracts';
import * as t from '@study/contracts';
import { eq, inArray, or } from '@study/db';
import { page_transform_requests as requests } from '@study/db';
import { unixSeconds } from '@study/server';
import type { StoreResources } from '@study/server';
import { Schema } from 'effect';

import { intentHash } from '#server/features/pages/decoders/intent';
import {
  transformRequestCodec as requestCodec,
  transformReportCodec as reportCodec
} from '#server/features/pages/decoders/transform-request';

export function decodeTransformRequest(row: typeof requests.$inferSelect) {
  const request = Schema.decodeUnknownSync(requestCodec)(row.request);

  if (request.contextRequestId !== row.context_request_id)
    throw new StudyError('invalid_input', 'Page generation capture identity is inconsistent');

  return Schema.decodeUnknownSync(t.transformSnapshotSchema)({
    ...request,
    id: row.id,
    noteId: row.note_id,
    instruction: row.instruction,
    eventId: row.event_id,
    cancelled: row.cancelled,
    errorKind: row.error_kind,
    resultVersionId: row.result_version_id,
    report: row.report === null ? null : Schema.decodeUnknownSync(reportCodec)(row.report)
  });
}

const requestInputSchema = Schema.Struct({
  ...t.storedTransformRequestSchema.fields,
  noteId: Schema.NullOr(noteIdSchema),
  instruction: Schema.String
});

/** Page transform request row access over one transaction. */
export function makeTransformRows({ db, clock }: StoreResources) {
  function find(requestId: string) {
    const row = db.orm.query.page_transform_requests.findFirst({ where: { id: requestId } }).sync();

    return row && decodeTransformRequest(row);
  }

  function transform({ requestId }: typeof t.transformKeySchema.Type) {
    const request = find(requestId);

    if (!request) throw new StudyError('not_found', 'Page generation is unavailable');

    return request;
  }

  return {
    /** The captured request, if it exists. */
    findTransform: ({ requestId }: typeof t.transformKeySchema.Type) => find(requestId),

    transform,

    /** Cancel a note's unpublished requests and return every request it owned. */
    retireNoteRequests({ noteId, contextIds }: { noteId: NoteId; contextIds: readonly string[] }) {
      const rows = db.orm
        .select()
        .from(requests)
        .where(
          or(eq(requests.note_id, noteId), inArray(requests.context_request_id, [...contextIds]))
        )
        .all();

      for (const row of rows)
        if (row.result_version_id === null)
          db.orm
            .update(requests)
            .set({ cancelled: true, error_kind: 'cancelled' })
            .where(eq(requests.id, row.id))
            .run();

      return rows.map((row) => row.id);
    },

    /** Capture a request once per context; replays must carry the same intent. */
    requestTransform(value: typeof requestInputSchema.Type) {
      const requestId = `document/${value.contextRequestId}`;
      const hash = intentHash(requestInputSchema, value);
      const existing = db.orm.query.page_transform_requests
        .findFirst({ columns: { intent_hash: true }, where: { id: requestId } })
        .sync();

      if (existing && existing.intent_hash !== hash)
        throw new StudyError('invalid_input', 'Page request already has another intent');

      if (!existing)
        db.orm
          .insert(requests)
          .values({
            id: requestId,
            context_request_id: value.contextRequestId,
            note_id: value.noteId,
            request: Schema.encodeSync(requestCodec)(value),
            intent_hash: hash,
            instruction: value.instruction,
            event_id: requestId,
            created_at: unixSeconds(clock)
          })
          .run();

      return { created: !existing, request: transform({ requestId }) };
    },

    /** Record the published version; a replay must match the committed receipt. */
    finishTransform(
      value: typeof t.transformPublicationSchema.Type & {
        versionId: typeof t.transformSnapshotSchema.Type.resultVersionId;
      }
    ) {
      const old = transform(value);
      const hash = intentHash(t.transformPublicationSchema, {
        ...value,
        citations: [...value.citations].sort((a, b) => a.marker - b.marker)
      });
      const committed = db.orm.query.page_transform_requests
        .findFirst({ columns: { result_hash: true }, where: { id: value.requestId } })
        .sync();

      if (old.resultVersionId !== null && committed?.result_hash !== hash)
        throw new StudyError('invalid_input', 'Page result differs from its publication receipt');

      if (old.cancelled || old.eventId !== value.generationEventId)
        throw new StudyError('cancelled', 'Page generation is no longer active');

      if (old.resultVersionId !== null && old.resultVersionId !== value.versionId)
        throw new StudyError('invalid_input', 'Page generation already published');

      db.orm
        .update(requests)
        .set({
          result_version_id: value.versionId,
          result_hash: hash,
          report: Schema.encodeSync(reportCodec)(value.report),
          error_kind: null
        })
        .where(eq(requests.id, value.requestId))
        .run();

      return transform(value);
    },

    /** Move, cancel or fail an unpublished request; published requests stay unchanged. */
    changeTransform(
      value: typeof t.transformKeySchema.Type & {
        eventId?: string;
        cancel: boolean;
        errorKind: typeof t.transformSnapshotSchema.Type.errorKind;
      }
    ) {
      const old = transform(value);

      if (old.resultVersionId !== null) return old;

      db.orm
        .update(requests)
        .set({
          event_id: value.eventId ?? old.eventId,
          cancelled: value.cancel || old.cancelled,
          error_kind: value.errorKind
        })
        .where(eq(requests.id, value.requestId))
        .run();

      return transform(value);
    }
  };
}
