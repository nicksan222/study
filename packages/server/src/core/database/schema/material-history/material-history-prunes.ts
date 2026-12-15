import type { MaterialId } from '../../../../api/ids.ts';
import { cleanupAttemptColumns } from '../../column-types.ts';
import { check, defineTable, integer, sql, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { materials } from '../material-versions/materials.ts';

/** Durable explicit intent; stores identities and policy only, never a payload audit copy. */
export const material_history_prunes = defineTable({ role: 'contributes', entity: 'material' })(
  'material_history_prunes',
  {
    operation_id: text().primaryKey(),
    material_id: integer()
      .$type<MaterialId>()
      .notNull()
      .references(() => materials.id),
    keep_latest: integer().notNull(),
    token: text().notNull(),
    selection: text().notNull(),
    status: text({ enum: ['pending', 'failed', 'completed'] }).notNull(),
    ...cleanupAttemptColumns()
  },
  (t) => [
    check(
      'material_history_prune_state',
      sql`
  ${t.keep_latest} BETWEEN 1 AND 1000 AND ${t.attempt} >= 1 AND
  length(${t.operation_id}) BETWEEN 1 AND 200 AND length(${t.token})=64 AND
  json_valid(${t.selection}) AND json_array_length(${t.selection}) <= 100 AND
  ${t.status} IN ('pending','failed','completed') AND
  ((${t.status}='completed')=(${t.completed_at} IS NOT NULL)) AND
  ((${t.status}='failed')=(${t.error_kind} IS NOT NULL))
`
    )
  ]
);

export const materialHistoryPrunesSeeder = defineSeeder(material_history_prunes, {
  references: (reference) => ({
    material: reference.required(materials, { material_id: 'id' })
  }),
  values: () => ({
    keep_latest: 1,
    token: 'a'.repeat(64),
    selection: '[]',
    status: 'pending' as const
  })
});
