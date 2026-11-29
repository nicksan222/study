/** @file Extracts complete ordered text spans from an authored document. */

import type * as t from '@study/contracts';

export function wholeDocumentExcerpts(document: typeof t.documentSchema.Type) {
  return document.blocks.flatMap((block, blockOrdinal) =>
    block.text.trim()
      ? [
          {
            blockId: block.id,
            blockOrdinal,
            start: 0,
            end: block.text.length,
            text: block.text,
            anchor: block.anchor,
            content: block.content
          }
        ]
      : []
  );
}
