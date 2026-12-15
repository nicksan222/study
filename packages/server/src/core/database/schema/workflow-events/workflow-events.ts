import { check, defineTable, index, integer, sql, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';

/** Transactional outbox; rows are retained so delivery survives process restarts. */
export const workflowEvents = defineTable({
  role: 'internal',
  reason: 'Durable execution and recovery state'
})(
  'workflow_events',
  {
    eventId: text('event_id').primaryKey(),
    type: text().notNull(),
    causationId: text('causation_id'),
    correlationId: text('correlation_id').notNull(),
    inputVersion: integer('input_version').notNull(),
    depth: integer().notNull(),
    payload: text().notNull(),
    createdAt: integer('created_at').notNull()
  },
  (t) => [
    index('workflow_events_order_idx').on(t.createdAt, t.eventId),
    index('workflow_events_type_order_idx').on(t.type, t.createdAt, t.eventId),
    check('workflow_events_payload_json', sql`json_valid(${t.payload})`),
    check('workflow_events_version_positive', sql`${t.inputVersion} > 0`),
    check('workflow_events_depth_nonnegative', sql`${t.depth} >= 0`)
  ]
);

export const workflowEventsSeeder = defineSeeder(workflowEvents, {
  values: () => ({ payload: '{}' })
});
