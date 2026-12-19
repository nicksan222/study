import type { ContentSnapshotId, SourceId } from '#api/ids';

import { defineSeeder } from '../../seeder.ts';
import { content_snapshots } from '../content-snapshots/content-snapshots.ts';
import { defineTable, foreignKey, integer, primaryKey } from '../shared.ts';
import { source_snapshots } from './source-snapshots.ts';

/** Sources owns exact extraction publication identities independently of Material projections. */
export const source_extraction_revisions = defineTable({ role: 'contributes', entity: 'passage' })(
  'source_extraction_revisions',
  {
    source_id: integer().$type<SourceId>().notNull(),
    revision: integer().$type<bigint>().notNull(),
    snapshot_id: integer()
      .$type<ContentSnapshotId>()
      .notNull()
      .references(() => content_snapshots.id, { onDelete: 'cascade' })
  },
  (t) => [
    primaryKey({ columns: [t.source_id, t.revision, t.snapshot_id] }),
    foreignKey({
      columns: [t.source_id, t.revision],
      foreignColumns: [source_snapshots.source_id, source_snapshots.revision]
    }).onDelete('cascade')
  ]
);

export const sourceExtractionRevisionsSeeder = defineSeeder(source_extraction_revisions, {
  references: (reference) => ({
    source: reference.required(source_snapshots, { source_id: 'source_id', revision: 'revision' }),
    // Retaining a snapshot makes its content immutable, so no other row may add to it.
    snapshot: reference.required(content_snapshots, { snapshot_id: 'id' }, { claims: true })
  }),
  // The content extracted from the source.
  align: ({ source }) => ({ snapshot: source && { source_id: source.source_id } })
});
