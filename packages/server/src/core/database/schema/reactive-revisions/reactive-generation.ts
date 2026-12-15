import { check, defineTable, integer, sql, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';

/** Durable identity changes when the application replaces or restores its database. */
export const reactiveGeneration = defineTable({
  role: 'internal',
  reason: 'Distinguishes reactive revisions across database replacement'
})(
  'reactive_generation',
  { singleton: integer().primaryKey(), generation: text().notNull() },
  (t) => [check('reactive_generation_singleton', sql`${t.singleton} = 1`)]
);

export const reactiveGenerationSeeder = defineSeeder(reactiveGeneration);
