import { check, defineTable, integer, sql, text, uniqueIndex } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { workflowEvents } from './workflow-events.ts';

/** A receipt and its durable scheduling record are committed together. */
export const workflowReceipts = defineTable({
  role: 'internal',
  reason: 'Durable execution and recovery state'
})(
  'workflow_receipts',
  {
    eventId: text('event_id')
      .notNull()
      .references(() => workflowEvents.eventId),
    subscription: text().notNull(),
    workflowVersion: integer('workflow_version').notNull(),
    inputVersion: integer('input_version').notNull(),
    executionId: text('execution_id').notNull(),
    createdAt: integer('created_at').notNull()
  },
  (t) => [
    uniqueIndex('workflow_receipts_identity_idx').on(
      t.eventId,
      t.subscription,
      t.workflowVersion,
      t.inputVersion
    ),
    uniqueIndex('workflow_receipts_execution_idx').on(t.executionId),
    check(
      'workflow_receipts_versions_positive',
      sql`${t.workflowVersion} > 0 AND ${t.inputVersion} > 0`
    )
  ]
);

export const workflowReceiptsSeeder = defineSeeder(workflowReceipts, {
  references: (reference) => ({
    event: reference.required(workflowEvents, { eventId: 'eventId' })
  })
});
