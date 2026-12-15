import { check, defineTable, index, integer, primaryKey, sql, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { role } from './shared.ts';
import { workflow_instances } from './workflow-instances.ts';

/** Recorded step, sleep and signal outcomes, replayed in first-write order. */
export const workflow_journal = defineTable(role)(
  'workflow_journal',
  {
    instance_id: text()
      .notNull()
      .references(() => workflow_instances.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    position: integer().notNull(),
    entry: text().notNull()
  },
  (t) => [
    primaryKey({ columns: [t.instance_id, t.name] }),
    index('workflow_journal_order_idx').on(t.instance_id, t.position),
    check('workflow_journal_entry_check', sql`json_valid(${t.entry})`)
  ]
);

export const workflowJournalSeeder = defineSeeder(workflow_journal, {
  references: (reference) => ({
    instance: reference.required(workflow_instances, { instance_id: 'id' })
  }),
  values: () => ({ entry: '{}' })
});
