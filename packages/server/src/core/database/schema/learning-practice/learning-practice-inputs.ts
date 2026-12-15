import type { PageVersionId } from '../../../../api/ids.ts';
import {
  exactContentInputColumns,
  exactContentInputConstraints
} from '../../exact-content-input.ts';
import { check, defineTable, index, integer, primaryKey, sql, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { page_versions } from '../pages/page-versions.ts';
import { source_extraction_revisions } from '../source-processing/source-extraction-revisions.ts';
import { learning_practice_slots } from './learning-practice-slots.ts';

export const learning_practice_inputs = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'learning_practice_inputs',
  {
    slot_id: text()
      .notNull()
      .references(() => learning_practice_slots.id, { onDelete: 'cascade' }),
    position: integer().$type<bigint>().notNull(),
    ...exactContentInputColumns()
  },
  (t) => [
    primaryKey({ columns: [t.slot_id, t.position] }),
    ...exactContentInputConstraints(t),
    index('learning_practice_inputs_page').on(t.page_version_id),
    index('learning_practice_inputs_source').on(
      t.source_id,
      t.source_revision,
      t.source_snapshot_id
    ),
    check('learning_practice_inputs_position', sql`${t.position}>=0`)
  ]
);

export const learningPracticeInputsSeeder = defineSeeder(learning_practice_inputs, {
  references: (reference) => ({
    slot: reference.required(learning_practice_slots, { slot_id: 'id' }),
    pageVersion: reference.optional(
      page_versions,
      { page_version_id: 'id' },
      { state: 'published' }
    ),
    source: reference.optional(source_extraction_revisions, {
      source_id: 'source_id',
      source_revision: 'revision',
      source_snapshot_id: 'snapshot_id'
    })
  }),
  oneOf: [['pageVersion', 'source']],
  // The first input the slot captured.
  align: ({ slot }) => ({
    pageVersion: slot && {
      id: BigInt(JSON.parse(slot.inputs)[0].versionId) as PageVersionId
    }
  }),
  values: () => ({ position: 0n })
});
