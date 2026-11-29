/** @file Pages the review history and returns the next durable cursor. */

import type { reviewHistoryInputSchema } from '@study/contracts';
import type { useStore } from '@study/server';
import { Effect } from 'effect';

import type { ReviewStore } from '#server/features/learning/store/index';

export function makeReviewHistory(
  reviews: Effect.Success<ReturnType<typeof useStore<typeof ReviewStore>>>
) {
  return Effect.fnUntraced(function* (input: typeof reviewHistoryInputSchema.Type) {
    const items = yield* reviews.reviews(input);

    const last = items.at(-1);

    const more =
      last && items.length === input.limit
        ? yield* reviews.reviews({ ...input, cursor: last.review.id, limit: 1 })
        : [];

    return { items, nextCursor: more.length && last ? last.review.id : null };
  });
}
