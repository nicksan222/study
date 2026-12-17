import { executionEventCorrelationId } from '../../execution-event-sql.ts';
import { defineSeeder } from '../../seeder.ts';
import { check, defineTable, index, integer, sql, text } from '../shared.ts';
import { device, role } from './shared.ts';

/**
 * One durable workflow run. JSON columns hold the engine's values; a NULL `input` or `output`
 * means the value was never set, while JSON `null` is a stored null.
 */
export const workflow_instances = defineTable(role)(
  'workflow_instances',
  {
    id: text().primaryKey(),
    device: device(),
    workflow: text().notNull(),
    version: integer().notNull(),
    parent_id: text(),
    parent_close: text({ enum: ['cancel', 'terminate', 'abandon'] }),
    concurrency_key: text(),
    rate_limit_key: text(),
    priority: integer().notNull().default(0),
    schedule_id: text(),
    scheduled_at: integer(),
    status: text({
      enum: [
        'pending',
        'running',
        'suspended',
        'compensating',
        'completed',
        'failed',
        'cancelled',
        'compensation_failed'
      ]
    }).notNull(),
    input: text(),
    output: text(),
    error: text(),
    custom_status: text(),
    wake_at: integer(),
    lease_owner: text(),
    lease_token: text(),
    lease_until: integer(),
    cancel_requested: integer().notNull().default(0),
    terminate_requested: integer().notNull().default(0),
    cancel_reason: text(),
    deadline: integer(),
    waits: text().notNull().default('[]'),
    signal_cursor: integer().notNull(),
    runs: integer().notNull().default(0),
    created_at: integer().notNull(),
    updated_at: integer().notNull()
  },
  (t) => [
    index('workflow_instances_due_idx').on(t.device, t.status, t.wake_at),
    index('workflow_instances_admission_idx').on(t.created_at),
    index('workflow_instances_correlation_idx').on(
      executionEventCorrelationId(t.input),
      t.created_at
    ),
    index('workflow_instances_finished_idx').on(t.updated_at, t.id),
    index('workflow_instances_parent_idx').on(t.parent_id),
    index('workflow_instances_schedule_idx').on(t.schedule_id),
    check('workflow_instances_version_check', sql`${t.version} > 0`),
    check('workflow_instances_input_check', sql`${t.input} IS NULL OR json_valid(${t.input})`),
    check('workflow_instances_output_check', sql`${t.output} IS NULL OR json_valid(${t.output})`),
    check('workflow_instances_error_check', sql`${t.error} IS NULL OR json_valid(${t.error})`),
    check(
      'workflow_instances_custom_status_check',
      sql`${t.custom_status} IS NULL OR json_valid(${t.custom_status})`
    ),
    check('workflow_instances_waits_check', sql`json_valid(${t.waits})`)
  ]
);

export const workflowInstancesSeeder = defineSeeder(workflow_instances);
