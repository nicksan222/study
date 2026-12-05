import { z } from 'zod';

import { materialCardIdSchema, projectIdSchema } from '../../api/ids.ts';
import { dueCardSchema } from '../entities/flashcard.entity.ts';
import { learningTimeSchema } from '../entities/learning.entity.ts';

export const dueCardsInputSchema = z.object({
  projectId: projectIdSchema,
  before: learningTimeSchema.optional(),
  limit: z.int().min(1).max(100),
  cursor: z.object({ due: learningTimeSchema, cardId: materialCardIdSchema }).optional()
});

export type DueCardsInput = z.infer<typeof dueCardsInputSchema>;

export const dueCardsPageSchema = z.object({
  items: z.array(dueCardSchema),
  nextCursor: z.object({ due: z.bigint(), cardId: materialCardIdSchema }).nullable()
});

export type DueCardsPage = z.infer<typeof dueCardsPageSchema>;
