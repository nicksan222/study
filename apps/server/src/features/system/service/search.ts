/** @file Searches published content across feature kinds. */

import type { searchInputSchema } from '@study/contracts';
import type { useStore } from '@study/server';
import { Effect } from 'effect';

import type { SystemStore } from '#server/features/system/store/index';

export type SearchReads = Effect.Success<ReturnType<typeof useStore<typeof SystemStore>>>;

export function search(read: SearchReads['searches']) {
  return (input: typeof searchInputSchema.Type) =>
    read(input).pipe(Effect.map((hits) => ({ hits })));
}
