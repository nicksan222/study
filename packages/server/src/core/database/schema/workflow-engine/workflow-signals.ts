import {
  check,
  defineTable,
  index,
  integer,
  sql,
  text,
  uniqueIndex
} from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { role } from './shared.ts';

/** The append-only signal log; instances read it past their cursor. */
export const workflow_signals = defineTable(role)(
  'workflow_signals',
  {
    id: integer().primaryKey(),
    name: text().notNull(),
    key: text(),
    dedupe_id: text(),
    payload: text(),
    created_at: integer().notNull()
  },
  (t) => [
    index('workflow_signals_lookup_idx').on(t.name, t.key, t.id),
    uniqueIndex('workflow_signals_dedupe_idx').on(t.name, t.dedupe_id),
    check('workflow_signals_payload_check', sql`${t.payload} IS NULL OR json_valid(${t.payload})`)
  ]
);

export const workflowSignalsSeeder = defineSeeder(workflow_signals);
