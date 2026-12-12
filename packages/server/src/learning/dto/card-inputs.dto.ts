import { z } from 'zod';

import { materialCardIdSchema, materialVersionIdSchema } from '../../api/ids.ts';
import { learningRatingSchema } from '../entities/learning.entity.ts';

export const cardInputSchema = z.object({
  versionId: materialVersionIdSchema,
  cardId: materialCardIdSchema
});

export const reviewCardInputSchema = cardInputSchema.extend({ rating: learningRatingSchema });

export type ReviewCardInput = z.infer<typeof reviewCardInputSchema>;
