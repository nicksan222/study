import { defineTable, primaryKey, text } from '../schema-builder.ts';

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

export const workflow_retired_executions = defineTable({
  role: 'internal',
  reason: 'Durable execution and recovery state'
})('workflow_retired_executions', {
  execution_id: text().primaryKey(),
  correlation_id: text().notNull()
});
