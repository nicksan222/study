import type { ContentSnapshotId, SourceId } from '../../../../api/ids.ts';
import { check, defineTable, integer, sql, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { content_snapshots } from '../content-snapshots/content-snapshots.ts';
import { sources } from '../sources/sources.ts';

export const source_processing = defineTable({ role: 'contributes', entity: 'passage' })(
  'source_processing',
  {
    source_id: integer()
      .primaryKey()
      .$type<SourceId>()
      .references(() => sources.id, { onDelete: 'cascade' }),
    revision: integer().$type<bigint>().notNull(),
    request_id: text().notNull(),
    published_request_id: text(),
    document_id: integer()
      .$type<ContentSnapshotId>()
      .references(() => content_snapshots.id, { onDelete: 'set null' })
  },
  (t) => [
    check('source_processing_revision_check', sql`${t.revision} > 0`),
    check('source_processing_request_check', sql`length(${t.request_id}) > 0`)
  ]
);

export const sourceProcessingSeeder = defineSeeder(source_processing, {
  references: (reference) => ({
    source: reference.required(sources, { source_id: 'id' }),
    document: reference.optional(content_snapshots, { document_id: 'id' })
  })
});
