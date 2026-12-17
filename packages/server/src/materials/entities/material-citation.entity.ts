import { z } from 'zod';

import { contentInputSchema, contentRangeSchema } from '#api/inputs';
import { anchorSchema } from '#sources/api';

export const citationMarkerSchema = z.bigint().min(1n).max(4294967295n);

export const materialCitationSchema = z.object({
  marker: citationMarkerSchema,
  input: contentInputSchema,
  anchor: anchorSchema,
  target: contentRangeSchema.optional(),
  quote: z.string().min(1)
});

export type MaterialCitation = z.infer<typeof materialCitationSchema>;
