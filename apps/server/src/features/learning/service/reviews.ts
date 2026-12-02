/** @file Owns reviews within this feature. */

import type {
  dueCardsInputSchema,
  reviewHistoryInputSchema,
  studySummaryInputSchema
} from '@study/contracts';
import { atomic, storeOperation } from '@study/server';

import { CardStore } from '#server/features/learning/store/cards';
import { Settings } from '#server/features/settings/index';

export function learningReviewOperations() {
  return {
    card: storeOperation(CardStore, 'card'),
    findCard: storeOperation(CardStore, 'findCard'),
    reviewCard: storeOperation(CardStore, 'reviewCard'),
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
