import type { MaterialId } from '../../../../api/ids.ts';
import { libraryContentColumns } from '../../column-types.ts';
import { entityId } from '../../columns.ts';
import { materialKinds } from '../../material-kinds.ts';
import { check, defineTable, sql, text, uniqueIndex } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';

/** Durable library content; collection and note membership never own it. */
export const materials = defineTable({
  role: 'entity',
  projection: 'feature',
  kind: 'material',
  description: 'Published learning materials and their content',
  textColumns: ['title', 'description']
})(
  'materials',
  {
    id: entityId<MaterialId>(),
    kind: text({ enum: materialKinds }).notNull(),
    ...libraryContentColumns()
  },
  (t) => [
    uniqueIndex('materials_id_kind_unique').on(t.id, t.kind),
    uniqueIndex('materials_create_key_unique').on(t.create_key),
    check(
      'materials_description_check',
      sql`${t.description} IS NULL OR length(${t.description}) <= 240`
    ),
    check(
      'materials_creation_intent_check',
      sql`(${t.create_key} IS NULL AND ${t.creation_intent} IS NULL) OR (length(${t.create_key}) BETWEEN 1 AND 200 AND json_valid(${t.creation_intent}))`
    ),
    check('materials_kind_check', sql`kind IN ('quiz','flashcards')`),
    check('materials_title_check', sql`length(trim(title)) BETWEEN 1 AND 200`),
    check(
      'materials_times_check',
      sql`id > 0 AND typeof(created_at) = 'integer' AND typeof(updated_at) = 'integer' AND created_at >= 0 AND updated_at >= created_at AND (archived_at IS NULL OR (typeof(archived_at) = 'integer' AND archived_at >= created_at))`
    )
  ]
);

export const materialsSeeder = defineSeeder(materials);
