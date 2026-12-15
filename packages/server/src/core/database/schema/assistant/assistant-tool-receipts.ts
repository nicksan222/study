import type { VersionId } from '../../../../api/ids.ts';
import { check, defineTable, integer, primaryKey, sql, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { message_versions } from '../notes/message-versions.ts';

/** Intent is recorded before execution; results survive generation retries and reanswers. */
export const assistant_tool_receipts = defineTable({
  role: 'internal',
  reason: 'Private tool intents and results are retained for safe action replay.'
})(
  'assistant_tool_receipts',
  {
    version_id: integer()
      .$type<VersionId>()
      .notNull()
      .references(() => message_versions.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    ordinal: integer().notNull(),
    input: text().notNull(),
    result: text()
  },
  (t) => [
    primaryKey({ columns: [t.version_id, t.name, t.ordinal] }),
    check('assistant_tool_input_json', sql`json_valid(${t.input})`),
    check('assistant_tool_result_json', sql`${t.result} IS NULL OR json_valid(${t.result})`)
  ]
);

export const assistantToolReceiptsSeeder = defineSeeder(assistant_tool_receipts, {
  references: (reference) => ({
    version: reference.required(message_versions, { version_id: 'id' })
  }),
  values: () => ({ input: '{}' })
});
