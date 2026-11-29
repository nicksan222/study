/** @file Commits a card review with its updated scheduling state. */

import type { reviewCardInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { CardStore } from '#server/features/learning/store/index';

export const reviewCard = (input: typeof reviewCardInputSchema.Type) =>
  transaction((tx) => tx.store(CardStore).reviewCard(input));
