import type { MaterialId } from '../../../../api/ids.ts';
import { defineTable, integer } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { materials } from '../material-versions/materials.ts';
import { material_deletions } from './material-deletions.ts';

export const material_deletion_members = defineTable({ role: 'contributes', entity: 'material' })(
  'material_deletion_members',
  {
    material_id: integer().$type<MaterialId>().primaryKey(),
    deletion_id: integer()
      .$type<MaterialId>()
      .notNull()
      .references(() => material_deletions.material_id)
  }
);

export const materialDeletionMembersSeeder = defineSeeder(material_deletion_members, {
  references: (reference) => ({
    material: reference.required(materials, { material_id: 'id' }, { claims: true }),
    deletion: reference.required(
      material_deletions,
      { deletion_id: 'material_id' },
      { claims: true }
    )
  }),
  align: ({ material }) => ({
    deletion: material && {
      selection: JSON.stringify([String(material.id)]),
      status: 'pending' as const
    }
  })
});
