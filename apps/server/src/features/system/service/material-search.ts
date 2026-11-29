/** @file Searches published materials and returns material-only identities. */

import type { materialSearchInputSchema } from '@study/contracts';
import { Effect } from 'effect';

import type { SearchReads } from './search.ts';

export function materialSearch(read: SearchReads['searches']) {
  return (input: typeof materialSearchInputSchema.Type) =>
    read({ ...input, kinds: ['material'] }).pipe(
      Effect.map((hits) => ({
        hits: hits.flatMap((hit) =>
          hit.target.type === 'material'
            ? [{ ...hit, kind: 'material' as const, target: hit.target }]
            : []
        )
      }))
    );
}
