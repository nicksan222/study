import type { ShortId } from '#api/ids';
import type * as s from '#schema';

import type { Page } from './scenes/support/pages.ts';

export type ShortRequestRow = typeof s.short_requests.$inferSelect;

export type ShortRow = typeof s.shorts.$inferSelect;

export type ShortVideoRow = typeof s.short_videos.$inferSelect;

/** A short joined with its request and what is known about its video. */
export interface ShortDetailsRow {
  readonly short: ShortRow;
  readonly request: ShortRequestRow;
  /** The event its video answers, which is not the latest one while the short is drawn again. */
  readonly eventId: string | null;
  readonly durationMs: bigint | null;
  readonly voiced: boolean | null;
  readonly bytes: bigint | null;
}

/** A short about to be stored; its pages and pictures are still values. */
export interface NewShort {
  readonly title: string;
  readonly part: number;
  readonly parts: number;
  readonly pages: readonly Page[];
  /** How many shorts would have followed this one, had one request been allowed more. */
  readonly leftOut?: number;
}

/** The video a short falls back to when drawing it again fails. */
export type DrawnVideo = Pick<ShortVideoRow, 'event_id' | 'style'>;

export interface RenderClaim {
  readonly id: ShortId;
  readonly eventId: string;
}
