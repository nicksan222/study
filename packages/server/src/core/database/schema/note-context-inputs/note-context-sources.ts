import type { ContentSnapshotId, SourceId } from '../../../../api/ids.ts';
import { defineTable, foreignKey, integer, primaryKey, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { note_run_contexts } from '../notes/note-run-contexts.ts';
import { source_extraction_revisions } from '../source-processing/source-extraction-revisions.ts';

export const note_context_sources = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'note_context_sources',
  {
    request_id: text()
      .notNull()
      .references(() => note_run_contexts.request_id, { onDelete: 'cascade' }),
    source_id: integer().$type<SourceId>().notNull(),
    revision: integer().$type<bigint>().notNull(),
    snapshot_id: integer().$type<ContentSnapshotId>().notNull()
  },
  (t) => [
    primaryKey({ columns: [t.request_id, t.source_id, t.revision, t.snapshot_id] }),
    foreignKey({
      columns: [t.source_id, t.revision, t.snapshot_id],
      foreignColumns: [
        source_extraction_revisions.source_id,
        source_extraction_revisions.revision,
        source_extraction_revisions.snapshot_id
      ]
    })
  ]
);

export const noteContextSourcesSeeder = defineSeeder(note_context_sources, {
  references: (reference) => ({
    request: reference.required(note_run_contexts, { request_id: 'request_id' }),
    source: reference.required(source_extraction_revisions, {
      source_id: 'source_id',
      revision: 'revision',
      snapshot_id: 'snapshot_id'
    })
  })
});
