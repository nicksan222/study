/** @file Owns flashcard persistence: card snapshots, due cards, reviews and study summaries. */

import {
  cardInputSchema,
  cardSchema,
  dueCardSchema,
  dueCardsInputSchema,
  reviewCardInputSchema,
  reviewHistoryInputSchema,
  reviewHistoryItemSchema,
  reviewSettingsSchema,
  reviewedCardSchema,
  studySummaryInputSchema,
  studySummarySchema
} from '@study/contracts';
import * as s from '@study/db';
import { and, desc, eq, lt } from '@study/db';
import { cursorPage, defineStore, storeMutation, storeQuery, unixSeconds } from '@study/server';
import { Schema } from 'effect';

import { optional } from './attempts.ts';
import { makeCards } from './card-operations.ts';
import { makeDueCards } from './due-cards.ts';
import { makeReviewMaterialCard } from './review-material-card.ts';
import { makeStudySummary } from './study-summary.ts';

export const CardStore = defineStore({
  name: 'study/LearningCardStore',
  entity: { singular: 'card', plural: 'cards' },
  make: (resources) => {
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
          output: Schema.Struct({
            items: Schema.Array(dueCardSchema),
            nextCursor: Schema.NullOr(
              Schema.Struct({ due: Schema.BigInt, cardId: cardInputSchema.fields.cardId })
            )
          }),
          run: dueCards
        }),
        reviews: storeQuery({
          role: 'collection',
          input: reviewHistoryInputSchema,
          output: Schema.Struct({
            items: Schema.Array(reviewHistoryItemSchema),
            nextCursor: Schema.NullOr(reviewHistoryItemSchema.fields.review.fields.id)
          }),
          run: (input) => {
            cardSnapshot(input.versionId, input.cardId);
            const rows = db.orm
              .select({
                review: s.material_card_reviews,
                snapshot: s.material_flashcard_entries
              })
              .from(s.material_card_reviews)
              .innerJoin(
                s.material_flashcard_entries,
                and(
                  eq(s.material_flashcard_entries.version_id, s.material_card_reviews.version_id),
                  eq(s.material_flashcard_entries.card_id, s.material_card_reviews.card_id)
                )
              )
              .where(
                and(
                  eq(s.material_card_reviews.card_id, input.cardId),
                  input.cursor ? lt(s.material_card_reviews.id, input.cursor) : undefined
                )
              )
              .orderBy(desc(s.material_card_reviews.id))
              .limit(input.limit + 1)
              .all();

            return cursorPage(rows, input.limit, (row) => row.review.id);
          }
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
});
