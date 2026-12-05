import { z } from 'zod';

import { reviewHistoryItemSchema } from '../entities/flashcard.entity.ts';
import { learningIdSchema } from '../entities/learning.entity.ts';
import { cardInputSchema } from './card-inputs.dto.ts';

export const reviewHistoryInputSchema = cardInputSchema.extend({
  cursor: learningIdSchema.optional(),
  limit: z.int().min(1).max(100)
});

export type ReviewHistoryInput = z.infer<typeof reviewHistoryInputSchema>;

export const reviewHistoryPageSchema = z.object({
  items: z.array(reviewHistoryItemSchema),
  nextCursor: learningIdSchema.nullable()
});

export type ReviewHistoryPage = z.infer<typeof reviewHistoryPageSchema>;
