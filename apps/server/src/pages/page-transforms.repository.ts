import * as c from '@study/contracts';
import { StudyError } from '@study/contracts';
import type { NoteId, PageVersionId, ProjectId, TransformSnapshot } from '@study/contracts';
import type { z } from 'zod';

import { and, desc, eq, inArray, isNull, or, sql } from '../core/database/index.ts';
import { page_transform_requests as requests } from '../core/database/index.ts';
import { intentHash } from './decoders/intent.decoder.ts';
import {
  decodeTransformReport,
  decodeTransformRequest,
  encodeTransformReport,
  encodeTransformRequest
} from './decoders/transform-request.decoder.ts';
import type { StoreContext } from './page-content.repository.ts';

// Generation requests

const transformIntentSchema = c.storedTransformRequestSchema.extend({
  noteId: c.noteIdSchema.nullable(),
  instruction: c.transformSnapshotSchema.shape.instruction
});

type TransformIntent = z.infer<typeof transformIntentSchema>;

type TransformChange = {
  requestId: string;
  eventId?: string;
  cancel: boolean;
  errorKind: TransformSnapshot['errorKind'];
};

type TransformMergeQuery = {
  projectId?: ProjectId;
  studyNotes?: boolean;
  pending: boolean;
  offset: number;
  limit: number;
};

export function transformSnapshot(row: typeof requests.$inferSelect): TransformSnapshot {
  const request = decodeTransformRequest(row.request);

  if (request.contextRequestId !== row.context_request_id)
    throw new StudyError('invalid_input', 'Page generation capture identity is inconsistent');

  return c.transformSnapshotSchema.parse({
    ...request,
    id: row.id,
    noteId: row.note_id,
    instruction: row.instruction,
    eventId: row.event_id,
    cancelled: row.cancelled,
    errorKind: row.error_kind,
    resultVersionId: row.result_version_id,
    report: row.report === null ? null : decodeTransformReport(row.report)
  });
}

export function pageTransforms(ctx: StoreContext) {
  const orm = ctx.orm;

  function transform({ requestId }: { requestId: string }) {
    const row = orm.select().from(requests).where(eq(requests.id, requestId)).get();

    if (!row) throw new StudyError('not_found', 'Page generation is unavailable');

    return transformSnapshot(row);
  }

  function findTransform(v: { requestId: string }) {
    return orm.select({ id: requests.id }).from(requests).where(eq(requests.id, v.requestId)).get()
      ? transform(v)
      : null;
  }

  function retireNoteRequests(v: { noteId: NoteId; contextIds: readonly string[] }) {
    const rows = orm
      .select()
      .from(requests)
      .where(
        or(eq(requests.note_id, v.noteId), inArray(requests.context_request_id, [...v.contextIds]))
      )
      .all();

    for (const row of rows)
      if (row.result_version_id === null)
        orm
          .update(requests)
          .set({ cancelled: true, error_kind: 'cancelled' })
          .where(eq(requests.id, row.id))
          .run();

    return rows.map((row) => row.id);
  }

  function requestTransform(input: TransformIntent) {
    const value = transformIntentSchema.parse(input);
    const requestId = `document/${value.contextRequestId}`;
    const hash = intentHash(transformIntentSchema, value);
    const existing = orm.select().from(requests).where(eq(requests.id, requestId)).get();

    if (existing && existing.intent_hash !== hash)
      throw new StudyError('invalid_input', 'Page request already has another intent');

    if (!existing)
      orm
        .insert(requests)
        .values({
          id: requestId,
          context_request_id: value.contextRequestId,
          note_id: value.noteId,
          request: encodeTransformRequest(value),
          intent_hash: hash,
          instruction: value.instruction,
          event_id: requestId,
          created_at: ctx.now()
        })
        .run();

    return { created: !existing, request: transform({ requestId }) };
  }

  function finishTransform(
    value: z.infer<typeof c.transformPublicationSchema> & { versionId: PageVersionId }
  ) {
    const existing = transform(value);
    const hash = intentHash(c.transformPublicationSchema, {
      ...value,
      citations: [...value.citations].sort((a, b) => a.marker - b.marker)
    });
    const committed = orm
      .select({ hash: requests.result_hash })
      .from(requests)
      .where(eq(requests.id, value.requestId))
      .get();

    if (existing.resultVersionId !== null && committed?.hash !== hash)
      throw new StudyError('invalid_input', 'Page result differs from its publication receipt');

    if (existing.cancelled || existing.eventId !== value.generationEventId)
      throw new StudyError('cancelled', 'Page generation request is inactive');

    if (existing.resultVersionId !== null && existing.resultVersionId !== value.versionId)
      throw new StudyError('invalid_input', 'Page generation already published');

    orm
      .update(requests)
      .set({
        result_version_id: value.versionId,
        result_hash: hash,
        report: encodeTransformReport(value.report),
        error_kind: null
      })
      .where(eq(requests.id, value.requestId))
      .run();

    return transform(value);
  }

  function changeTransform(value: TransformChange) {
    const existing = transform(value);

    if (existing.resultVersionId !== null) return existing;

    orm
      .update(requests)
      .set({
        event_id: value.eventId ?? existing.eventId,
        cancelled: value.cancel || existing.cancelled,
        error_kind: value.errorKind
      })
      .where(eq(requests.id, value.requestId))
      .run();

    return transform(value);
  }

  function merges({ projectId, studyNotes, pending, offset, limit }: TransformMergeQuery) {
    const requestKey = studyNotes ? '$.studyNotes' : '$.merge';
    const scope = and(
      isNull(requests.note_id),
      eq(requests.cancelled, false),
      sql`json_type(${requests.request}, ${requestKey}) = 'object'`,
      projectId === undefined
        ? undefined
        : sql`json_extract(${requests.request}, ${requestKey + '.projectId'}) = ${String(projectId)}`
    );

    return orm
      .select()
      .from(requests)
      .where(
        and(
          scope,
          pending
            ? isNull(requests.result_version_id)
            : sql`${requests.result_version_id} IS NOT NULL`
        )
      )
      .orderBy(desc(requests.created_at), desc(requests.id))
      .offset(offset)
      .limit(limit)
      .all()
      .map(transformSnapshot);
  }

  function bodyCorrelations(ids: readonly PageVersionId[]) {
    return ids.length
      ? orm
          .all<{ id: string }>(
            sql`
              SELECT id FROM page_transform_requests WHERE result_version_id IN ${ids}
              UNION SELECT id FROM page_generation_requests WHERE result_version_id IN ${ids}
            `
          )
          .map((row) => row.id)
      : [];
  }

  return {
    transform,
    findTransform,
    retireNoteRequests,
    requestTransform,
    finishTransform,
    changeTransform,
    merges,
    bodyCorrelations
  };
}
