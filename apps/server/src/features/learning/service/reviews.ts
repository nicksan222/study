/** @file Owns reviews within this feature. */

import type {
  cardInputSchema,
  dueCardsInputSchema,
  reviewCardInputSchema,
  reviewHistoryInputSchema,
  studySummaryInputSchema
} from '@study/contracts';
import { atomic } from '@study/server';

import { CardStore, ReviewStore } from '#server/features/learning/store/index';
import { Settings } from '#server/features/settings/index';

export function learningReviewOperations() {
  return {
    card: atomic((tx, input: typeof cardInputSchema.Type) => tx.store(CardStore).card(input)),
    findCard: atomic((tx, input: typeof cardInputSchema.Type) =>
      tx.store(CardStore).findCard(input)
    ),
    reviewCard: atomic((tx, input: typeof reviewCardInputSchema.Type) =>
      tx.store(CardStore).reviewCard(input)
    ),
    dueCards: atomic((tx, input: typeof dueCardsInputSchema.Type) => {
      const policy = Settings.reviewSettingsInTransaction(tx);

      const items = tx.store(CardStore).cards({ ...input, ...policy });

      const last = items.at(-1);

      const cursor = last ? { due: last.due, cardId: last.snapshot.card_id } : undefined;

      const more =
        cursor && items.length === input.limit
          ? tx.store(CardStore).cards({ ...input, ...policy, cursor, limit: 1 })
          : [];

      return { items, nextCursor: more.length && cursor ? cursor : null };
    }),
    studySummary: atomic((tx, input: typeof studySummaryInputSchema.Type) =>
      tx.store(CardStore).studySummary({ ...input, ...Settings.reviewSettingsInTransaction(tx) })
    ),
    reviewHistory: atomic((tx, input: typeof reviewHistoryInputSchema.Type) => {
      const items = tx.store(ReviewStore).reviews(input);

      const last = items.at(-1);

      const more =
        last && items.length === input.limit
          ? tx.store(ReviewStore).reviews({ ...input, cursor: last.review.id, limit: 1 })
          : [];

      return { items, nextCursor: more.length && last ? last.review.id : null };
    })
  };
}
