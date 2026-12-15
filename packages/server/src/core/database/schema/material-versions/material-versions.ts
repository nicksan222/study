import type { MaterialId, MaterialVersionId } from '../../../../api/ids.ts';
import { entityId } from '../../columns.ts';
import { materialKinds, materialOperations } from '../../material-kinds.ts';
import {
  check,
  defineTable,
  desc,
  foreignKey,
  index,
  integer,
  sql,
  text,
  uniqueIndex
} from '../../schema-builder.ts';
import type { AnySQLiteColumn } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { material_generation_requests } from './material-generation-requests.ts';
import { materials } from './materials.ts';

/** Draft payloads are assembled transactionally; published snapshots are sealed by SQLite. */
export const material_versions = defineTable({ role: 'contributes', entity: 'material' })(
  'material_versions',
  {
    id: entityId<MaterialVersionId>(),
    material_id: integer().$type<MaterialId>().notNull(),
    kind: text({ enum: materialKinds }).notNull(),
    number: integer().$type<bigint>().notNull(),
    status: text({ enum: ['draft', 'published'] })
      .notNull()
      .default('draft'),
    operation: text({ enum: materialOperations }).notNull().default('original'),
    creator: text({ enum: ['user', 'agent'] })
      .notNull()
      .default('user'),
    instruction: text(),
    generation_request_id: text().references(
      (): AnySQLiteColumn => material_generation_requests.id
    ),
    language: text(),
    created_at: integer().$type<bigint>().notNull(),
    published_at: integer().$type<bigint>()
  },
  (t) => [
    foreignKey({
      columns: [t.material_id, t.kind],
      foreignColumns: [materials.id, materials.kind]
    }).onDelete('cascade'),
    uniqueIndex('material_versions_generation_request_unique').on(t.generation_request_id),
    uniqueIndex('material_versions_number_unique').on(t.material_id, t.number),
    uniqueIndex('material_versions_id_kind_unique').on(t.id, t.kind),
    uniqueIndex('material_versions_id_material_kind_unique').on(t.id, t.material_id, t.kind),
    uniqueIndex('material_versions_id_material_unique').on(t.id, t.material_id),
    index('material_versions_heads_idx').on(t.material_id, t.status, desc(t.number)),
    check(
      'material_versions_identity_check',
      sql`id > 0 AND typeof(number) = 'integer' AND number > 0`
    ),
    check(
      'material_versions_status_check',
      sql`status IN ('draft','published') AND ((status = 'published') = (published_at IS NOT NULL))`
    ),
    check('material_versions_operation_check', sql`operation IN ('original','edit','generate')`),
    check('material_versions_creator_check', sql`creator IN ('user','agent')`),
    check(
      'material_versions_language_check',
      sql`language IS NULL OR length(trim(language)) BETWEEN 1 AND 64`
    ),
    check(
      'material_versions_instruction_check',
      sql`instruction IS NULL OR length(trim(instruction)) BETWEEN 1 AND 100000`
    ),
    check(
      'material_versions_times_check',
      sql`typeof(created_at) = 'integer' AND created_at >= 0 AND (published_at IS NULL OR (typeof(published_at) = 'integer' AND published_at >= created_at))`
    )
  ]
);

export const materialVersionsSeeder = defineSeeder(material_versions, {
  references: (reference) => ({
    generationRequest: reference.optional(material_generation_requests, {
      generation_request_id: 'id'
    }),
    material: reference.required(materials, { material_id: 'id', kind: 'kind' })
  }),
  states: { published: { set: { status: 'published', published_at: 1n } } }
});
