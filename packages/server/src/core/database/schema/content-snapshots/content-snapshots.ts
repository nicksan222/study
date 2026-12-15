import type { ContentSnapshotId, SourceId } from '../../../../api/ids.ts';
import { entityId } from '../../columns.ts';
import { check, defineTable, index, integer, sql, text } from '../../schema-builder.ts';
import type { AnySQLiteColumn } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { codes_extractor_kind } from '../codes/codes-extractor-kind.ts';
import { sources } from '../sources/sources.ts';

export const content_snapshots = defineTable({ role: 'contributes', entity: 'passage' })(
  'content_snapshots',
  {
    id: entityId<ContentSnapshotId>(),
    source_id: integer()
      .$type<SourceId>()
      .references((): AnySQLiteColumn => sources.id, { onDelete: 'cascade' }),
    extractor: text({ enum: codes_extractor_kind.code.enumValues }).references(
      (): AnySQLiteColumn => codes_extractor_kind.code,
      { onDelete: 'no action' }
    ),
    extractor_version: integer().$type<bigint>().notNull(),
    meta: text().notNull(),
    created_at: integer().$type<bigint>().notNull()
  },
  (t) => [
    index('documents_source_id_idx').on(t.source_id, t.id),
    check('documents_check_1', sql`extractor_version >= 0`),
    check('documents_check_2', sql`json_valid(meta)`)
  ]
);

export const contentSnapshotsSeeder = defineSeeder(content_snapshots, {
  references: (reference) => ({
    source: reference.optional(sources, { source_id: 'id' })
  }),
  values: () => ({ meta: '{}' })
});
