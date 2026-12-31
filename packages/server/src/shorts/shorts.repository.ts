import { Injectable } from '@nestjs/common';
import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  getTableName,
  gt,
  gte,
  isNotNull,
  isNull,
  lt,
  max,
  min,
  ne,
  notExists,
  or,
  sql
} from 'drizzle-orm';

import type { ErrorKind } from '#api/errors';
import type { ProjectId, ShortId } from '#api/ids';
import type { ContentInput } from '#api/inputs';
import type { Transaction } from '#core/database';
import { short_discards, short_requests, short_videos, shorts } from '#schema';

import type { ShortsPageInput } from './dto/shorts.dto.ts';
import type { ShortsStorage } from './entities/short.entity.ts';
import type {
  RenderClaim,
  ShortDetailsRow,
  ShortRequestRow,
  ShortRow,
  ShortVideoRow
} from './shorts.repository.types.ts';
import { storedInputs } from './support/short-view.ts';

const storedBytes = sql<bigint>`length(${short_videos.video}) + length(${short_videos.poster})`;

const details = {
  short: getTableColumns(shorts),
  request: getTableColumns(short_requests),
  eventId: short_videos.event_id,
  durationMs: short_videos.duration_ms,
  voiced: short_videos.voiced,
  bytes: sql<bigint | null>`${storedBytes}`.mapWith(BigInt)
};

/** Requests, their shorts and the rendered videos; every method runs in the caller's transaction. */
@Injectable()
export class ShortsRepository {
  async insertRequest(tx: Transaction, row: ShortRequestRow): Promise<void> {
    await tx.insert(short_requests).values(row).run();
  }

  async request(tx: Transaction, id: string): Promise<ShortRequestRow | undefined> {
    return tx.select().from(short_requests).where(eq(short_requests.id, id)).get();
  }

  /** Every request about a subject, newest first, also when several came in one second. */
  async projectRequests(tx: Transaction, projectId: ProjectId): Promise<ShortRequestRow[]> {
    return tx
      .select()
      .from(short_requests)
      .where(eq(short_requests.project_id, projectId))
      .orderBy(desc(short_requests.created_at), desc(sql`${short_requests}.rowid`))
      .all();
  }

  /** The inputs of every request a subject has had, the deleted ones included, newest first. */
  async usedInputs(tx: Transaction, projectId: ProjectId): Promise<ContentInput[][]> {
    const discarded = await tx
      .select({ inputs: short_discards.inputs, created_at: short_discards.created_at })
      .from(short_discards)
      .where(eq(short_discards.project_id, projectId))
      .orderBy(desc(short_discards.created_at), desc(sql`${short_discards}.rowid`))
      .all();

    return [...(await this.projectRequests(tx, projectId)), ...discarded]
      .toSorted((one, other) => Number(other.created_at - one.created_at))
      .map(({ inputs }) => storedInputs(inputs));
  }

  /** Requests that failed or have no shorts yet, newest first, of every subject or of one. */
  async openRequests(tx: Transaction, projectId?: ProjectId): Promise<ShortRequestRow[]> {
    const written = tx
      .select({ id: shorts.id })
      .from(shorts)
      .where(eq(shorts.request_id, short_requests.id));

    return tx
      .select()
      .from(short_requests)
      .where(
        and(
          or(isNotNull(short_requests.error_kind), notExists(written)),
          projectId === undefined ? undefined : eq(short_requests.project_id, projectId)
        )
      )
      .orderBy(desc(short_requests.created_at), asc(short_requests.id))
      .all();
  }

  async restartRequest(tx: Transaction, id: string, eventId: string): Promise<void> {
    await tx
      .update(short_requests)
      .set({ event_id: eventId, error_kind: null })
      .where(eq(short_requests.id, id))
      .run();
  }

  /** Records a failure unless the request was retried or deleted since the event. */
  async failRequest(
    tx: Transaction,
    { id, eventId }: { id: string; eventId: string },
    kind: ErrorKind
  ): Promise<void> {
    await tx
      .update(short_requests)
      .set({ error_kind: kind })
      .where(and(eq(short_requests.id, id), eq(short_requests.event_id, eventId)))
      .run();
  }

  /** Deletes a request with its shorts, and keeps only which material of its subject it used. */
  async deleteRequest(tx: Transaction, id: string): Promise<boolean> {
    const deleted = await tx
      .delete(short_requests)
      .where(eq(short_requests.id, id))
      .returning()
      .get();

    if (!deleted) return false;

    const { project_id, inputs, created_at } = deleted;

    if (project_id !== null)
      await tx.insert(short_discards).values({ id, project_id, inputs, created_at }).run();

    return true;
  }

  /** Deletes every request and short as if there had never been one, the count of ids included. */
  async deleteEverything(tx: Transaction): Promise<void> {
    await tx.delete(short_requests).run();
    await tx.delete(short_discards).run();
    await tx.run(sql`DELETE FROM sqlite_sequence WHERE name = ${getTableName(shorts)}`);
  }

  /** Whether nothing is left of any request, nor with it of any short. */
  async isEmpty(tx: Transaction): Promise<boolean> {
    return (await tx.$count(short_requests)) === 0 && (await tx.$count(short_discards)) === 0;
  }

  async insertShort(tx: Transaction, row: Omit<ShortRow, 'id' | 'error_kind' | 'watched_at'>) {
    return tx.insert(shorts).values(row).returning({ id: shorts.id }).get();
  }

  /** Whether a request has shorts, `except` the one given. */
  async hasShorts(tx: Transaction, requestId: string, except?: ShortId): Promise<boolean> {
    const found = await tx
      .select({ id: shorts.id })
      .from(shorts)
      .where(
        and(
          eq(shorts.request_id, requestId),
          except === undefined ? undefined : ne(shorts.id, except)
        )
      )
      .limit(1)
      .get();

    return found !== undefined;
  }

  /** The titles made for a subject, newest first, each named once however many parts it has. */
  async titles(tx: Transaction, projectId: ProjectId, limit: number): Promise<string[]> {
    const rows = await tx
      .select({ title: shorts.title })
      .from(shorts)
      .innerJoin(short_requests, eq(short_requests.id, shorts.request_id))
      .where(eq(short_requests.project_id, projectId))
      .groupBy(shorts.title)
      .orderBy(desc(max(shorts.id)))
      .limit(limit)
      .all();

    return rows.map(({ title }) => title);
  }

  /** Newest first, which plays the parts of a series in order: the last one was stored first. */
  async newest(
    tx: Transaction,
    { limit, before, requestId, projectId }: ShortsPageInput
  ): Promise<ShortDetailsRow[]> {
    return this.details(tx)
      .where(
        and(
          before === undefined ? undefined : lt(shorts.id, before),
          requestId === undefined ? undefined : eq(shorts.request_id, requestId),
          projectId === undefined ? undefined : eq(short_requests.project_id, projectId)
        )
      )
      .orderBy(desc(shorts.id))
      .limit(limit + 1)
      .all();
  }

  /**
   * Oldest request first. The shorts of a request are stored together, last part first, so
   * within a request the newest comes first and `after` continues below it.
   */
  async oldest(
    tx: Transaction,
    { limit, after, requestId, projectId }: ShortsPageInput
  ): Promise<ShortDetailsRow[]> {
    const batch = this.batches(tx);

    return this.details(tx)
      .innerJoin(batch, eq(batch.request_id, shorts.request_id))
      .where(
        and(
          after === undefined
            ? undefined
            : or(gt(batch.first, after), and(gte(batch.last, after), lt(shorts.id, after))),
          requestId === undefined ? undefined : eq(shorts.request_id, requestId),
          projectId === undefined ? undefined : eq(short_requests.project_id, projectId)
        )
      )
      .orderBy(asc(batch.last), desc(shorts.id))
      .limit(limit + 1)
      .all();
  }

  /** Where the feed of a subject opens: its first short nobody watched, or else its last. */
  async start(tx: Transaction, projectId: ProjectId): Promise<ShortId | null> {
    const batch = this.batches(tx);
    const ofSubject = eq(short_requests.project_id, projectId);
    const played = () =>
      tx
        .select({ id: shorts.id })
        .from(shorts)
        .innerJoin(short_requests, eq(short_requests.id, shorts.request_id))
        .innerJoin(batch, eq(batch.request_id, shorts.request_id));
    const unwatched = await played()
      .where(and(ofSubject, isNull(shorts.watched_at)))
      .orderBy(asc(batch.last), desc(shorts.id))
      .get();

    if (unwatched) return unwatched.id;

    const last = await played().where(ofSubject).orderBy(desc(batch.last), asc(shorts.id)).get();

    return last?.id ?? null;
  }

  /** The first time counts; watching a short again changes nothing. */
  async markWatched(tx: Transaction, id: ShortId, at: bigint): Promise<void> {
    await tx
      .update(shorts)
      .set({ watched_at: at })
      .where(and(eq(shorts.id, id), isNull(shorts.watched_at)))
      .run();
  }

  async find(tx: Transaction, id: ShortId): Promise<ShortDetailsRow | undefined> {
    return this.details(tx).where(eq(shorts.id, id)).get();
  }

  /** The short, only while the event that asked for its video is still the latest one. */
  async claimed(tx: Transaction, { id, eventId }: RenderClaim): Promise<ShortRow | undefined> {
    return tx
      .select()
      .from(shorts)
      .where(and(eq(shorts.id, id), eq(shorts.event_id, eventId)))
      .get();
  }

  async updateShort(
    tx: Transaction,
    id: ShortId,
    values: Partial<Pick<ShortRow, 'style' | 'event_id' | 'error_kind'>>
  ): Promise<void> {
    await tx.update(shorts).set(values).where(eq(shorts.id, id)).run();
  }

  async deleteShort(tx: Transaction, id: ShortId): Promise<void> {
    await tx.delete(shorts).where(eq(shorts.id, id)).run();
  }

  /** The stored video of a short or its poster, without reading the other. */
  async file(
    tx: Transaction,
    id: ShortId,
    name: 'video' | 'poster'
  ): Promise<ShortVideoRow['video' | 'poster'] | undefined> {
    const row = await tx
      .select({ file: short_videos[name] })
      .from(short_videos)
      .where(eq(short_videos.short_id, id))
      .get();

    return row?.file;
  }

  async saveVideo(tx: Transaction, { short_id, ...video }: ShortVideoRow): Promise<void> {
    await tx
      .insert(short_videos)
      .values({ short_id, ...video })
      .onConflictDoUpdate({ target: short_videos.short_id, set: video })
      .run();
  }

  /** What the stored video of a short was drawn for, if it has one. */
  async drawn(
    tx: Transaction,
    id: ShortId
  ): Promise<Pick<ShortVideoRow, 'event_id' | 'style'> | undefined> {
    return tx
      .select({ event_id: short_videos.event_id, style: short_videos.style })
      .from(short_videos)
      .where(eq(short_videos.short_id, id))
      .get();
  }

  async storage(tx: Transaction): Promise<ShortsStorage> {
    const row = await tx
      .select({
        count: sql<number>`count(*)`.mapWith(Number),
        bytes: sql<number>`COALESCE(SUM(${storedBytes}), 0)`.mapWith(Number)
      })
      .from(short_videos)
      .get();

    return row ?? { count: 0, bytes: 0 };
  }

  /** The first and last id stored for each request. */
  private batches(tx: Transaction) {
    return tx
      .select({
        request_id: shorts.request_id,
        first: min(shorts.id).as('first'),
        last: max(shorts.id).as('last')
      })
      .from(shorts)
      .groupBy(shorts.request_id)
      .as('batch');
  }

  private details(tx: Transaction) {
    return tx
      .select(details)
      .from(shorts)
      .innerJoin(short_requests, eq(short_requests.id, shorts.request_id))
      .leftJoin(short_videos, eq(short_videos.short_id, shorts.id))
      .$dynamic();
  }
}
