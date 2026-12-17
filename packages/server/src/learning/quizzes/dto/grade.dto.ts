import { z } from 'zod';

import { promptInputSchema } from '#api/ai/shared';

import { learningVerdictSchema } from '../../entities/learning.entity.ts';

export const gradeInputSchema = promptInputSchema;

export const gradeOutputSchema = z.object({
  verdict: learningVerdictSchema,
  feedback: z.string()
});
