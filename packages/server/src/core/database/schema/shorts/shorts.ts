import type { ErrorKind } from '#api/errors';
import type { ShortId } from '#api/ids';

import { defineSeeder } from '../../seeder.ts';
import { check, defineTable, entityId, integer, sql, text, uniqueIndex } from '../shared.ts';
import { short_requests } from './short-requests.ts';

/** One short as pages of scenes, kept beside its video so it can be drawn again in another style. */
export const shorts = defineTable({
  role: 'internal',
  reason: 'Videos restate study material that is already searchable'
})(
  'shorts',
  {
    id: entityId<ShortId>(),
    request_id: text()
      .notNull()
      .references(() => short_requests.id, { onDelete: 'cascade' }),
    title: text().notNull(),
    style: text().notNull(),
    language: text().notNull(),
    /** Position within the shorts one topic was split into. */
    part: integer().$type<bigint>().notNull(),
    parts: integer().$type<bigint>().notNull(),
    /** Order within the request, across its topics. */
    position: integer().$type<bigint>().notNull(),
    /** On the last short of a request, how many more were written than one request may keep. */
    left_out: integer().$type<bigint>().notNull().default(0n),
    pages: text().notNull(),
    pictures: text().notNull(),
    /** The event whose workflow run may still save this short's video or a failure. */
    event_id: text().notNull(),
    error_kind: text().$type<ErrorKind>(),
    created_at: integer().$type<bigint>().notNull(),
    /** When the student first watched it; drawing it again leaves this as it is. */
    watched_at: integer().$type<bigint>()
  },
  (t) => [
    uniqueIndex('shorts_request_position').on(t.request_id, t.position),
    check('shorts_part_check', sql`${t.part} BETWEEN 1 AND ${t.parts}`),
    check('shorts_pages_check', sql`json_valid(${t.pages}) AND json_valid(${t.pictures})`)
  ]
);

export const shortsSeeder = defineSeeder(shorts, {
  references: (reference) => ({
    request: reference.required(short_requests, { request_id: 'id' })
  }),
  values: () => ({
    style: 'storybook',
    language: 'english',
    part: 1n,
    parts: 1n,
    pages: '[]',
    pictures: '[]',
    error_kind: null,
    watched_at: null
  })
});
