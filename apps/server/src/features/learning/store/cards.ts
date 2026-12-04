/** @file Reads and writes flashcard reviews: due cards, review history and study summaries. */

import type { reviewCardInputSchema, reviewHistoryInputSchema } from '@study/contracts';
import * as s from '@study/db';
import { and, desc, eq, lt } from '@study/db';
import { cursorPage, unixSeconds } from '@study/server';
import type { StoreResources } from '@study/server';

import { makeCards } from './card-operations.ts';
import { makeDueCards } from './due-cards.ts';
import { makeReviewMaterialCard } from './review-material-card.ts';
import { makeStudySummary } from './study-summary.ts';

/** Flashcard row access over one transaction. */
export function makeCardRows(resources: StoreResources) {
  const { db, clock } = resources;
  const { cardSnapshot } = makeCards(resources);
  const { dueCards } = makeDueCards(resources);
  const { reviewMaterialCard } = makeReviewMaterialCard(resources);
  const { studySummary } = makeStudySummary(resources);

  return {
    /** One page of cards due for review, under the learner's daily new-card allowance. */
    dueCards,

    /** One page of a card's reviews, newest first, each with the snapshot it reviewed. */
    reviewHistory({ versionId, cardId, cursor, limit }: typeof reviewHistoryInputSchema.Type) {
      cardSnapshot(versionId, cardId);
      const rows = db.orm
        .select({ review: s.material_card_reviews, snapshot: s.material_flashcard_entries })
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
            eq(s.material_card_reviews.card_id, cardId),
            cursor ? lt(s.material_card_reviews.id, cursor) : undefined
          )
        )
        .orderBy(desc(s.material_card_reviews.id))
        .limit(limit + 1)
        .all();

      return cursorPage(rows, limit, (row) => row.review.id);
    },

    studySummary,

    reviewCard: ({ versionId, cardId, rating }: typeof reviewCardInputSchema.Type) =>
      reviewMaterialCard(versionId, cardId, rating, unixSeconds(clock))
  };
}
