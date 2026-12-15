import type { MaterialCardId } from '../../../../api/ids.ts';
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
import { material_card_identities } from './material-card-identities.ts';

export const material_card_schedules = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'material_card_schedules',
  {
    card_id: integer().$type<MaterialCardId>().primaryKey(),
    due: integer().$type<bigint>().notNull(),
    last_review: integer().$type<bigint>(),
    elapsed_days: integer()
      .$type<bigint>()
      .notNull()
      .default(sql`0`),
    scheduled_days: integer()
      .$type<bigint>()
      .notNull()
      .default(sql`0`),
    learning_steps: integer()
      .$type<bigint>()
      .notNull()
      .default(sql`0`),
    state: text({ enum: ['new', 'learning', 'review', 'relearning'] }).notNull(),
    stability: real().notNull(),
    difficulty: real().notNull(),
    reps: integer().$type<bigint>().notNull(),
    lapses: integer().$type<bigint>().notNull()
  },
  (t) => [
    foreignKey({ columns: [t.card_id], foreignColumns: [material_card_identities.id] })
      .onDelete('cascade')
      .onUpdate('restrict'),
    index('material_card_schedules_due').on(t.due),
    check(
      'material_card_schedules_values',
      sql`typeof(due) = 'integer' AND due >= 0 AND state IN ('new','learning','review','relearning') AND stability >= 0 AND stability <= 36500 AND difficulty BETWEEN 1 AND 10 AND typeof(reps) = 'integer' AND typeof(lapses) = 'integer' AND reps >= 0 AND lapses BETWEEN 0 AND reps AND (last_review IS NULL OR (typeof(last_review) = 'integer' AND last_review >= 0)) AND typeof(elapsed_days) = 'integer' AND elapsed_days >= 0 AND typeof(scheduled_days) = 'integer' AND scheduled_days >= 0 AND typeof(learning_steps) = 'integer' AND learning_steps >= 0`
    )
  ]
);

export const materialCardSchedulesSeeder = defineSeeder(material_card_schedules, {
  references: (reference) => ({
    card: reference.required(material_card_identities, { card_id: 'id' })
  }),
  values: () => ({
    due: 0n,
    last_review: null,
    state: 'new' as const,
    stability: 0,
    difficulty: 1,
    reps: 0n,
    lapses: 0n
  })
});
