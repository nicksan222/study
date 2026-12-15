import { check, defineTable, index, integer, sql, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { role } from './shared.ts';

/** Recurring starts and their leased scheduler state. */
export const workflow_schedules = defineTable(role)(
  'workflow_schedules',
  {
    id: text().primaryKey(),
    workflow: text().notNull(),
    declared: integer().notNull(),
    spec: text(),
    input: text(),
    paused: integer().notNull(),
    wake_at: integer(),
    state: text(),
    revision: integer().notNull(),
    lease_owner: text(),
    lease_token: text(),
    lease_until: integer(),
    created_at: integer().notNull(),
    updated_at: integer().notNull()
  },
  (t) => [
    index('workflow_schedules_due_idx').on(t.paused, t.wake_at),
    check('workflow_schedules_spec_check', sql`${t.spec} IS NULL OR json_valid(${t.spec})`),
    check('workflow_schedules_input_check', sql`${t.input} IS NULL OR json_valid(${t.input})`),
    check('workflow_schedules_state_check', sql`${t.state} IS NULL OR json_valid(${t.state})`)
  ]
);

export const workflowSchedulesSeeder = defineSeeder(workflow_schedules);
