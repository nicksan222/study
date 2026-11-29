/** @file Pages cards due for review under the configured policy. */

import type { dueCardsInputSchema } from '@study/contracts';
import type { useStore } from '@study/server';
import { Effect } from 'effect';

import type { CardStore } from '#server/features/learning/store/index';
import type { Settings } from '#server/features/settings/index';

export function makeDueCards(
  cards: Effect.Success<ReturnType<typeof useStore<typeof CardStore>>>,
  settings: Pick<(typeof Settings)['Service'], 'reviewSettings'>
) {
  return Effect.fnUntraced(function* (input: typeof dueCardsInputSchema.Type) {
    const policy = yield* settings.reviewSettings();

    const items = yield* cards.cards({ ...input, ...policy });

    const last = items.at(-1);

    const cursor = last ? { due: last.due, cardId: last.snapshot.card_id } : undefined;

    const more =
      cursor && items.length === input.limit
        ? yield* cards.cards({ ...input, ...policy, cursor, limit: 1 })
        : [];

    return { items, nextCursor: more.length && cursor ? cursor : null };
  });
}
