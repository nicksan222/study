import type { MaterialCardId, MaterialId } from '../../../../api/ids.ts';
import { entityId } from '../../columns.ts';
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
import { materials } from '../material-versions/materials.ts';
import { flashcardsKind } from './shared.ts';

export const material_card_identities = defineTable({ role: 'contributes', entity: 'material' })(
  'material_card_identities',
  {
    id: entityId<MaterialCardId>(),
    material_id: integer().$type<MaterialId>().notNull(),
    kind: flashcardsKind()
  },
  (t) => [
    foreignKey({ columns: [t.material_id, t.kind], foreignColumns: [materials.id, materials.kind] })
      .onDelete('cascade')
      .onUpdate('restrict'),
    uniqueIndex('material_card_identities_material').on(t.id, t.material_id),
    index('material_card_identities_material_fk').on(t.material_id, t.kind),
    check('material_card_identities_kind', sql`kind = 'flashcards'`)
  ]
);

export const materialCardIdentitiesSeeder = defineSeeder(material_card_identities, {
  references: (reference) => ({
    material: reference.required(
      materials,
      { material_id: 'id', kind: 'kind' },
      { values: { kind: 'flashcards' } }
    )
  })
});
