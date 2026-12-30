import type { ShortId } from '#api/ids';

import { defineSeeder } from '../../seeder.ts';
import { bytes, check, defineTable, integer, sql, sqliteBoolean, text } from '../shared.ts';
import { shorts } from './shorts.ts';

/**
 * The rendered file of a short, apart from it so that listing shorts never reads a video. The files
 * have to stay the last columns: SQLite reads through them to reach any column behind them.
 */
export const short_videos = defineTable({
  role: 'internal',
  reason: 'Rendered output of the shorts table'
})(
  'short_videos',
  {
    short_id: integer()
      .$type<ShortId>()
      .primaryKey()
      .references(() => shorts.id, { onDelete: 'cascade' }),
    /** The event this video answers; a short that has asked again since has another. */
    event_id: text().notNull(),
    /** The style it was drawn in, which the short returns to when drawing it again fails. */
    style: text().notNull(),
    duration_ms: integer().$type<bigint>().notNull(),
    voiced: sqliteBoolean().notNull(),
    poster: bytes().notNull(),
    video: bytes().notNull()
  },
  (t) => [
    check('short_videos_video_check', sql`length(${t.video}) > 0`),
    check('short_videos_duration_check', sql`${t.duration_ms} > 0`)
  ]
);

const placeholder = new Uint8Array(1);

export const shortVideosSeeder = defineSeeder(short_videos, {
  references: (reference) => ({ short: reference.required(shorts, { short_id: 'id' }) }),
  values: () => ({
    style: 'storybook',
    duration_ms: 1000n,
    poster: placeholder,
    video: placeholder
  })
});
