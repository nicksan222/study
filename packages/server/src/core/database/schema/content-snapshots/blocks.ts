import type { BlockId } from '../../../../sources/entities/document.entity.ts';
import { contentSnapshotReference, entityId } from '../../columns.ts';
import { check, defineTable, integer, sql, text, uniqueIndex } from '../../schema-builder.ts';
import type { AnySQLiteColumn } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { codes_block_kind } from '../codes/codes-block-kind.ts';
import { content_snapshots } from './content-snapshots.ts';

export const blocks = defineTable({ role: 'contributes', entity: 'page' })(
  'blocks',
  {
    id: entityId<bigint>(),
    document_id: contentSnapshotReference(() => content_snapshots.id),
    ordinal: integer().$type<bigint>().notNull(),
    kind: text({ enum: codes_block_kind.code.enumValues })
      .notNull()
      .references((): AnySQLiteColumn => codes_block_kind.code, {
        onDelete: 'no action'
      }),
    editing_id: text().$type<BlockId>().notNull(),
    content: text().notNull(),
    text: text().notNull(),
    anchor: text().notNull()
  },
  (t) => [
    uniqueIndex('blocks_document_editing_id_unique').on(t.document_id, t.editing_id),
    check('blocks_content_json', sql`json_valid(content)`),
    uniqueIndex('blocks_document_id_ordinal_unique').on(t.document_id, t.ordinal),
    check('blocks_check_1', sql`ordinal >= 0`),
    check('blocks_check_2', sql`json_valid(anchor)`)
  ]
);

export const blocksSeeder = defineSeeder(blocks, {
  references: (reference) => ({
    document: reference.required(content_snapshots, { document_id: 'id' })
  }),
  // A page version publishes only a snapshot with content.
  completes: [
    { reference: 'document', state: 'published' },
    { reference: 'document', state: 'cited' }
  ],
  values: () => ({
    kind: 'paragraph' as const,
    editing_id: 'line' as BlockId,
    text: 'Text',
    content: JSON.stringify({
      type: 'paragraph',
      inlines: [{ type: 'text', text: 'Text', marks: [] }]
    }),
    anchor: JSON.stringify({ type: 'authored' })
  })
});
