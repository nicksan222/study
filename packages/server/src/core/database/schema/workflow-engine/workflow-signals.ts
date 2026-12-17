import { defineSeeder } from '../../seeder.ts';
import { check, defineTable, index, integer, sql, text, uniqueIndex } from '../shared.ts';
import { device, role } from './shared.ts';

/**
 * Each device's append-only signal log; that device's instances read it past their cursor. An id
 * carries its device's tag below the count, so the logs replicas merge never collide.
 */
export const workflow_signals = defineTable(role)(
  'workflow_signals',
  {
    device: device(),
    id: integer().primaryKey(),
    name: text().notNull(),
    key: text(),
    dedupe_id: text(),
    payload: text(),
    created_at: integer().notNull()
  },
  (t) => [
    index('workflow_signals_lookup_idx').on(t.device, t.name, t.key, t.id),
    uniqueIndex('workflow_signals_dedupe_idx').on(t.device, t.name, t.dedupe_id),
    check('workflow_signals_payload_check', sql`${t.payload} IS NULL OR json_valid(${t.payload})`)
  ]
);

export const workflowSignalsSeeder = defineSeeder(workflow_signals);
