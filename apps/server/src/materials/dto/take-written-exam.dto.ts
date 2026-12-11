import { z } from 'zod';

import { projectIdSchema } from '../../api/ids.ts';
import { contentInputSchema } from '../../api/inputs.ts';
import { writtenExamStepSchema } from '../entities/written-exam.entity.ts';

export const writtenExamInputSchema = z.object({
  projectId: projectIdSchema,
  inputs: z.array(contentInputSchema).min(1).max(20),
  step: writtenExamStepSchema
});

export type WrittenExamInput = z.infer<typeof writtenExamInputSchema>;
