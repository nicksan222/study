import { Injectable } from '@nestjs/common';
import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  getTableName,
  isNotNull,
  lt,
  ne,
  notExists,
  or,
  sql
} from 'drizzle-orm';

import type { ErrorKind } from '#api/errors';
import type { ShortId } from '#api/ids';
import type { Transaction } from '#core/database';
import { short_requests, short_videos, shorts } from '#schema';

import type { ShortsPageInput } from './dto/shorts.dto.ts';
import type { ShortsStorage } from './entities/short.entity.ts';
import type {
  DrawnVideo,
  RenderClaim,
  ShortDetailsRow,
  ShortRequestRow,
  ShortRow,
  ShortVideoRow
} from './shorts.repository.types.ts';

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

  /** Requests that failed or have no shorts yet, newest first. */
  async openRequests(tx: Transaction): Promise<ShortRequestRow[]> {
    const written = tx
      .select({ id: shorts.id })
      .from(shorts)
      .where(eq(shorts.request_id, short_requests.id));

    return tx
      .select()
      .from(short_requests)
      .where(or(isNotNull(short_requests.error_kind), notExists(written)))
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

  async deleteRequest(tx: Transaction, id: string): Promise<boolean> {
    const deleted = await tx
      .delete(short_requests)
      .where(eq(short_requests.id, id))
      .returning({ id: short_requests.id })
      .get();

    return deleted !== undefined;
  }

  /** Deletes every request and short as if there had never been one, the count of ids included. */
  async deleteEverything(tx: Transaction): Promise<void> {
    await tx.delete(short_requests).run();
    await tx.run(sql`DELETE FROM sqlite_sequence WHERE name = ${getTableName(shorts)}`);
  }

  /** Whether any request is left, and with it any short. */
  async isEmpty(tx: Transaction): Promise<boolean> {
    return (await tx.$count(short_requests)) === 0;
  }

  async insertShort(tx: Transaction, row: Omit<ShortRow, 'id' | 'error_kind'>) {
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

  async page(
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

  async video(tx: Transaction, id: ShortId): Promise<ShortVideoRow['video'] | undefined> {
    const row = await tx
      .select({ video: short_videos.video })
      .from(short_videos)
      .where(eq(short_videos.short_id, id))
      .get();

    return row?.video;
  }

  async poster(tx: Transaction, id: ShortId): Promise<ShortVideoRow['poster'] | undefined> {
    const row = await tx
      .select({ poster: short_videos.poster })
      .from(short_videos)
      .where(eq(short_videos.short_id, id))
      .get();

    return row?.poster;
  }

  async saveVideo(tx: Transaction, { short_id, ...video }: ShortVideoRow): Promise<void> {
    await tx
      .insert(short_videos)
      .values({ short_id, ...video })
      .onConflictDoUpdate({ target: short_videos.short_id, set: video })
      .run();
  }

  /** What the stored video of a short was drawn for, if it has one. */
  async drawn(tx: Transaction, id: ShortId): Promise<DrawnVideo | undefined> {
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

  private details(tx: Transaction) {
    return tx
      .select(details)
      .from(shorts)
      .innerJoin(short_requests, eq(short_requests.id, shorts.request_id))
      .leftJoin(short_videos, eq(short_videos.short_id, shorts.id))
      .$dynamic();
  }
}
