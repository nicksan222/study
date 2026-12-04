import { z } from 'zod';

import { sourceIdSchema } from '../../ids.ts';
import { anchorSchema } from './document.entity.ts';

export const sourceCitationSchema = z.object({
  marker: z.int(),
  sourceId: sourceIdSchema.nullable(),
  sourceName: z.string(),
  anchor: anchorSchema,
  quote: z.string()
});

export type Citation = z.infer<typeof sourceCitationSchema>;
