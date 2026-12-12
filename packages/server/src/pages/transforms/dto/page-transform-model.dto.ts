import { z } from 'zod';

import { blockContentOf } from '../../../sources/entities/document.entity.ts';
import { transformReportSchema } from '../../entities/page-transform.entity.ts';

const transformReportNoteSchema = transformReportSchema.shape.notes.element;

// Provider JSON carries image source identifiers as decimal strings.
const providerBlockContentSchema = blockContentOf(z.string().regex(/^-?\d+$/));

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
