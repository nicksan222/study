import { Injectable } from '@nestjs/common';
import * as c from '@study/server/api';

import { Clock } from '#core/clock/clock.service';
import type { Transaction } from '#core/database/database.service';
import { and, desc, eq, inArray, isNull, or, sql } from '#core/database/index';
import { page_transform_requests as requests } from '#core/database/index';

import type { NoteId, PageVersionId } from '../../api/ids.ts';
import { intentHash } from '../decoders/intent.decoder.ts';
import type { TransformPublication } from '../dto/publish-transform.dto.ts';
import type { TransformKey } from '../dto/transform-page.dto.ts';
import type { TransformSnapshot } from '../entities/page-transform.entity.ts';
import * as featureErrors from '../errors.ts';
import {
  decodeTransformReport,
  decodeTransformRequest,
  encodeTransformReport,
  encodeTransformRequest
} from './decoders/transform-request.decoder.ts';
import { transformIntentSchema } from './page-transforms.repository.schema.ts';
import type {
  TransformIntent,
  TransformChange,
  TransformMergeQuery
} from './page-transforms.repository.types.ts';

// Generation requests

export function transformSnapshot(row: typeof requests.$inferSelect): TransformSnapshot {
  const request = decodeTransformRequest(row.request);

  if (request.contextRequestId !== row.context_request_id)
    throw featureErrors.invalidInput('Page generation capture identity is inconsistent');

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

/** Persists page generation intent, attempts and publication receipts in the caller's transaction. */
@Injectable()
export class PageTransformsRepository {
  constructor(private readonly clock: Clock) {}

  async transform({ orm }: Transaction, { requestId }: TransformKey): Promise<TransformSnapshot> {
    const row = await orm.select().from(requests).where(eq(requests.id, requestId)).get();

    if (!row) throw featureErrors.pageGenerationUnavailable();

    return transformSnapshot(row);
  }

  async findTransform(
    { orm }: Transaction,
    { requestId }: TransformKey
  ): Promise<TransformSnapshot | null> {
    const row = await orm.select().from(requests).where(eq(requests.id, requestId)).get();

    return row === undefined ? null : transformSnapshot(row);
  }

  async retireNoteRequests(
    { orm }: Transaction,
    v: { noteId: NoteId; contextIds: readonly string[] }
  ) {
    const rows = await orm
      .select()
      .from(requests)
      .where(
        or(eq(requests.note_id, v.noteId), inArray(requests.context_request_id, [...v.contextIds]))
      )
      .all();

    for (const row of rows)
      if (row.result_version_id === null)
        await orm
          .update(requests)
          .set({ cancelled: true, error_kind: 'cancelled' })
          .where(eq(requests.id, row.id))
          .run();

    return rows.map((row) => row.id);
  }

  async requestTransform(tx: Transaction, input: TransformIntent) {
    const { orm } = tx;
    const value = transformIntentSchema.parse(input);
    const requestId = `document/${value.contextRequestId}`;
    const hash = intentHash(transformIntentSchema, value);
    const existing = await orm.select().from(requests).where(eq(requests.id, requestId)).get();

    if (existing && existing.intent_hash !== hash)
      throw featureErrors.invalidInput('Page request already has another intent');

    if (!existing)
      await orm
        .insert(requests)
        .values({
          id: requestId,
          context_request_id: value.contextRequestId,
          note_id: value.noteId,
          request: encodeTransformRequest(value),
          intent_hash: hash,
          instruction: value.instruction,
          event_id: requestId,
          created_at: this.clock.unixSeconds()
        })
        .run();

    return { created: !existing, request: await this.transform(tx, { requestId }) };
  }

  async finishTransform(
    tx: Transaction,
    value: TransformPublication & { versionId: PageVersionId }
  ) {
    const { orm } = tx;
    const existing = await this.transform(tx, value);
    const hash = intentHash(c.transformPublicationSchema, {
      ...value,
      citations: [...value.citations].sort((a, b) => a.marker - b.marker)
    });
    const committed = await orm
      .select({ hash: requests.result_hash })
      .from(requests)
      .where(eq(requests.id, value.requestId))
      .get();

    if (existing.resultVersionId !== null && committed?.hash !== hash)
      throw featureErrors.invalidInput('Page result differs from its publication receipt');

    if (existing.cancelled || existing.eventId !== value.generationEventId)
      throw featureErrors.cancelled('Page generation request is inactive');

    if (existing.resultVersionId !== null && existing.resultVersionId !== value.versionId)
      throw featureErrors.invalidInput('Page generation already published');

    await orm
      .update(requests)
      .set({
        result_version_id: value.versionId,
        result_hash: hash,
        report: encodeTransformReport(value.report),
        error_kind: null
      })
      .where(eq(requests.id, value.requestId))
      .run();

    return this.transform(tx, value);
  }

  async changeTransform(tx: Transaction, value: TransformChange) {
    const { orm } = tx;
    const existing = await this.transform(tx, value);

    if (existing.resultVersionId !== null) return existing;

    await orm
      .update(requests)
      .set({
        event_id: value.eventId ?? existing.eventId,
        cancelled: value.cancel || existing.cancelled,
        error_kind: value.errorKind
      })
      .where(eq(requests.id, value.requestId))
      .run();

    return this.transform(tx, value);
  }

  async merges(
    { orm }: Transaction,
    { projectId, studyNotes, pending, offset, limit }: TransformMergeQuery
  ) {
    const requestKey = studyNotes ? '$.studyNotes' : '$.merge';
    const scope = and(
      isNull(requests.note_id),
      eq(requests.cancelled, false),
      sql`json_type(${requests.request}, ${requestKey}) = 'object'`,
      projectId === undefined
        ? undefined
        : sql`json_extract(${requests.request}, ${requestKey + '.projectId'}) = ${String(projectId)}`
    );

    return (
      await orm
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
    ).map(transformSnapshot);
  }

  async bodyCorrelations({ orm }: Transaction, ids: readonly PageVersionId[]) {
    return ids.length
      ? (
          await orm.all<{ id: string }>(
            sql`
              SELECT id FROM page_transform_requests WHERE result_version_id IN ${ids}
              UNION SELECT id FROM page_generation_requests WHERE result_version_id IN ${ids}
            `
          )
        ).map((row) => row.id)
      : [];
  }
}
