import type { MaterialId, NoteId } from '../../../../api/ids.ts';
import {
  check,
  defineTable,
  foreignKey,
  index,
  integer,
  primaryKey,
  sql,
  uniqueIndex
} from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { materials } from '../material-versions/materials.ts';
import { notes } from '../notes/notes.ts';

export const note_materials = defineTable({ role: 'contributes', entity: 'material' })(
  'note_materials',
  {
    note_id: integer().$type<NoteId>().notNull(),
    material_id: integer().$type<MaterialId>().notNull(),
    position: integer().$type<bigint>().notNull()
  },
  (t) => [
    primaryKey({ columns: [t.note_id, t.material_id] }),
    foreignKey({
      columns: [t.note_id],
      foreignColumns: [notes.id]
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.material_id],
      foreignColumns: [materials.id]
    }).onDelete('cascade'),
    uniqueIndex('note_materials_position_unique').on(t.note_id, t.position),
    index('note_materials_material_idx').on(t.material_id, t.note_id),
    check('note_materials_position_check', sql`typeof(position) = 'integer' AND position >= 0`)
  ]
);

export const noteMaterialsSeeder = defineSeeder(note_materials, {
  references: (reference) => ({
    note: reference.required(notes, { note_id: 'id' }),
    material: reference.required(materials, { material_id: 'id' })
  })
});
