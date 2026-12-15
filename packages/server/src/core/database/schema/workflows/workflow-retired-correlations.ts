import { defineTable, primaryKey, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';

/** Content-free fences survive payload scrubbing and duplicate event delivery. */
export const workflow_retired_correlations = defineTable({
  role: 'internal',
  reason: 'Durable execution and recovery state'
})(
  'workflow_retired_correlations',
  {
    correlation_id: text().notNull(),
    event_type: text().notNull()
  },
  (t) => [primaryKey({ columns: [t.correlation_id, t.event_type] })]
);

export const workflowRetiredCorrelationsSeeder = defineSeeder(workflow_retired_correlations);
