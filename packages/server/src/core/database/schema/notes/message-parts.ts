import type { MessageId, PartId, SourceId } from '../../../../api/ids.ts';
import { entityId } from '../../columns.ts';
import {
  check,
  defineTable,
  index,
  integer,
  sql,
  text,
  uniqueIndex
} from '../../schema-builder.ts';
import type { AnySQLiteColumn } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { codes_source_kind } from '../codes/codes-source-kind.ts';
import { sources } from '../sources/sources.ts';
// fallow-ignore-next-line circular-dependency -- messages points at its current part and version; both sides reference lazily
import { messages } from './messages.ts';

export const message_parts = defineTable({ role: 'contributes', entity: 'message' })(
  'message_parts',
  {
    id: entityId<PartId>(),
    message_id: integer()
      .$type<MessageId>()
      .notNull()
      .references((): AnySQLiteColumn => messages.id, { onDelete: 'cascade' }),
    ordinal: integer().$type<bigint>().notNull(),
    source_id: integer()
      .$type<SourceId>()
      .references((): AnySQLiteColumn => sources.id, { onDelete: 'set null' }),
    source_name: text().notNull(),
    source_kind: text({ enum: codes_source_kind.code.enumValues })
      .notNull()
      .references((): AnySQLiteColumn => codes_source_kind.code, {
        onDelete: 'no action'
      })
  },
  (t) => [
    index('message_parts_source_idx').on(t.source_id),
    uniqueIndex('message_parts_message_id_ordinal_unique').on(t.message_id, t.ordinal),
    check('message_parts_check_1', sql`ordinal >= 0`)
  ]
);

export const messagePartsSeeder = defineSeeder(message_parts, {
  references: (reference) => ({
    message: reference.required(messages, { message_id: 'id' }),
    source: reference.optional(sources, { source_id: 'id' })
  })
});
