import { z } from 'zod';

import { transformReportSchema } from '../pages/entities/page-transform.entity.ts';
import { blockContentSchema } from '../sources/entities/document.entity.ts';
import type { BlockContent } from '../sources/entities/document.entity.ts';

const transformReportNoteSchema = transformReportSchema.shape.notes.element;

type ProviderBlockContent =
  | Exclude<BlockContent, { type: 'image' }>
  | (Omit<Extract<BlockContent, { type: 'image' }>, 'sourceId'> & { sourceId: string });

/** Provider JSON carries image source identifiers as decimal strings. */
const providerBlockContentSchema = z.union(
  blockContentSchema.options.map((option: z.ZodObject) =>
    'sourceId' in option.shape ? option.extend({ sourceId: z.string().regex(/^-?\d+$/) }) : option
  ) as unknown as readonly [z.ZodType<ProviderBlockContent>, ...z.ZodType<ProviderBlockContent>[]]
);

/** Transient provider output uses ordinals until fresh canonical blocks exist. */
export const pageTransformOutputSchema = z.object({
  blocks: z.array(providerBlockContentSchema).min(1).max(200),
  notes: z
    .array(
      z.object({
        kind: transformReportNoteSchema.shape.kind,
        explanation: transformReportNoteSchema.shape.explanation,
        blockOrdinals: z
          .array(z.int().min(0))
          .describe(
            'Zero-based indexes into the returned blocks array: 0 is the first block and blocks.length - 1 is the last. Use [] for a note about the whole page.'
          )
      })
    )
    .min(1)
    .max(200)
});

export type PageTransformOutput = z.infer<typeof pageTransformOutputSchema>;
