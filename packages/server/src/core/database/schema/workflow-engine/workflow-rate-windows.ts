import { defineTable, integer, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { role } from './shared.ts';

/** Fixed rate-limit windows keyed by workflow and optional rate-limit key. */
export const workflow_rate_windows = defineTable(role)('workflow_rate_windows', {
  key: text().primaryKey(),
  window_end: integer().notNull(),
  count: integer().notNull()
});

export const workflowRateWindowsSeeder = defineSeeder(workflow_rate_windows);
