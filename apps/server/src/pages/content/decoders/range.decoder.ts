import { validBlockTextRange } from '@study/server/api';
import type { BlockId, Document } from '@study/server/api';

/** Canonical ranges use UTF-16 code units and may not split a surrogate pair. */
export function validRange(
  document: Document,
  range: { readonly blockId: BlockId; readonly start: number; readonly end: number },
  quote?: string
): boolean {
  if (range.end <= range.start || !validBlockTextRange(document, range)) return false;

  return (
    quote === undefined ||
    document.blocks.some(
      (block) =>
        block.id === range.blockId && block.text.slice(range.start, range.end).includes(quote)
    )
  );
}
