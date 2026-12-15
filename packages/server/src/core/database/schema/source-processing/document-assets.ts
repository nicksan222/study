import type { ContentSnapshotId, SourceId } from '../../../../api/ids.ts';
import type { BlockId } from '../../../../sources/entities/document.entity.ts';
import { defineTable, foreignKey, integer, primaryKey, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { blocks } from '../content-snapshots/blocks.ts';
import { source_snapshots } from './source-snapshots.ts';

/** Explicit retention roots for copied managed images, independent of membership/note. */
export const document_assets = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'document_assets',
  {
    document_id: integer().$type<ContentSnapshotId>().notNull(),
    block_id: text().$type<BlockId>().notNull(),
    source_id: integer().$type<SourceId>().notNull(),
    revision: integer().$type<bigint>().notNull()
  },
  (t) => [
    primaryKey({ columns: [t.document_id, t.block_id] }),
    foreignKey({
      columns: [t.document_id, t.block_id],
      foreignColumns: [blocks.document_id, blocks.editing_id]
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.source_id, t.revision],
      foreignColumns: [source_snapshots.source_id, source_snapshots.revision]
    })
  ]
);

export const documentAssetsSeeder = defineSeeder(document_assets, {
  references: (reference) => ({
    source: reference.required(
      source_snapshots,
      { source_id: 'source_id', revision: 'revision' },
      { values: { kind: 'image', mime: 'image/png' } }
    ),
    document: reference.required(blocks, { document_id: 'document_id', block_id: 'editing_id' })
  }),
  // Storing an image block retains the image revision it shows.
  derived: true,
  align: ({ source }) => ({
    document: source && {
      kind: 'image' as const,
      editing_id: 'image' as BlockId,
      text: '',
      content: JSON.stringify({
        type: 'image',
        sourceId: String(source.source_id),
        revision: Number(source.revision),
        alt: 'Image'
      })
    }
  })
});
