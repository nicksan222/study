import { z } from 'zod';

import { noteIdSchema, sourceIdSchema } from '../../api/ids.ts';

const natural = z.int().min(0).max(Number.MAX_SAFE_INTEGER);

const positive = z.int().min(1).max(Number.MAX_SAFE_INTEGER);

function validUrl(value: string) {
  try {
    return ['http:', 'https:', 'mailto:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

/** Canonical document links accept safe external URLs and exact local note routes. */
export function validDocumentHref(value: string) {
  const note = /^\/note\/([1-9][0-9]{0,18})(?:#[A-Za-z0-9%_.!~*'()-]*)?$/.exec(value);

  return note ? noteIdSchema.safeParse(BigInt(note[1]!)).success : validUrl(value);
}

/** Source text offsets are UTF-8 bytes, never editor text offsets. */
export const anchorSchema = z.union([
  z.object({ type: z.literal('authored') }),
  z
    .object({ type: z.literal('time'), startMs: natural, endMs: natural })
    .refine((a) => a.endMs >= a.startMs),
  z.object({ type: z.literal('page'), page: positive }),
  z
    .object({
      type: z.literal('text'),
      lineStart: natural,
      lineEnd: natural,
      start: natural,
      end: natural
    })
    .refine((a) => a.lineEnd >= a.lineStart && a.end >= a.start),
  z.object({ type: z.enum(['slide', 'paragraph']), index: natural }),
  z.object({
    type: z.literal('url'),
    url: z.string().refine(validUrl),
    fragment: z.string().nullable()
  })
]);

export type Anchor = z.infer<typeof anchorSchema>;

export const blockIdSchema = z.string().min(1).max(128).brand<'BlockId'>();

export type BlockId = z.infer<typeof blockIdSchema>;

export const blockKinds = [
  'paragraph',
  'heading',
  'list_item',
  'table',
  'code',
  'segment',
  'math',
  'image',
  'reference'
] as const;

export type BlockKind = (typeof blockKinds)[number];

const inlineMarks = z.array(
  z.enum(['strong', 'emphasis', 'code', 'strike', 'subscript', 'superscript'])
);

const inlines = z.array(
  z.union([
    z.object({ type: z.literal('text'), text: z.string(), marks: inlineMarks }),
    z.object({
      type: z.literal('link'),
      text: z.string(),
      href: z.string().refine(validDocumentHref),
      marks: inlineMarks.optional()
    }),
    z.object({ type: z.literal('math'), text: z.string() }),
    z.object({ type: z.literal('break') })
  ])
);

// List preorder retains nesting and per-item numbering, bounded to sixteen levels.
// Cells retain paragraph boundaries; nested source tables report an omission.
const ordinaryBlockContentOptions = [
  z.object({ type: z.enum(['paragraph', 'segment']), inlines }),
  z.object({ type: z.literal('heading'), level: z.int().min(1).max(6), inlines }),
  z.object({
    type: z.literal('list_item'),
    items: z
      .array(
        z.object({
          depth: z.int().min(0).max(16),
          ordered: z.boolean(),
          continuation: z.boolean().optional(),
          start: positive,
          inlines
        })
      )
      .refine((items) =>
        items.every((item, index) => item.depth <= (index === 0 ? 0 : items[index - 1]!.depth + 1))
      )
  }),
  z.object({
    type: z.literal('table'),
    rows: z.array(
      z.object({
        cells: z.array(
          z.object({
            header: z.boolean(),
            paragraphs: z.array(inlines),
            colspan: positive.optional(),
            rowspan: positive.optional(),
            colwidth: z.array(natural).optional()
          })
        )
      })
    )
  }),
  z.object({ type: z.literal('code'), code: z.string(), language: z.string().nullable() }),
  z.object({ type: z.literal('math'), expression: z.string() }),
  z.object({
    type: z.literal('reference'),
    inlines,
    href: z.string().refine(validDocumentHref)
  })
] as const;

const imageBlockContentSchema = z.object({
  type: z.literal('image'),
  sourceId: sourceIdSchema,
  revision: positive,
  alt: z.string(),
  width: positive.optional(),
  height: positive.optional()
});

/** Builds the document block schema with the source ID representation of its boundary. */
export function blockContentOf<SourceId extends z.ZodType>(sourceId: SourceId) {
  return z.union([...ordinaryBlockContentOptions, imageBlockContentSchema.extend({ sourceId })]);
}

export const blockContentSchema = blockContentOf(sourceIdSchema);

export type BlockContent = z.infer<typeof blockContentSchema>;

export type Inline = z.infer<typeof inlines>[number];

function inlineText(content: readonly Inline[]): string {
  return content.map((item) => (item.type === 'break' ? '\n' : item.text)).join('');
}

/** The sole search/evidence projection. Separators preserve empty cells. */
export function canonicalText(content: BlockContent): string {
  switch (content.type) {
    case 'paragraph':
    case 'heading':
    case 'segment':
    case 'reference':
      return inlineText(content.inlines);
    case 'list_item':
      return content.items.map((item) => inlineText(item.inlines)).join('\n');
    case 'table':
      return content.rows
        .map((row) =>
          row.cells.map((cell) => cell.paragraphs.map(inlineText).join('\n')).join(' | ')
        )
        .join('\n');
    case 'code':
      return content.code;
    case 'math':
      return content.expression;
    case 'image':
      return content.alt;
  }
}

/** Generated table separators are structure, not captured textual evidence. */
export function hasTextualContent(content: BlockContent): boolean {
  if (content.type === 'table')
    return content.rows.some((row) =>
      row.cells.some((cell) =>
        cell.paragraphs.some((paragraph) => inlineText(paragraph).trim().length > 0)
      )
    );

  return canonicalText(content).trim().length > 0;
}

export const blockSchema = z
  .object({
    id: blockIdSchema,
    kind: z.enum(blockKinds),
    content: blockContentSchema,
    text: z.string(),
    anchor: anchorSchema
  })
  .refine(
    (block) => block.kind === block.content.type && block.text === canonicalText(block.content)
  );

export type Block = z.infer<typeof blockSchema>;

const documentMetaSchema = z.object({
  extractor: z.string().nullable(),
  extractorVersion: natural,
  provider: z.string().nullable(),
  durationMs: natural.nullable(),
  pageCount: natural.nullable(),
  refiners: z.array(z.object({ refiner: z.string(), version: natural })),
  waitingFor: z.array(z.string()),
  corrected: z.boolean(),
  omissions: z.array(
    z.enum([
      'formatting',
      'nested_table',
      'embedded_media',
      'layout',
      'provider_structure',
      'structure',
      'unsupported_markup'
    ])
  )
});

export const documentSchema = z.object({
  blocks: z
    .array(blockSchema)
    .refine((blocks) => new Set(blocks.map((block) => block.id)).size === blocks.length),
  meta: documentMetaSchema
});

export type Document = z.infer<typeof documentSchema>;
