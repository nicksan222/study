import { z } from 'zod';

import { matchingDefinitionIdSchema, matchingTermIdSchema } from '../../api/ids.ts';

const nonempty = z.string().trim().min(1);

export const matchingPairsSchema = z
  .array(
    z.object({
      termId: matchingTermIdSchema,
      definitionId: matchingDefinitionIdSchema,
      term: nonempty,
      definition: nonempty
    })
  )
  .min(2)
  .max(8);

export type MatchingPairs = z.infer<typeof matchingPairsSchema>;
