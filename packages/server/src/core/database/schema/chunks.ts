import type { ChunkId } from '../../../api/ids.ts';
import { bytes, contentSnapshotReference, entityId } from '../columns.ts';
import { check, defineTable, index, integer, sql, text, uniqueIndex } from '../schema-builder.ts';
import { defineSeeder } from '../seeder.ts';
import { content_snapshots } from './content-snapshots/content-snapshots.ts';

export const chunks = defineTable({
  role: 'entity',
  projection: 'feature',
  kind: 'passage',
  description: 'Published extracted passages with source anchors',
  textColumns: ['text']
})(
  'chunks',
  {
    id: entityId<ChunkId>(),
    document_id: contentSnapshotReference(() => content_snapshots.id),
    ordinal: integer().$type<bigint>().notNull(),
    first_block: integer().$type<bigint>().notNull(),
    last_block: integer().$type<bigint>().notNull(),
    anchor: text().notNull(),
    text: text().notNull(),
    content_hash: bytes().notNull()
  },
  (t) => [
    index('chunks_content_hash_idx').on(t.content_hash),
    uniqueIndex('chunks_document_id_ordinal_unique').on(t.document_id, t.ordinal),
    check('chunks_check_1', sql`ordinal >= 0`),
    check('chunks_check_2', sql`last_block >= first_block`),
    check('chunks_check_3', sql`json_valid(anchor)`),
    check('chunks_check_4', sql`length(content_hash) = 32`)
  ]
);

export const chunksSeeder = defineSeeder(chunks, {
  references: (reference) => ({
    document: reference.required(content_snapshots, { document_id: 'id' })
  }),
  values: () => ({
    ordinal: 0n,
    first_block: 0n,
    last_block: 0n,
    anchor: JSON.stringify({ type: 'authored' }),
    text: 'Text',
    content_hash: new Uint8Array(32)
  })
});
