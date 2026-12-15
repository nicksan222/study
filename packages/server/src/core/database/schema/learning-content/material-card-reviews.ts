import type { MaterialCardId, MaterialVersionId } from '../../../../api/ids.ts';
import { entityId } from '../../columns.ts';
import {
  check,
  defineTable,
  foreignKey,
  index,
  integer,
  real,
  sql,
  text
} from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { material_versions } from '../material-versions/material-versions.ts';
import { material_flashcard_entries } from './material-flashcard-entries.ts';

export const material_card_reviews = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'material_card_reviews',
  {
    id: entityId<bigint>(),
    card_id: integer().$type<MaterialCardId>().notNull(),
    version_id: integer().$type<MaterialVersionId>().notNull(),
    reviewed_at: integer().$type<bigint>().notNull(),
    rating: text({ enum: ['again', 'hard', 'good', 'easy'] }).notNull(),
    elapsed_days: real().notNull()
  },
  (t) => [
    foreignKey({
      columns: [t.version_id, t.card_id],
      foreignColumns: [material_flashcard_entries.version_id, material_flashcard_entries.card_id]
    })
      .onDelete('cascade')
      .onUpdate('restrict'),
    index('material_card_reviews_entry_fk').on(t.version_id, t.card_id),
    index('material_card_reviews_card_time').on(t.card_id, t.reviewed_at),
    check(
      'material_card_reviews_values',
      sql`typeof(reviewed_at) = 'integer' AND reviewed_at >= 0 AND rating IN ('again','hard','good','easy') AND elapsed_days >= 0`
    )
  ]
);

export const materialCardReviewsSeeder = defineSeeder(material_card_reviews, {
  references: (reference) => ({
    // Reviews only reach cards of a published deck.
    published: reference.required(
      material_versions,
      { version_id: 'id' },
      { state: 'published', values: { kind: 'flashcards' } }
    ),
    version: reference.required(
      material_flashcard_entries,
      { version_id: 'version_id', card_id: 'card_id' },
      { state: 'published' }
    )
  }),
  values: () => ({ rating: 'good' as const, elapsed_days: 0 })
});
