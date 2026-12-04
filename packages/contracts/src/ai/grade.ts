import { z } from 'zod';

import { learningVerdictSchema } from '../learning/entities/learning.entity.ts';

export { promptInputSchema as gradeInputSchema } from './shared.ts';

export const gradeOutputSchema = z.object({
  verdict: learningVerdictSchema,
  feedback: z.string()
});
