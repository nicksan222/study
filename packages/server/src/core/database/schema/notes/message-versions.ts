import type { MessageId, VersionId } from '../../../../api/ids.ts';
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
import { codes_message_status } from '../codes/codes-message-status.ts';
import { codes_version_origin } from '../codes/codes-version-origin.ts';
// fallow-ignore-next-line circular-dependency -- messages points at its current part and version; both sides reference lazily
import { messages } from './messages.ts';

export const message_versions = defineTable({ role: 'contributes', entity: 'message' })(
  'message_versions',
  {
    id: entityId<VersionId>(),
    message_id: integer()
      .$type<MessageId>()
      .notNull()
      .references((): AnySQLiteColumn => messages.id, { onDelete: 'cascade' }),
    number: integer().$type<bigint>().notNull(),
    origin: text({ enum: codes_version_origin.code.enumValues })
      .notNull()
      .references((): AnySQLiteColumn => codes_version_origin.code, {
        onDelete: 'no action'
      }),
    instruction: text(),
    /** Content-free provenance survives private capture scrubbing. */
    generation_request_id: text().unique(),
    status: text({ enum: codes_message_status.code.enumValues })
      .notNull()
      .references((): AnySQLiteColumn => codes_message_status.code, {
        onDelete: 'no action'
      }),
    text: text()
      .notNull()
      .default(sql`''`),
    based_on: integer()
      .$type<VersionId>()
      .references((): AnySQLiteColumn => message_versions.id, {
        onDelete: 'set null'
      }),
    created_at: integer().$type<bigint>().notNull()
  },
  (t) => [
    uniqueIndex('message_versions_active_idx')
      .on(t.message_id)
      .where(sql`status IN ('pending', 'writing')`),
    index('message_versions_based_on_idx')
      .on(t.based_on)
      .where(sql`based_on IS NOT NULL`),
    // Offline edits can share a generation. Their IDs identify and order the siblings.
    index('message_versions_history_idx').on(t.message_id, t.number),
    check('message_versions_check_1', sql`number >= 1`),
    check('message_versions_check_2', sql`(origin = 'instruction') = (instruction IS NOT NULL)`),
    check('message_versions_check_3', sql`status = 'complete' OR text = ''`),
    // Match the whitespace removed by JavaScript String.trim().
    check(
      'message_versions_instruction_check',
      sql`instruction IS NULL OR (
        length(trim(instruction, char(9, 10, 11, 12, 13, 32, 160, 5760,
          8192, 8193, 8194, 8195, 8196, 8197, 8198, 8199, 8200, 8201, 8202,
          8232, 8233, 8239, 8287, 12288, 65279))) > 0
        AND length(instruction) <= 100000
      )`
    )
  ]
);

export const messageVersionsSeeder = defineSeeder(message_versions, {
  references: (reference) => ({
    message: reference.required(messages, { message_id: 'id' }),
    basedOn: reference.optional(message_versions, { based_on: 'id' })
  }),
  completes: [
    {
      reference: 'message',
      state: 'active',
      rows: [{ origin: 'typed', status: 'complete', text: '', number: 1n }]
    }
  ]
});
