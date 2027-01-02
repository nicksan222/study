import { z } from 'zod';

import { materialIdSchema } from '#api/ids';

import { learningTimeSchema } from './learning.entity.ts';

/** What a subject's overview says about studying it: cards due today, recency and a retry. */
export const studySummarySchema = z.object({
  dueToday: z.int(),
  lastStudiedAt: learningTimeSchema.nullable(),
  retry: z.object({ materialId: materialIdSchema, title: z.string() }).nullable()
});

export type StudySummary = z.infer<typeof studySummarySchema>;

/** Learner progress shown beside a practice material: its size, last score and due cards. */
export const materialProgressSchema = z.object({
  materialId: materialIdSchema,
  items: z.number(),
  /** Null without a finished attempt, and while one of its answers has no grade. */
  lastAttempt: z.object({ correct: z.number(), total: z.number() }).nullable(),
  dueCards: z.number()
});

export type MaterialProgress = z.infer<typeof materialProgressSchema>;
