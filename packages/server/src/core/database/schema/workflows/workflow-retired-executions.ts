import { defineTable, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';

export const workflow_retired_executions = defineTable({
  role: 'internal',
  reason: 'Durable execution and recovery state'
})('workflow_retired_executions', {
  execution_id: text().primaryKey(),
  correlation_id: text().notNull()
});

export const workflowRetiredExecutionsSeeder = defineSeeder(workflow_retired_executions);
