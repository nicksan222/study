/** @file Owns reviews within this feature. */

import type {
  cardInputSchema,
  dueCardsInputSchema,
  reviewCardInputSchema,
  reviewHistoryInputSchema,
  studySummaryInputSchema
} from '@study/contracts';
import { atomic } from '@study/server';

import { CardStore } from '#server/features/learning/store/cards';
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
    dueCards: atomic((tx, input: typeof dueCardsInputSchema.Type) =>
      tx.store(CardStore).cards({ ...input, ...Settings.reviewSettingsInTransaction(tx) })
    ),
    studySummary: atomic((tx, input: typeof studySummaryInputSchema.Type) =>
      tx.store(CardStore).studySummary({ ...input, ...Settings.reviewSettingsInTransaction(tx) })
    ),
    reviewHistory: atomic((tx, input: typeof reviewHistoryInputSchema.Type) =>
      tx.store(CardStore).reviews(input)
    )
  };
}
