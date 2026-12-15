import type { MaterialId, MaterialVersionId } from '../../../../api/ids.ts';
import {
  check,
  defineTable,
  foreignKey,
  index,
  integer,
  sql,
  uniqueIndex
} from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { material_versions } from '../material-versions/material-versions.ts';
import { flashcardsKind } from './shared.ts';

export const material_flashcard_versions = defineTable({ role: 'contributes', entity: 'material' })(
  'material_flashcard_versions',
  {
    version_id: integer().$type<MaterialVersionId>().primaryKey(),
    material_id: integer().$type<MaterialId>().notNull(),
    kind: flashcardsKind()
  },
  (t) => [
    foreignKey({
      columns: [t.version_id, t.material_id, t.kind],
      foreignColumns: [material_versions.id, material_versions.material_id, material_versions.kind]
    })
      .onDelete('cascade')
      .onUpdate('restrict'),
    uniqueIndex('material_flashcard_versions_material').on(t.version_id, t.material_id),
    index('material_flashcard_versions_material_fk').on(t.material_id),
    check('material_flashcard_versions_kind', sql`kind = 'flashcards'`)
  ]
);

export const materialFlashcardVersionsSeeder = defineSeeder(material_flashcard_versions, {
  references: (reference) => ({
    version: reference.required(
      material_versions,
      {
        version_id: 'id',
        material_id: 'material_id',
        kind: 'kind'
      },
      { values: { kind: 'flashcards' } }
    )
  }),
  completes: [{ reference: 'version', state: 'published' }]
});
