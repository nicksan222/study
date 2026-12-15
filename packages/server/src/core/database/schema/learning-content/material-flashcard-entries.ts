import type { MaterialCardId, MaterialId, MaterialVersionId } from '../../../../api/ids.ts';
import {
  check,
  defineTable,
  foreignKey,
  index,
  integer,
  primaryKey,
  sql,
  text,
  uniqueIndex
} from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { material_card_identities } from './material-card-identities.ts';
import { material_flashcard_versions } from './material-flashcard-versions.ts';

export const material_flashcard_entries = defineTable({ role: 'contributes', entity: 'material' })(
  'material_flashcard_entries',
  {
    version_id: integer().$type<MaterialVersionId>().notNull(),
    material_id: integer().$type<MaterialId>().notNull(),
    card_id: integer().$type<MaterialCardId>().notNull(),
    position: integer().$type<bigint>().notNull(),
    front: text().notNull(),
    back: text().notNull()
  },
  (t) => [
    primaryKey({ columns: [t.version_id, t.card_id] }),
    foreignKey({
      columns: [t.version_id, t.material_id],
      foreignColumns: [
        material_flashcard_versions.version_id,
        material_flashcard_versions.material_id
      ]
    })
      .onDelete('cascade')
      .onUpdate('restrict'),
    foreignKey({
      columns: [t.card_id, t.material_id],
      foreignColumns: [material_card_identities.id, material_card_identities.material_id]
    })
      .onDelete('cascade')
      .onUpdate('restrict'),
    uniqueIndex('material_flashcard_entries_position').on(t.version_id, t.position),
    index('material_flashcard_entries_card_fk').on(t.card_id, t.material_id),
    check(
      'material_flashcard_entries_values',
      sql`typeof(position) = 'integer' AND typeof(position) = 'integer' AND position >= 0 AND length(trim(front)) > 0 AND length(trim(back)) > 0`
    )
  ]
);

export const materialFlashcardEntriesSeeder = defineSeeder(material_flashcard_entries, {
  references: (reference) => ({
    version: reference.required(material_flashcard_versions, {
      version_id: 'version_id',
      material_id: 'material_id'
    }),
    card: reference.required(material_card_identities, {
      card_id: 'id',
      material_id: 'material_id'
    })
  }),
  // A published deck holds at least one card.
  completes: [{ reference: 'version', state: 'published' }]
});
