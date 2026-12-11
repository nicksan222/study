import { blockContentSchema, blockIdSchema, canonicalText } from '../entities/document.entity.ts';
import type {
  Anchor,
  Block,
  BlockContent,
  BlockId,
  BlockKind,
  Document
} from '../entities/document.entity.ts';

/** Fresh identity for newly extracted/authored blocks; never inferred from text or ordinal. */
export function createBlock(
  content: BlockContent,
  anchor: Anchor = { type: 'authored' },
  id: BlockId = blockIdSchema.parse(crypto.randomUUID())
): Block {
  return {
    id,
    kind: content.type,
    content: structuredClone(content),
    text: canonicalText(content),
    anchor
  };
}

/** Plain extractor/provider output explicitly has no richer formatting to preserve. */
export function plainBlock(kind: BlockKind, text: string, anchor: Anchor): Block {
  const inlines = [{ type: 'text' as const, text, marks: [] }];

  switch (kind) {
    case 'paragraph':
    case 'segment':
      return createBlock({ type: kind, inlines }, anchor);
    case 'heading':
      return createBlock({ type: kind, level: 1, inlines }, anchor);
    case 'code':
      return createBlock({ type: kind, code: text, language: null }, anchor);
    case 'list_item':
      return createBlock(
        { type: kind, items: [{ depth: 0, ordered: false, start: 1, inlines }] },
        anchor
      );
    case 'table':
      return createBlock(
        { type: kind, rows: [{ cells: [{ header: false, paragraphs: [inlines] }] }] },
        anchor
      );
    case 'math':
      return createBlock({ type: kind, expression: text }, anchor);
    default:
      throw new TypeError('An image or reference requires structured content');
  }
}

/** Persisted block content is JSON with 64-bit identifiers written as decimal strings. */
export function encodeBlockContent(content: BlockContent): string {
  return JSON.stringify(blockContentSchema.parse(content), (_key, value: unknown) =>
    typeof value === 'bigint' ? value.toString() : value
  );
}

export function decodeBlockContent(json: string): BlockContent {
  const value: unknown = JSON.parse(json);

  if (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    value.type === 'image' &&
    'sourceId' in value &&
    typeof value.sourceId === 'string' &&
    /^[0-9]+$/.test(value.sourceId)
  )
    return blockContentSchema.parse({ ...value, sourceId: BigInt(value.sourceId) });

  return blockContentSchema.parse(value);
}

/** A plain correction retains location and identity, with explicit rich-format loss. */
export function correctBlockText(block: Block, text: string): Block {
  const content = block.content;

  switch (content.type) {
    case 'image':
      return createBlock({ ...content, alt: text }, block.anchor, block.id);
    case 'reference':
      return createBlock(
        { ...content, inlines: [{ type: 'text', text, marks: [] }] },
        block.anchor,
        block.id
      );
    case 'code':
      return createBlock({ ...content, code: text }, block.anchor, block.id);
    case 'heading':
      return createBlock(
        { ...content, inlines: [{ type: 'text', text, marks: [] }] },
        block.anchor,
        block.id
      );
    default:
      return { ...plainBlock(block.kind, text, block.anchor), id: block.id };
  }
}

/** Validate canonical block offsets independently of the owning domain's version identity. */
export function validBlockTextRange(
  document: Pick<Document, 'blocks'>,
  range: {
    readonly blockId: BlockId;
    readonly start: number;
    readonly end: number;
  }
): boolean {
  const block = document.blocks.find((item) => item.id === range.blockId);

  if (
    !block ||
    !Number.isSafeInteger(range.start) ||
    !Number.isSafeInteger(range.end) ||
    range.start < 0 ||
    range.end < range.start ||
    range.end > block.text.length
  )
    return false;

  const boundary = (offset: number) =>
    offset === 0 ||
    offset === block.text.length ||
    !(
      block.text.charCodeAt(offset - 1) >= 0xd800 &&
      block.text.charCodeAt(offset - 1) <= 0xdbff &&
      block.text.charCodeAt(offset) >= 0xdc00 &&
      block.text.charCodeAt(offset) <= 0xdfff
    );

  return boundary(range.start) && boundary(range.end);
}
