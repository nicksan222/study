import { agentObservationColumns } from '../../columns.ts';
import { check, defineTable, index, integer, sql, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { role } from './shared.ts';
import { workflow_instances } from './workflow-instances.ts';

/** Reconnectable agent output for one workflow run, revised on every accepted update. */
export const workflow_agent_runs = defineTable(role)(
  'workflow_agent_runs',
  {
    run_id: text().primaryKey(),
    instance_id: text()
      .notNull()
      .references(() => workflow_instances.id, { onDelete: 'cascade' }),
    step: text().notNull(),
    attempt: integer().notNull(),
    agent_id: text().notNull(),
    phase: text({ enum: ['generating', 'preparing', 'compacting'] })
      .notNull()
      .default('generating'),
    ...agentObservationColumns(),
    revision: integer().notNull(),
    updated_at: integer().notNull()
  },
  (t) => [
    index('workflow_agent_runs_instance_idx').on(t.instance_id, t.updated_at),
    check(
      'workflow_agent_runs_phase_check',
      sql`${t.phase} IN ('generating', 'preparing', 'compacting')`
    ),
    check('workflow_agent_runs_mode_check', sql`${t.mode} IN ('text', 'object')`),
    check(
      'workflow_agent_runs_status_check',
      sql`${t.status} IN ('running', 'completed', 'failed', 'cancelled')`
    ),
    check('workflow_agent_runs_tools_check', sql`json_valid(${t.tools})`),
    check('workflow_agent_runs_trace_check', sql`${t.trace} IS NULL OR json_valid(${t.trace})`)
  ]
);

export const workflowAgentRunsSeeder = defineSeeder(workflow_agent_runs, {
  references: (reference) => ({
    instance: reference.required(workflow_instances, { instance_id: 'id' })
  }),
  // Startup cancels running agents; a snapshot at rest holds settled ones.
  values: () => ({ status: 'completed' as const })
});
