import { z } from 'zod';

import { projectIdSchema } from '../../api/ids.ts';
import { searchKindSchema } from '../entities/search.entity.ts';

export const searchInputSchema = z.object({
  query: z.string(),
  kinds: z.array(searchKindSchema).optional(),
  limit: z.int().min(1).max(100).default(30),
  project: projectIdSchema.nullable().optional()
});

export type SearchInput = z.infer<typeof searchInputSchema>;
