/** @file Builds learning cards queries and mutations with bound store resources. */

import {
  cardInputSchema,
  cardSchema,
  dueCardSchema,
  dueCardsInputSchema,
  reviewCardInputSchema,
  reviewSettingsSchema,
  reviewedCardSchema,
  studySummaryInputSchema,
  studySummarySchema
} from '@study/contracts';
import * as s from '@study/db';
import { eq } from '@study/db';
import { storeMutation, storeQuery, unixSeconds } from '@study/server';
import type { StoreResources } from '@study/server';
import { Schema } from 'effect';

import { makeCards } from '#server/features/learning/store/card-operations';
import { makeDueCards } from '#server/features/learning/store/due-cards';
import { makeReviewMaterialCard } from '#server/features/learning/store/review-material-card';
import { makeStudySummary } from '#server/features/learning/store/study-summary';

import { optional } from './attempts.ts';

export function makeCardStore(resources: StoreResources) {
  const { db, clock } = resources;
  const { cardSnapshot } = makeCards(resources);
  const { dueCards } = makeDueCards(resources);
  const { reviewMaterialCard } = makeReviewMaterialCard(resources);
  const { studySummary } = makeStudySummary(resources);
  const card = (input: typeof cardInputSchema.Type) => ({
    snapshot: cardSnapshot(input.versionId, input.cardId),
    schedule:
      db.orm
        .select()
        .from(s.material_card_schedules)
        .where(eq(s.material_card_schedules.card_id, input.cardId))
        .get() ?? null
  });

  return {
    queries: {
      card: storeQuery({
        role: 'required',
        input: cardInputSchema,
        output: cardSchema,
        run: card
      }),
      findCard: storeQuery({
        role: 'optional',
        input: cardInputSchema,
        output: Schema.Option(cardSchema),
        run: (input) => optional(() => card(input))
      }),
      cards: storeQuery({
        role: 'collection',
        input: Schema.Struct({
          ...dueCardsInputSchema.fields,
          ...reviewSettingsSchema.fields
        }),
        output: Schema.Array(dueCardSchema),
        run: (input) => dueCards(input).items
      }),
      studySummary: storeQuery({
        role: 'required',
        input: Schema.Struct({
          ...studySummaryInputSchema.fields,
          ...reviewSettingsSchema.fields
        }),
        output: studySummarySchema,
        run: studySummary
      })
    },
    mutations: {
      reviewCard: storeMutation({
        changes: ['learning'],
        input: reviewCardInputSchema,
        output: reviewedCardSchema,
        run: (input) =>
          reviewMaterialCard(input.versionId, input.cardId, input.rating, unixSeconds(clock))
      })
    }
  };
}
