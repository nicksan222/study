import { z } from 'zod';

import { materialCardIdSchema, materialIdSchema, materialVersionIdSchema } from '../../ids.ts';
import { learningRatingSchema } from './learning.entity.ts';

export const flashcardSnapshotSchema = z.object({
  version_id: materialVersionIdSchema,
  material_id: materialIdSchema,
  card_id: materialCardIdSchema,
  position: z.bigint(),
  front: z.string(),
  back: z.string()
});

export type FlashcardSnapshot = z.infer<typeof flashcardSnapshotSchema>;

export const cardScheduleSchema = z.object({
  card_id: materialCardIdSchema,
  due: z.bigint(),
  last_review: z.bigint().nullable(),
  elapsed_days: z.bigint(),
  scheduled_days: z.bigint(),
  learning_steps: z.bigint(),
  state: z.enum(['new', 'learning', 'review', 'relearning']),
  stability: z.number(),
  difficulty: z.number(),
  reps: z.bigint(),
  lapses: z.bigint()
});

export type CardSchedule = z.infer<typeof cardScheduleSchema>;

export const cardReviewSchema = z.object({
  id: z.bigint(),
  card_id: materialCardIdSchema,
  version_id: materialVersionIdSchema,
  reviewed_at: z.bigint(),
  rating: learningRatingSchema,
  elapsed_days: z.number()
});

export type CardReview = z.infer<typeof cardReviewSchema>;

export const reviewedCardSchema = z.object({
  snapshot: flashcardSnapshotSchema,
  schedule: cardScheduleSchema,
  review: cardReviewSchema
});

export type ReviewedCard = z.infer<typeof reviewedCardSchema>;

export const dueCardSchema = z.object({
  snapshot: flashcardSnapshotSchema,
  schedule: cardScheduleSchema.nullable(),
  due: z.bigint()
});

export type DueCard = z.infer<typeof dueCardSchema>;

export const reviewHistoryItemSchema = z.object({
  review: cardReviewSchema,
  snapshot: flashcardSnapshotSchema
});

export type ReviewHistoryItem = z.infer<typeof reviewHistoryItemSchema>;
