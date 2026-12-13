import type { SourceId } from '@study/server/api';
import { encodeBlockContent } from '@study/server/api';
import type { Document } from '@study/server/api';
import { documentSchema } from '@study/server/api';
import type { DbTransaction } from '@study/server/testing/seed';
import { blocks, content_snapshots } from '@study/server/testing/seed';

export function snapshot(
  db: DbTransaction,
  document: Document,
  time: bigint,
  sourceId: SourceId | null
) {
  documentSchema.parse(document);

  const row = db.orm
    .insert(content_snapshots)
    .values({
      source_id: sourceId,
      extractor: document.meta.extractor as typeof content_snapshots.$inferInsert.extractor,
      extractor_version: BigInt(document.meta.extractorVersion),
      meta: JSON.stringify(document.meta),
      created_at: time
    })
    .returning()
    .get();

  for (const [ordinal, block] of document.blocks.entries()) {
    db.orm
      .insert(blocks)
      .values({
        document_id: row.id,
        ordinal: BigInt(ordinal),
        kind: block.kind,
        editing_id: block.id,
        content: encodeBlockContent(block.content),
        text: block.text,
        anchor: JSON.stringify(block.anchor)
      })
      .run();
  }

  return row.id;
}
