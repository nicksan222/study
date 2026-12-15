import type { MaterialVersionId } from '../../../../api/ids.ts';
import { check, defineTable, foreignKey, integer, sql, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { material_versions } from '../material-versions/material-versions.ts';

export const material_quiz_versions = defineTable({ role: 'contributes', entity: 'material' })(
  'material_quiz_versions',
  {
    version_id: integer().$type<MaterialVersionId>().primaryKey(),
    kind: text({ enum: ['quiz'] })
      .notNull()
      .default('quiz')
  },
  (t) => [
    check('material_quiz_versions_kind', sql`kind = 'quiz'`),
    foreignKey({
      columns: [t.version_id, t.kind],
      foreignColumns: [material_versions.id, material_versions.kind]
    })
      .onDelete('cascade')
      .onUpdate('restrict')
  ]
);

export const materialQuizVersionsSeeder = defineSeeder(material_quiz_versions, {
  references: (reference) => ({
    version: reference.required(
      material_versions,
      { version_id: 'id', kind: 'kind' },
      { values: { kind: 'quiz' } }
    )
  }),
  completes: [{ reference: 'version', state: 'published' }]
});
