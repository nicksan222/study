import { z } from 'zod';

import { materialIdSchema, projectIdSchema, quizAttemptIdSchema } from '../../api/ids.ts';
import { attemptSummarySchema } from '../entities/quiz-attempt.entity.ts';

export const attemptsInputSchema = z.object({
  projectId: projectIdSchema.optional(),
  materialId: materialIdSchema.optional(),
  cursor: quizAttemptIdSchema.optional(),
  limit: z.int().min(1).max(100)
});

export type AttemptsInput = z.infer<typeof attemptsInputSchema>;

export const attemptsPageSchema = z.object({
  items: z.array(attemptSummarySchema),
  nextCursor: quizAttemptIdSchema.nullable()
});

export type AttemptsPage = z.infer<typeof attemptsPageSchema>;
