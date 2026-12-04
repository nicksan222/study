import { z } from 'zod';

import { contentInputSchema, contentRangeSchema } from '../../inputs.ts';
import { anchorSchema } from '../../sources/entities/document.entity.ts';

export const citationMarkerSchema = z.bigint().min(1n).max(4294967295n);

export const materialCitationSchema = z.object({
  marker: citationMarkerSchema,
  input: contentInputSchema,
  anchor: anchorSchema,
  target: contentRangeSchema.optional(),
  quote: z.string().min(1)
});

export type MaterialCitation = z.infer<typeof materialCitationSchema>;
