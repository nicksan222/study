/** @file Flashcard reviews: due cards, recording reviews, review history and study summaries. */

import type {
  dueCardsInputSchema,
  reviewCardInputSchema,
  reviewHistoryInputSchema,
  studySummaryInputSchema
} from '@study/contracts';
import { atomic } from '@study/server';

import { LearningStore } from '#server/features/learning/store/index';
import { Settings } from '#server/features/settings/index';

export const dueCards = atomic((tx, input: typeof dueCardsInputSchema.Type) =>
  tx.store(LearningStore).dueCards({ ...input, ...Settings.reviewSettingsInTransaction(tx) })
);

export const reviewCard = atomic((tx, input: typeof reviewCardInputSchema.Type) =>
  tx.store(LearningStore).reviewCard(input)
);

export const reviewHistory = atomic((tx, input: typeof reviewHistoryInputSchema.Type) =>
  tx.store(LearningStore).reviewHistory(input)
);

export const studySummary = atomic((tx, input: typeof studySummaryInputSchema.Type) =>
  tx.store(LearningStore).studySummary({ ...input, ...Settings.reviewSettingsInTransaction(tx) })
);
