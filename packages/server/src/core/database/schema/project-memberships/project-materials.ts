import type { MaterialId, ProjectId } from '../../../../api/ids.ts';
import { defineTable, index, integer, primaryKey } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { materials } from '../material-versions/materials.ts';
import { projects } from '../sources/projects.ts';

/** Flat organizational links. Deleting a collection never deletes library content. */
export const project_materials = defineTable({ role: 'contributes', entity: 'material' })(
  'project_materials',
  {
    project_id: integer()
      .$type<ProjectId>()
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    material_id: integer()
      .$type<MaterialId>()
      .notNull()
      .references(() => materials.id, { onDelete: 'cascade' })
  },
  (t) => [
    primaryKey({ columns: [t.project_id, t.material_id] }),
    index('project_materials_material_idx').on(t.material_id)
  ]
);

export const projectMaterialsSeeder = defineSeeder(project_materials, {
  references: (reference) => ({
    project: reference.required(projects, { project_id: 'id' }),
    material: reference.required(materials, { material_id: 'id' })
  })
});
