import { z } from 'zod';

import { materialCardIdSchema, materialVersionIdSchema } from '../../ids.ts';
import { learningRatingSchema } from '../entities/learning.entity.ts';

export const cardInputSchema = z.object({
  versionId: materialVersionIdSchema,
  cardId: materialCardIdSchema
});

export type CardInput = z.infer<typeof cardInputSchema>;

export const reviewCardInputSchema = cardInputSchema.extend({ rating: learningRatingSchema });

export type ReviewCardInput = z.infer<typeof reviewCardInputSchema>;
