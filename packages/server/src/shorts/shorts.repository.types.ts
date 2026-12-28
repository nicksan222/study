import type { InferSelectModel } from 'drizzle-orm';

import type { ShortId } from '#api/ids';
import type { short_requests, short_videos, shorts } from '#schema';

import type { Page } from './scenes/pages.ts';

export type ShortRequestRow = InferSelectModel<typeof short_requests>;

export type ShortRow = InferSelectModel<typeof shorts>;

export type ShortVideoRow = InferSelectModel<typeof short_videos>;

/** A short joined with its request and what is known about its video. */
export interface ShortDetailsRow {
  readonly short: ShortRow;
  readonly request: ShortRequestRow;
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
}

export interface RenderClaim {
  readonly id: ShortId;
  readonly eventId: string;
}
