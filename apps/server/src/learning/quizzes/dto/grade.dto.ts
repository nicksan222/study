import { z } from 'zod';

import { learningVerdictSchema } from '../../entities/learning.entity.ts';

export { promptInputSchema as gradeInputSchema } from '../../../api/ai/shared.ts';

export const gradeOutputSchema = z.object({
  verdict: learningVerdictSchema,
  feedback: z.string()
});
