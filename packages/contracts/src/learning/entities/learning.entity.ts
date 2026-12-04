import { z } from 'zod';

export const learningIdSchema = z.bigint().min(1n).max(9223372036854775807n);

export const learningTimeSchema = z.bigint().min(0n).max(9223372036854775807n);

export const learningVerdictSchema = z.enum(['correct', 'partly', 'incorrect']);

export type LearningVerdict = z.infer<typeof learningVerdictSchema>;

export const learningRatingSchema = z.enum(['again', 'hard', 'good', 'easy']);

export type LearningRating = z.infer<typeof learningRatingSchema>;
