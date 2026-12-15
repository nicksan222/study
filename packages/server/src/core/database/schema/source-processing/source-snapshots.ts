import type { SourceId } from '../../../../api/ids.ts';
import { bytes } from '../../columns.ts';
import { check, defineTable, integer, primaryKey, sql, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { codes_source_kind } from '../codes/codes-source-kind.ts';
import { sources } from '../sources/sources.ts';

export const source_snapshots = defineTable({ role: 'contributes', entity: 'source' })(
  'source_snapshots',
  {
    source_id: integer()
      .$type<SourceId>()
      .notNull()
      .references(() => sources.id, { onDelete: 'cascade' }),
    revision: integer().$type<bigint>().notNull(),
    bytes: bytes().notNull(),
    kind: text({ enum: codes_source_kind.code.enumValues }).notNull().default('other'),
    mime: text().notNull().default('application/octet-stream'),
    uri: text()
  },
  (t) => [
    primaryKey({ columns: [t.source_id, t.revision] }),
    check('source_snapshots_revision_check', sql`${t.revision} > 0`)
  ]
);

export const sourceSnapshotsSeeder = defineSeeder(source_snapshots, {
  references: (reference) => ({
    source: reference.required(sources, { source_id: 'id' })
  })
});
