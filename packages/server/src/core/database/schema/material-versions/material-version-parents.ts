import type { MaterialId, MaterialVersionId } from '../../../../api/ids.ts';
import {
  check,
  defineTable,
  foreignKey,
  index,
  integer,
  primaryKey,
  sql
} from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { material_versions } from './material-versions.ts';

export const material_version_parents = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'material_version_parents',
  {
    version_id: integer().$type<MaterialVersionId>().notNull(),
    parent_version_id: integer().$type<MaterialVersionId>().notNull(),
    material_id: integer().$type<MaterialId>().notNull()
  },
  (t) => [
    primaryKey({ columns: [t.version_id, t.parent_version_id] }),
    foreignKey({
      columns: [t.version_id, t.material_id],
      foreignColumns: [material_versions.id, material_versions.material_id]
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.parent_version_id, t.material_id],
      foreignColumns: [material_versions.id, material_versions.material_id]
    }).onDelete('cascade'),
    index('material_version_parents_parent_idx').on(t.parent_version_id, t.version_id),
    index('material_version_parents_material_idx').on(t.material_id),
    check('material_version_parents_distinct_check', sql`version_id != parent_version_id`)
  ]
);

export const materialVersionParentsSeeder = defineSeeder(material_version_parents, {
  references: (reference) => ({
    // A version depends only on published versions of its material.
    parentVersion: reference.required(
      material_versions,
      { parent_version_id: 'id', material_id: 'material_id' },
      { state: 'published' }
    ),
    version: reference.required(material_versions, {
      version_id: 'id',
      material_id: 'material_id'
    })
  })
});
