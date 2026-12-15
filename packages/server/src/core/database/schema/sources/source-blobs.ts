import type { SourceId } from '../../../../api/ids.ts';
import { bytes } from '../../columns.ts';
import { defineTable, integer } from '../../schema-builder.ts';
import type { AnySQLiteColumn } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { sources } from './sources.ts';

export const source_blobs = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})('source_blobs', {
  source_id: integer()
    .primaryKey()
    .$type<SourceId>()
    .references((): AnySQLiteColumn => sources.id, { onDelete: 'cascade' }),
  bytes: bytes().notNull()
});

export const sourceBlobsSeeder = defineSeeder(source_blobs, {
  references: (reference) => ({ source: reference.required(sources, { source_id: 'id' }) }),
  values: () => ({ bytes: new TextEncoder().encode('Source text') })
});
